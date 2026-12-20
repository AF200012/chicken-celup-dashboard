/**
 * Chicken Celup – Business Dashboard: backend Google Apps Script.
 *
 * Script ini terikat (container-bound) ke spreadsheet database milik owner.
 * File Calc.gs, Service.gs, Importer.gs adalah salinan js/calc.js, js/service.js, js/importer.js
 * (dibuat oleh tools/build-apps-script.js) agar rumus frontend dan backend sama persis.
 *
 * Deploy: Terapkan → Deployment baru → Aplikasi web, "Jalankan sebagai: Saya", "Akses: Siapa saja".
 * Akses "Siapa saja" diperlukan agar aplikasi di GitHub Pages bisa memanggil API; data tetap
 * terlindungi karena setiap aksi (kecuali login) wajib membawa token sesi owner yang valid.
 */

var APP = {
  SESSION_DAYS: 30,
  MAX_FAIL: 5,
  LOCK_MINUTES: 15,
  HASH_ROUNDS: 300,
  BACKUP_FOLDER: 'Backup Chicken Celup',
  BACKUP_KEEP: 30,
  TZ: 'Asia/Jakarta'
};

// Kolom angka disimpan sebagai angka; selain itu disimpan sebagai teks agar tanggal tidak diubah Google Sheets.
var NUMERIC_COLS = ['harga_jual', 'hpp', 'urutan', 'tarif_harian', 'total_item', 'omzet', 'margin', 'penerimaan', 'selisih',
  'pcs', 'hpp_total', 'nominal', 'nominal_bersih', 'tarif', 'hari_kerja', 'total_upah', 'nominal_bayar'];
var BOOL_COLS = ['aktif', 'deleted'];

// ======================= menu spreadsheet =======================
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Chicken Celup')
    .addItem('1. Siapkan database', 'menuSetup')
    .addItem('2. Atur / ganti password owner', 'menuPassword')
    .addSeparator()
    .addItem('Backup sekarang', 'menuBackup')
    .addItem('Keluarkan semua perangkat', 'menuLogoutAll')
    .addToUi();
}

function menuSetup() {
  var ui = SpreadsheetApp.getUi();
  var res = setupDatabase_();
  ensureBackupTrigger_();
  ui.alert('Database siap.\n\n' + res + '\n\nBackup otomatis harian sudah dijadwalkan. Langkah berikutnya: menu "Atur / ganti password owner".');
}

function menuPassword() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Password owner', 'Masukkan password baru (minimal 8 karakter). Password ini dipakai untuk login di aplikasi.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var pw = r.getResponseText();
  if (!pw || pw.length < 8) { ui.alert('Password minimal 8 karakter. Tidak ada yang diubah.'); return; }
  var r2 = ui.prompt('Ulangi password', 'Ketik ulang password yang sama.', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  if (r2.getResponseText() !== pw) { ui.alert('Password tidak sama. Tidak ada yang diubah.'); return; }
  setPassword_(pw);
  ui.alert('Password tersimpan. Semua perangkat yang sebelumnya login harus login ulang.');
}

function menuBackup() { SpreadsheetApp.getUi().alert('Backup dibuat: ' + backupNow_()); }
function menuLogoutAll() { saveSessions_({}); SpreadsheetApp.getUi().alert('Semua perangkat sudah dikeluarkan.'); }

// ======================= HTTP =======================
function doGet() {
  return json_({ ok: true, data: { app: 'Chicken Celup API', time: new Date().toISOString() } });
}

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return json_({ ok: false, code: 'BAD_REQUEST', error: 'Permintaan tidak valid.' }); }
  var action = String(req.action || '');
  try {
    if (action === 'login') return json_({ ok: true, data: login_(req.payload || {}) });
    var session = checkSession_(req.token);
    if (!session) return json_({ ok: false, code: 'AUTH', error: 'Sesi tidak valid atau sudah berakhir. Silakan login lagi.' });
    if (action === 'logout') return json_({ ok: true, data: logout_(req.token, req.payload && req.payload.all) });
    if (action === 'changePassword') return json_({ ok: true, data: changePassword_(req.payload || {}) });
    if (action === 'backupNow') return json_({ ok: true, data: { file: backupNow_() } });

    var isRead = ['bootstrap', 'getDay', 'listDays', 'listExpenses', 'payrollMonth', 'rents', 'reportData', 'listLog'].indexOf(action) >= 0;
    if (isRead) return readCached_(action, req.payload || {});
    var lock = LockService.getScriptLock();
    if (!isRead && !lock.tryLock(25000)) return json_({ ok: false, code: 'BUSY', error: 'Server sedang menyimpan data lain. Coba lagi sebentar.' });
    try {
      var store = new SheetStore_();
      var svc = new CCService.Service(store, { today: today_ });
      var data = svc.handle(action, req.payload || {});
      if (!isRead) { store.flush(); bumpDataVersion_(); }
      return json_({ ok: true, data: data });
    } finally {
      if (!isRead) lock.releaseLock();
    }
  } catch (err) {
    var validation = err && err.name === 'ValidationError';
    if (!validation) console.error(action, err && err.stack || err);
    return json_({ ok: false, code: validation ? 'VALIDATION' : 'ERROR',
      error: validation ? err.message : 'Terjadi kesalahan di server: ' + (err && err.message || err) });
  }
}

// ======================= cache baca (CacheService) =======================
// Hasil aksi baca disimpan di cache server sampai data berubah. Setiap penyimpanan lewat API,
// edit manual di sheet (onEdit) dan menu "Siapkan database" menaikkan DATA_VER sehingga cache lama tidak dipakai.
var CACHE_CHUNK = 45000, CACHE_TTL = 21600;
function dataVersion_() { return props_().getProperty('DATA_VER') || '0'; }
function bumpDataVersion_() { try { props_().setProperty('DATA_VER', Date.now().toString(36) + Math.random().toString(36).slice(2, 6)); } catch (e) { /* abaikan */ } }
function onEdit() { bumpDataVersion_(); }
function cacheKey_(action, payload) {
  var raw = action + '|' + JSON.stringify(payload) + '|' + today_();
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return 'R' + dataVersion_() + ':' + Utilities.base64Encode(d);
}
function cacheGet_(key) {
  try {
    var c = CacheService.getScriptCache();
    var n = Number(c.get(key));
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push(key + ':' + i);
    var m = c.getAll(keys), s = '';
    for (var j = 0; j < keys.length; j++) { if (m[keys[j]] == null) return null; s += m[keys[j]]; }
    return s;
  } catch (e) { return null; }
}
function cachePut_(key, s) {
  try {
    var n = Math.max(1, Math.ceil(s.length / CACHE_CHUNK));
    if (n > 60) return;
    var parts = {};
    for (var i = 0; i < n; i++) parts[key + ':' + i] = s.substr(i * CACHE_CHUNK, CACHE_CHUNK);
    var c = CacheService.getScriptCache();
    c.putAll(parts, CACHE_TTL);
    c.put(key, String(n), CACHE_TTL);
  } catch (e) { /* cache opsional */ }
}
function readCached_(action, payload) {
  var key = cacheKey_(action, payload);
  var hit = cacheGet_(key);
  if (hit != null) return ContentService.createTextOutput('{"ok":true,"data":' + hit + '}').setMimeType(ContentService.MimeType.JSON);
  var svc = new CCService.Service(new SheetStore_(), { today: today_ });
  var s = JSON.stringify(svc.handle(action, payload));
  if (s === undefined) s = 'null';
  cachePut_(key, s);
  return ContentService.createTextOutput('{"ok":true,"data":' + s + '}').setMimeType(ContentService.MimeType.JSON);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function today_() { return Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd'); }

// ======================= autentikasi =======================
function hash_(salt, pw) {
  var h = salt + '|' + pw;
  for (var i = 0; i < APP.HASH_ROUNDS; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + '|' + salt, Utilities.Charset.UTF_8));
  }
  return h;
}
function tokenHash_(t) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(t), Utilities.Charset.UTF_8));
}
function props_() { return PropertiesService.getScriptProperties(); }
function setPassword_(pw) {
  var salt = Utilities.getUuid() + Utilities.getUuid();
  props_().setProperties({ PW_SALT: salt, PW_HASH: hash_(salt, pw), FAILS: '0', LOCK_UNTIL: '0' });
  saveSessions_({});
}
function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function loadSessions_() {
  try { return JSON.parse(props_().getProperty('SESSIONS') || '{}'); } catch (e) { return {}; }
}
function saveSessions_(s) {
  var now = Date.now();
  Object.keys(s).forEach(function (k) { if (s[k].exp < now) delete s[k]; });
  // batasi 20 sesi terbaru
  var keys = Object.keys(s).sort(function (a, b) { return s[b].created - s[a].created; });
  keys.slice(20).forEach(function (k) { delete s[k]; });
  props_().setProperty('SESSIONS', JSON.stringify(s));
}

function login_(p) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var pr = props_().getProperties();
    if (!pr.PW_HASH) throw validation_('Password owner belum diatur. Buka spreadsheet database → menu Chicken Celup → Atur password.');
    var now = Date.now();
    if (Number(pr.LOCK_UNTIL || 0) > now) {
      throw validation_('Terlalu banyak percobaan gagal. Coba lagi setelah ' + Utilities.formatDate(new Date(Number(pr.LOCK_UNTIL)), APP.TZ, 'HH.mm') + ' WIB.');
    }
    if (!safeEqual_(hash_(pr.PW_SALT, String(p.password || '')), pr.PW_HASH)) {
      var fails = Number(pr.FAILS || 0) + 1;
      var upd = { FAILS: String(fails) };
      if (fails >= APP.MAX_FAIL) { upd.LOCK_UNTIL = String(now + APP.LOCK_MINUTES * 60000); upd.FAILS = '0'; }
      props_().setProperties(upd);
      Utilities.sleep(800);
      throw validation_('Password salah.' + (fails >= APP.MAX_FAIL ? ' Login dikunci ' + APP.LOCK_MINUTES + ' menit.' : ''));
    }
    props_().setProperties({ FAILS: '0', LOCK_UNTIL: '0' });
    var token = Utilities.getUuid() + '.' + Utilities.getUuid() + '.' + Utilities.getUuid();
    var s = loadSessions_();
    s[tokenHash_(token)] = { created: now, exp: now + APP.SESSION_DAYS * 86400000, device: String(p.device || '').slice(0, 120) };
    saveSessions_(s);
    return { token: token, expires: new Date(now + APP.SESSION_DAYS * 86400000).toISOString() };
  } finally { lock.releaseLock(); }
}
function checkSession_(token) {
  if (!token || typeof token !== 'string' || token.length < 40) return null;
  var s = loadSessions_()[tokenHash_(token)];
  return s && s.exp > Date.now() ? s : null;
}
function logout_(token, all) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var s = all ? {} : loadSessions_();
    delete s[tokenHash_(token)];
    saveSessions_(s);
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function changePassword_(p) {
  var pr = props_().getProperties();
  if (!safeEqual_(hash_(pr.PW_SALT, String(p.old || '')), pr.PW_HASH)) throw validation_('Password lama salah.');
  if (!p.password || String(p.password).length < 8) throw validation_('Password baru minimal 8 karakter.');
  setPassword_(String(p.password));
  return { ok: true };
}
function validation_(msg) { return new CCService.ValidationError(msg); }

// ======================= penyimpanan Google Sheets =======================
function ss_() {
  var id = props_().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Spreadsheet database belum disiapkan.');
  props_().setProperty('SPREADSHEET_ID', ss.getId());
  return ss;
}

/** Tabel dibaca utuh sekali per permintaan; perubahan ditulis sekaligus di flush(). */
function SheetStore_() {
  this.ss = ss_();
  this.cache = {};
  this.dirty = {};
}
SheetStore_.prototype._load = function (t) {
  if (this.cache[t]) return this.cache[t];
  var sh = this.ss.getSheetByName(t);
  if (!sh) throw new Error('Sheet ' + t + ' tidak ditemukan. Jalankan menu "Siapkan database".');
  var values = sh.getDataRange().getValues();
  var head = values[0] || CCService.SCHEMA[t];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (r.join('') === '') continue;
    var o = {};
    for (var j = 0; j < head.length; j++) {
      var v = r[j];
      if (v instanceof Date) v = Utilities.formatDate(v, APP.TZ, head[j].indexOf('_at') > 0 || head[j] === 'waktu' ? "yyyy-MM-dd'T'HH:mm:ss" : 'yyyy-MM-dd');
      o[head[j]] = v;
    }
    rows.push(o);
  }
  this.cache[t] = { head: head, rows: rows };
  return this.cache[t];
};
SheetStore_.prototype.all = function (t) {
  return this._load(t).rows.map(function (r) { var o = {}; for (var k in r) o[k] = r[k]; return o; });
};
SheetStore_.prototype.insert = function (t, row) { this._load(t).rows.push(copy_(row)); this.dirty[t] = true; };
SheetStore_.prototype.update = function (t, row) {
  var rows = this._load(t).rows;
  for (var i = 0; i < rows.length; i++) if (rows[i].id === row.id) { rows[i] = copy_(row); this.dirty[t] = true; return; }
  throw new Error('Baris ' + row.id + ' tidak ditemukan di ' + t);
};
SheetStore_.prototype.remove = function (t, id) {
  var c = this._load(t);
  c.rows = c.rows.filter(function (r) { return r.id !== id; });
  this.dirty[t] = true;
};
SheetStore_.prototype.flush = function () {
  var self = this;
  Object.keys(this.dirty).forEach(function (t) {
    var c = self.cache[t], sh = self.ss.getSheetByName(t);
    var head = CCService.SCHEMA[t];
    var out = c.rows.map(function (r) {
      return head.map(function (h) {
        var v = r[h];
        if (v === undefined || v === null) return '';
        if (BOOL_COLS.indexOf(h) >= 0) return v === true || v === 'TRUE' || v === 'true';
        if (NUMERIC_COLS.indexOf(h) >= 0) { var n = Number(v); return isFinite(n) && v !== '' ? n : ''; }
        return String(v);
      });
    });
    formatSheet_(sh, head, Math.max(out.length + 1, sh.getMaxRows()));
    var last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, Math.max(head.length, sh.getLastColumn())).clearContent();
    if (out.length) sh.getRange(2, 1, out.length, head.length).setValues(out);
  });
  SpreadsheetApp.flush();
  this.dirty = {};
};
function copy_(o) { var r = {}; for (var k in o) r[k] = o[k]; return r; }

function formatSheet_(sh, head, rows) {
  head.forEach(function (h, i) {
    var fmt = NUMERIC_COLS.indexOf(h) >= 0 ? '#,##0' : (BOOL_COLS.indexOf(h) >= 0 ? 'General' : '@');
    sh.getRange(1, i + 1, rows, 1).setNumberFormat(fmt);
  });
}

function setupDatabase_() {
  bumpDataVersion_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  props_().setProperty('SPREADSHEET_ID', ss.getId());
  ss.setSpreadsheetTimeZone(APP.TZ);
  var made = [];
  Object.keys(CCService.SCHEMA).forEach(function (t) {
    var head = CCService.SCHEMA[t];
    var sh = ss.getSheetByName(t);
    if (!sh) { sh = ss.insertSheet(t); made.push(t); }
    var cur = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
    if (cur.join('') === '') {
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#fff0df');
      sh.setFrozenRows(1);
    } else if (cur.slice(0, head.length).join('|') !== head.join('|')) {
      throw new Error('Header sheet ' + t + ' berbeda dari struktur aplikasi. Tidak ada yang diubah.');
    }
    formatSheet_(sh, head, sh.getMaxRows());
  });
  // hapus "Sheet1" bawaan bila kosong
  ['Sheet1', 'Lembar1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  var store = new SheetStore_();
  var svc = new CCService.Service(store, { today: today_ });
  var seeded = svc.seed({ products: CCImporter.MASTER_AWAL, pekerja: 'Pekerja 1', berlaku_mulai: '2026-08-01' });
  store.flush();
  return (made.length ? 'Sheet dibuat: ' + made.join(', ') + '.' : 'Semua sheet sudah ada.') +
    (seeded ? ' Master produk (18 menu) dan pekerja awal diisi.' : ' Master produk sudah ada, tidak diubah.');
}

// ======================= backup =======================
function ensureBackupTrigger_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'backupHarian'; });
  if (!has) ScriptApp.newTrigger('backupHarian').timeBased().everyDays(1).atHour(23).inTimezone(APP.TZ).create();
}
function backupHarian() { backupNow_(); }
function backupNow_() {
  var ss = ss_();
  var it = DriveApp.getFoldersByName(APP.BACKUP_FOLDER);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(APP.BACKUP_FOLDER);
  var name = 'Backup Chicken Celup ' + Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd HH.mm');
  DriveApp.getFileById(ss.getId()).makeCopy(name, folder);
  var files = [], f = folder.getFiles();
  while (f.hasNext()) files.push(f.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(APP.BACKUP_KEEP).forEach(function (x) { x.setTrashed(true); });
  return name;
}
