/* Uji backend Apps Script dengan tiruan layanan Google (SpreadsheetApp, PropertiesService, dll). */
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), assert = require('assert');
const dir = path.join(__dirname, '..', 'apps-script');

function makeSheet(name) {
  const data = []; // 2D
  const sh = {
    name, data, fmt: {},
    getName: () => name,
    getLastRow: () => { let n = data.length; while (n && data[n - 1].every(v => v === '' || v == null)) n--; return n; },
    getLastColumn: () => Math.max(0, ...data.map(r => r.length)),
    getMaxRows: () => Math.max(1000, data.length),
    getDataRange: () => sh.getRange(1, 1, Math.max(1, sh.getLastRow()), Math.max(1, sh.getLastColumn())),
    setFrozenRows: () => {},
    getRange: (r, c, nr, nc) => ({
      getValues: () => { const out = []; for (let i = 0; i < (nr || 1); i++) { const row = []; for (let j = 0; j < (nc || 1); j++) { const v = (data[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; },
      setValues: (vals) => { vals.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((v, j) => {
        const col = c - 1 + j; const f = sh.fmt[col + 1];
        // tiruan perilaku Sheets: teks mirip tanggal diubah jadi Date bila kolom tidak berformat teks
        if (typeof v === 'string' && f !== '@' && /^\d{4}-\d{2}-\d{2}$/.test(v)) v = new Date(v + 'T00:00:00+07:00');
        data[r - 1 + i][col] = v; }); }); return { setFontWeight: () => ({ setBackground: () => {} }) }; },
      clearContent: () => { for (let i = 0; i < nr; i++) if (data[r - 1 + i]) for (let j = 0; j < nc; j++) data[r - 1 + i][c - 1 + j] = ''; },
      setNumberFormat: (f) => { sh.fmt[c] = f; }
    })
  };
  return sh;
}
const sheets = {};
const ss = {
  getId: () => 'SSID', setSpreadsheetTimeZone: () => {},
  getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)),
  getSheets: () => Object.values(sheets), deleteSheet: (s) => delete sheets[s.name]
};
const props = {};
const ctx = {
  console, Date, JSON, Math,
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, flush: () => {}, getUi: () => { throw new Error('no ui'); } },
  PropertiesService: { getScriptProperties: () => ({
    getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); },
    setProperties: o => Object.keys(o).forEach(k => props[k] = String(o[k])), getProperties: () => Object.assign({}, props) }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
  Utilities: {
    computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest()).map(b => b > 127 ? b - 256 : b),
    base64Encode: (bytes) => Buffer.from(bytes.map(b => b & 255)).toString('base64'),
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    getUuid: () => crypto.randomUUID(), sleep: () => {},
    formatDate: (d, tz, f) => { const w = new Date(d.getTime() + 7 * 3600000).toISOString(); return f === 'HH.mm' ? w.slice(11, 13) + '.' + w.slice(14, 16) : (f === 'yyyy-MM-dd' ? w.slice(0, 10) : w.slice(0, 19)); }
  },
  ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return JSON.parse(s); } }), MimeType: { JSON: 'json' } },
  ScriptApp: { getProjectTriggers: () => [] }, DriveApp: {},
  CacheService: (() => { const m = {}; let hits = 0; const c = {
    get: k => { if (k in m) hits++; return k in m ? m[k] : null; }, put: (k, v) => { m[k] = String(v); },
    getAll: ks => { const o = {}; ks.forEach(k => { if (k in m) o[k] = m[k]; }); return o; },
    putAll: o => Object.assign(m, o), hits: () => hits }; return { getScriptCache: () => c }; })()
};
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['Code.gs', 'Calc.gs', 'Service.gs', 'Importer.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });

const call = (action, payload, token) => ctx.doPost({ postData: { contents: JSON.stringify({ action, payload, token }) } });
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

t('setup database membuat 13 sheet + master', () => {
  const msg = vm.runInContext('setupDatabase_()', ctx);
  assert.ok(/Master produk/.test(msg), msg);
  assert.strictEqual(Object.keys(sheets).length, 13);
  assert.strictEqual(sheets.Master_Produk.getLastRow(), 19);
});
t('tanpa password: login ditolak; tanpa token: AUTH', () => {
  assert.ok(/belum diatur/.test(call('login', { password: 'x' }).error));
  assert.strictEqual(call('bootstrap', {}, 'palsu').code, 'AUTH');
  assert.strictEqual(call('bootstrap', {}).code, 'AUTH');
});
let token;
t('login, salah password, kunci setelah 5x', () => {
  vm.runInContext('setPassword_("rahasia123")', ctx);
  assert.ok(!props.PW_HASH.includes('rahasia'));
  assert.strictEqual(call('login', { password: 'salah' }).ok, false);
  const r = call('login', { password: 'rahasia123' });
  assert.ok(r.ok, r.error); token = r.data.token;
  for (let i = 0; i < 5; i++) call('login', { password: 'salah' });
  assert.ok(/dikunci|Terlalu banyak/.test(call('login', { password: 'rahasia123' }).error));
  props.LOCK_UNTIL = '0';
});
t('bootstrap & simpan harian lewat API, tanggal tetap teks', () => {
  const b = call('bootstrap', {}, token); assert.ok(b.ok, b.error);
  const cc = b.data.products.find(p => p.kode === 'CC-N');
  const r = call('saveDay', { mode: 'baru', day: { tanggal: '2026-12-01', status: 'BUKA', items: [{ produk_id: cc.id, pcs: 5 }], payments: { CASH: 50000, QRIS: 30000 } } }, token);
  assert.ok(r.ok, r.error);
  assert.strictEqual(sheets.Transaksi_Harian.data[1][1], '2026-12-01');
  const d = call('getDay', { tanggal: '2026-12-01' }, token).data;
  assert.strictEqual(d.items[0].pcs, 5); assert.strictEqual(d.payments.CASH, 50000);
  const dup = call('saveDay', { mode: 'baru', day: { tanggal: '2026-12-01', items: [] } }, token);
  assert.strictEqual(dup.code, 'VALIDATION');
  const rep = call('reportData', { from: '2026-12-01', to: '2026-12-31' }, token);
  assert.strictEqual(rep.data.days[0].items[0].harga_jual, 16000);
});
t('impor historis lewat API', () => {
  const Importer = { CC: null };
  global.CC = require('../js/calc.js');
  const I = require('../js/importer.js');
  const rekap = process.argv[2];
  if (!rekap) return;
  const parsed = I.parseRekapHarian(require(path.resolve(rekap)), { abaikanTanggalSetelah: '2026-12-20' });
  const r = call('importHistory', { payload: parsed.payload }, token);
  assert.ok(r.ok, r.error); assert.strictEqual(r.data.hari, 84);
  const rep = call('reportData', { from: '2026-10-01', to: '2026-10-31' }, token).data;
  const s = ctx.CC.summarize(rep, '2026-10-01', '2026-10-31');
  assert.strictEqual(s.omzet, 9325000); assert.strictEqual(s.items, 737); assert.strictEqual(s.bebanSewa, 800000);
});
t('cache baca: hasil sama dari cache, berubah setelah simpan / edit manual', () => {
  const c = ctx.CacheService.getScriptCache();
  const a = call('listExpenses', { from: '2026-12-01', to: '2026-12-31' }, token);
  const h0 = c.hits();
  const b = call('listExpenses', { from: '2026-12-01', to: '2026-12-31' }, token);
  assert.ok(c.hits() > h0, 'harus kena cache'); assert.deepStrictEqual(a, b);
  const w = call('saveExpense', { expense: { tanggal: '2026-12-05', kategori: 'Operasional', nominal: 12000, keterangan: 'gas elpiji' } }, token);
  assert.ok(w.ok, w.error);
  const d = call('listExpenses', { from: '2026-12-01', to: '2026-12-31' }, token);
  assert.strictEqual(d.data.length, a.data.length + 1);
  const ver = props.DATA_VER; ctx.onEdit(); assert.notStrictEqual(props.DATA_VER, ver);
});
t('logout membuat token tidak berlaku', () => {
  assert.ok(call('logout', {}, token).ok);
  assert.strictEqual(call('bootstrap', {}, token).code, 'AUTH');
});
console.log(n + ' uji backend lulus');
