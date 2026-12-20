// FILE INI DIBUAT OTOMATIS dari js/service.js (node tools/build-apps-script.js). Jangan diedit langsung.
/*
 * Chicken Celup – logika server (validasi, simpan, anti-duplikasi, log).
 * Dipakai oleh backend Google Apps Script (dengan penyimpanan Google Sheets)
 * dan oleh mode demo di browser (dengan penyimpanan lokal). Butuh calc.js (CC).
 *
 * store: { all(table), insert(table,row), update(table,row), remove(table,id) }
 */
(function (root) {
  'use strict';
  var CC = root.CC || (typeof require !== 'undefined' ? require('./calc.js') : null);

  var SCHEMA = {
    Master_Produk: ['id', 'kode', 'nama', 'kategori', 'harga_jual', 'hpp', 'aktif', 'urutan', 'created_at', 'updated_at'],
    Riwayat_Harga: ['id', 'produk_id', 'kode', 'harga_jual', 'hpp', 'berlaku_mulai', 'created_at', 'updated_at'],
    Master_Pekerja: ['id', 'nama', 'tarif_harian', 'mulai_kerja', 'aktif', 'created_at', 'updated_at'],
    Transaksi_Harian: ['id', 'tanggal', 'hari', 'status_toko', 'catatan', 'alasan_selisih', 'total_item', 'omzet', 'hpp',
      'margin', 'penerimaan', 'selisih', 'sumber', 'created_at', 'updated_at'],
    Detail_Penjualan: ['id', 'trx_id', 'tanggal', 'produk_id', 'kode', 'nama', 'pcs', 'harga_jual', 'hpp', 'omzet',
      'hpp_total', 'margin', 'created_at', 'updated_at'],
    Pembayaran: ['id', 'trx_id', 'tanggal', 'metode', 'nominal', 'created_at', 'updated_at'],
    Settlement_Platform: ['id', 'tanggal_cair', 'platform', 'periode_dari', 'periode_sampai', 'nominal_bersih', 'catatan',
      'deleted', 'created_at', 'updated_at'],
    Pengeluaran: ['id', 'tanggal', 'kategori', 'nominal', 'catatan', 'deleted', 'created_at', 'updated_at'],
    Kehadiran: ['id', 'pekerja_id', 'tanggal', 'status', 'tarif', 'catatan', 'created_at', 'updated_at'],
    Penggajian: ['id', 'pekerja_id', 'bulan', 'periode', 'tgl_mulai', 'tgl_selesai', 'hari_kerja', 'total_upah',
      'jatuh_tempo', 'tgl_bayar', 'nominal_bayar', 'status', 'catatan', 'created_at', 'updated_at'],
    Pembayaran_Sewa: ['id', 'bulan', 'nominal', 'jatuh_tempo', 'tgl_bayar', 'status', 'catatan', 'created_at', 'updated_at'],
    Pengaturan: ['id', 'nilai', 'keterangan', 'created_at', 'updated_at'],
    Log_Aktivitas: ['id', 'waktu', 'aksi', 'sheet', 'record_id', 'ringkasan', 'created_at', 'updated_at']
  };

  var DEFAULT_SETTINGS = {
    nama_usaha: 'Chicken Celup',
    upah_harian: 85000,
    sewa_bulanan: 800000,
    sewa_jatuh_tempo: 10,
    sewa_mulai: '2026-08', // bulan pertama sewa/usaha tercatat
    pengingat_sewa_hari: 3,
    hari_libur: 'Jumat,Minggu',
    mode_online: 'harian' // 'harian' = nominal online di input harian dianggap kas hari itu; 'settlement' = pakai tanggal cair
  };

  function ValidationError(msg) { this.name = 'ValidationError'; this.message = msg; }
  ValidationError.prototype = Object.create(Error.prototype);
  function fail(msg) { throw new ValidationError(msg); }

  function uid(prefix) {
    var s = '';
    for (var i = 0; i < 10; i++) s += 'abcdefghijkmnpqrstuvwxyz23456789'.charAt(Math.floor(Math.random() * 32));
    return prefix + '-' + s;
  }
  function nowIso() { return new Date().toISOString(); }
  function int(v, name, min) {
    var n = Number(v === '' || v == null ? 0 : v);
    if (!isFinite(n) || Math.floor(n) !== n) fail(name + ' harus bilangan bulat.');
    if (min != null && n < min) fail(name + ' tidak boleh kurang dari ' + min + '.');
    return n;
  }
  function money(v, name) {
    var n = Number(v === '' || v == null ? 0 : v);
    if (!isFinite(n)) fail(name + ' harus berupa angka.');
    if (n < 0) fail(name + ' tidak boleh negatif.');
    return Math.round(n);
  }
  function date(v, name) {
    if (!CC.isValidDate(v)) fail((name || 'Tanggal') + ' tidak valid.');
    return v;
  }
  function str(v, max) { v = v == null ? '' : String(v).trim(); return max ? v.slice(0, max) : v; }
  function bool(v) { return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1'; }

  function Service(store, opts) {
    if (!CC) CC = root.CC; // Apps Script: calc dimuat terpisah
    this.store = store;
    this.today = (opts && opts.today) || function () { return new Date().toISOString().slice(0, 10); };
  }

  Service.prototype._byId = function (table) {
    var m = {};
    this.store.all(table).forEach(function (r) { m[r.id] = r; });
    return m;
  };
  Service.prototype._put = function (table, row) {
    var existing = this._byId(table)[row.id];
    var t = nowIso();
    row.updated_at = t;
    if (existing) { row.created_at = existing.created_at || t; this.store.update(table, row); }
    else { row.created_at = t; this.store.insert(table, row); }
    return row;
  };
  Service.prototype._log = function (aksi, sheet, id, ringkasan) {
    var t = nowIso();
    this.store.insert('Log_Aktivitas', { id: uid('LOG'), waktu: t, aksi: aksi, sheet: sheet, record_id: id,
      ringkasan: str(ringkasan, 500), created_at: t, updated_at: t });
  };

  // ---------- pengaturan & master ----------
  Service.prototype.settings = function () {
    var s = {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) { s[k] = DEFAULT_SETTINGS[k]; });
    this.store.all('Pengaturan').forEach(function (r) {
      var v = r.nilai;
      if (typeof DEFAULT_SETTINGS[r.id] === 'number') v = Number(v);
      s[r.id] = v;
    });
    return s;
  };
  Service.prototype.saveSettings = function (p) {
    var self = this, cur = this.settings();
    Object.keys(p.settings || {}).forEach(function (k) {
      if (!(k in DEFAULT_SETTINGS)) return;
      var v = p.settings[k];
      if (typeof DEFAULT_SETTINGS[k] === 'number') v = money(v, k);
      if (k === 'sewa_jatuh_tempo' && (v < 1 || v > 28)) fail('Tanggal jatuh tempo sewa harus 1–28.');
      if (k === 'sewa_mulai' && !/^\d{4}-\d{2}$/.test(v)) fail('Bulan mulai sewa tidak valid.');
      if (k === 'mode_online' && v !== 'harian' && v !== 'settlement') fail('Mode penerimaan online tidak dikenal.');
      if (String(cur[k]) !== String(v)) {
        self._put('Pengaturan', { id: k, nilai: v, keterangan: '' });
        self._log('UBAH', 'Pengaturan', k, cur[k] + ' → ' + v);
      }
    });
    return this.settings();
  };

  Service.prototype.products = function () {
    return this.store.all('Master_Produk').map(function (p) {
      return { id: p.id, kode: p.kode, nama: p.nama, kategori: p.kategori, harga_jual: Number(p.harga_jual),
        hpp: Number(p.hpp), aktif: bool(p.aktif), urutan: Number(p.urutan) || 0 };
    }).sort(function (a, b) { return a.urutan - b.urutan || (a.nama < b.nama ? -1 : 1); });
  };
  Service.prototype.saveProduct = function (p) {
    var x = p.product || {};
    var kode = str(x.kode, 20).toUpperCase();
    if (!/^[A-Z0-9-]{1,20}$/.test(kode)) fail('Kode produk hanya huruf, angka, tanda minus.');
    var nama = str(x.nama, 80); if (!nama) fail('Nama produk wajib diisi.');
    var harga = money(x.harga_jual, 'Harga jual'); var hpp = money(x.hpp, 'HPP');
    if (harga <= 0) fail('Harga jual harus lebih dari 0.');
    var all = this.products();
    var dup = all.filter(function (q) { return q.kode === kode && q.id !== x.id; })[0];
    if (dup) fail('Kode ' + kode + ' sudah dipakai oleh ' + dup.nama + '.');
    var old = x.id ? all.filter(function (q) { return q.id === x.id; })[0] : null;
    if (x.id && !old) fail('Produk tidak ditemukan.');
    var row = { id: old ? old.id : uid('PRD'), kode: kode, nama: nama, kategori: str(x.kategori, 40) || 'Menu',
      harga_jual: harga, hpp: hpp, aktif: x.aktif === undefined ? true : bool(x.aktif),
      urutan: x.urutan == null || x.urutan === '' ? (old ? old.urutan : all.length + 1) : int(x.urutan, 'Urutan', 0) };
    this._put('Master_Produk', row);
    if (!old || old.harga_jual !== harga || old.hpp !== hpp) {
      this._put('Riwayat_Harga', { id: uid('HRG'), produk_id: row.id, kode: kode, harga_jual: harga, hpp: hpp,
        berlaku_mulai: x.berlaku_mulai && CC.isValidDate(x.berlaku_mulai) ? x.berlaku_mulai : this.today() });
    }
    this._log(old ? 'UBAH' : 'TAMBAH', 'Master_Produk', row.id,
      kode + ' ' + nama + ' harga ' + harga + ' hpp ' + hpp + (old ? ' (sebelumnya ' + old.harga_jual + '/' + old.hpp + ')' : ''));
    return row;
  };

  Service.prototype.workers = function () {
    return this.store.all('Master_Pekerja').map(function (w) {
      return { id: w.id, nama: w.nama, tarif_harian: Number(w.tarif_harian), mulai_kerja: w.mulai_kerja, aktif: bool(w.aktif) };
    });
  };
  Service.prototype.saveWorker = function (p) {
    var x = p.worker || {};
    var nama = str(x.nama, 60); if (!nama) fail('Nama pekerja wajib diisi.');
    var row = { id: x.id || uid('PKJ'), nama: nama, tarif_harian: money(x.tarif_harian, 'Tarif harian'),
      mulai_kerja: x.mulai_kerja ? date(x.mulai_kerja, 'Tanggal mulai kerja') : '', aktif: x.aktif === undefined ? true : bool(x.aktif) };
    if (row.tarif_harian <= 0) fail('Tarif harian harus lebih dari 0.');
    this._put('Master_Pekerja', row);
    this._log(x.id ? 'UBAH' : 'TAMBAH', 'Master_Pekerja', row.id, nama + ' ' + row.tarif_harian);
    return row;
  };

  Service.prototype.bootstrap = function () {
    return { settings: this.settings(), products: this.products(), workers: this.workers(), today: this.today() };
  };

  // ---------- transaksi harian ----------
  Service.prototype._assembleDays = function (from, to) {
    var trx = this.store.all('Transaksi_Harian').filter(function (t) { return t.tanggal >= from && t.tanggal <= to; });
    var ids = {}; trx.forEach(function (t) { ids[t.id] = true; });
    var det = {}, pay = {};
    this.store.all('Detail_Penjualan').forEach(function (d) {
      if (ids[d.trx_id]) (det[d.trx_id] = det[d.trx_id] || []).push({ produk_id: d.produk_id, kode: d.kode, nama: d.nama,
        pcs: Number(d.pcs), harga_jual: Number(d.harga_jual), hpp: Number(d.hpp) });
    });
    this.store.all('Pembayaran').forEach(function (p) {
      if (ids[p.trx_id]) (pay[p.trx_id] = pay[p.trx_id] || {})[p.metode] = Number(p.nominal);
    });
    return trx.map(function (t) {
      return { id: t.id, tanggal: t.tanggal, status: t.status_toko, catatan: t.catatan || '', alasan_selisih: t.alasan_selisih || '',
        sumber: t.sumber || 'manual', updated_at: t.updated_at, items: det[t.id] || [], payments: pay[t.id] || {} };
    }).sort(function (a, b) { return a.tanggal < b.tanggal ? -1 : 1; });
  };
  Service.prototype.getDay = function (p) {
    var tanggal = date(p.tanggal);
    return this._assembleDays(tanggal, tanggal)[0] || null;
  };
  Service.prototype.listDays = function (p) {
    var from = date(p.from, 'Tanggal awal'), to = date(p.to, 'Tanggal akhir');
    return this._assembleDays(from, to).map(function (d) {
      var t = CC.dayTotals(d);
      return { tanggal: d.tanggal, status: d.status, items: t.items, omzet: t.omzet, margin: t.margin,
        penerimaan: t.penerimaan, selisih: t.selisih, catatan: d.catatan, sumber: d.sumber };
    });
  };

  /**
   * Simpan transaksi harian. 1 tanggal = 1 transaksi (id TRX-YYYYMMDD).
   * p.mode: 'baru' menolak bila tanggal sudah ada (agar input baru tidak menimpa); 'edit' memperbarui.
   * Harga & HPP diambil dari master saat pertama disimpan; saat edit, harga baris yang sudah ada dipertahankan.
   */
  Service.prototype.saveDay = function (p) {
    var d = p.day || {};
    var tanggal = date(d.tanggal);
    if (tanggal > this.today()) fail('Tanggal tidak boleh melebihi hari ini.');
    var status = d.status === 'TUTUP' ? 'TUTUP' : 'BUKA';
    var id = 'TRX-' + tanggal.replace(/-/g, '');
    var existing = this.getDay({ tanggal: tanggal });
    if (existing && p.mode === 'baru') fail('Tanggal ' + CC.tgl(tanggal) + ' sudah punya data. Buka dalam mode edit.');
    if (existing && p.expected_updated_at && existing.updated_at !== p.expected_updated_at) {
      fail('Data tanggal ini baru saja diubah dari perangkat lain. Muat ulang lalu simpan lagi.');
    }

    var products = {}; this.products().forEach(function (x) { products[x.id] = x; });
    var oldItems = {}; (existing ? existing.items : []).forEach(function (it) { oldItems[it.produk_id] = it; });
    var seen = {};
    var items = [];
    (d.items || []).forEach(function (it) {
      var pcs = int(it.pcs, 'Jumlah PCS', 0);
      if (!pcs) return;
      if (seen[it.produk_id]) fail('Produk ganda dalam satu transaksi.');
      seen[it.produk_id] = true;
      var prev = oldItems[it.produk_id], prod = products[it.produk_id];
      var src = prev || prod;
      if (!src) fail('Produk tidak dikenal: ' + it.produk_id);
      items.push({ produk_id: it.produk_id, kode: src.kode, nama: src.nama, pcs: pcs,
        harga_jual: Number(src.harga_jual), hpp: Number(src.hpp) });
    });
    if (status === 'TUTUP' && items.length) fail('Toko berstatus TUTUP tetapi ada penjualan. Ubah status menjadi BUKA.');
    var payments = {};
    CC.METODE.forEach(function (k) { payments[k] = money(d.payments && d.payments[k], 'Penerimaan ' + CC.METODE_LABEL[k]); });

    var day = { tanggal: tanggal, status: status, items: items, payments: payments };
    var t = CC.dayTotals(day);
    var trx = { id: id, tanggal: tanggal, hari: CC.dayName(tanggal), status_toko: status, catatan: str(d.catatan, 500),
      alasan_selisih: str(d.alasan_selisih, 500), total_item: t.items, omzet: t.omzet, hpp: t.hpp, margin: t.margin,
      penerimaan: t.penerimaan, selisih: t.selisih, sumber: str(d.sumber, 20) || (existing ? existing.sumber : 'manual') };

    // ganti detail & pembayaran tanggal ini
    var store = this.store;
    store.all('Detail_Penjualan').filter(function (r) { return r.trx_id === id; }).forEach(function (r) { store.remove('Detail_Penjualan', r.id); });
    store.all('Pembayaran').filter(function (r) { return r.trx_id === id; }).forEach(function (r) { store.remove('Pembayaran', r.id); });
    var ts = nowIso(), self = this;
    items.forEach(function (it) {
      store.insert('Detail_Penjualan', { id: uid('DTL'), trx_id: id, tanggal: tanggal, produk_id: it.produk_id, kode: it.kode,
        nama: it.nama, pcs: it.pcs, harga_jual: it.harga_jual, hpp: it.hpp, omzet: it.pcs * it.harga_jual,
        hpp_total: it.pcs * it.hpp, margin: it.pcs * (it.harga_jual - it.hpp), created_at: ts, updated_at: ts });
    });
    CC.METODE.forEach(function (k) {
      if (payments[k]) store.insert('Pembayaran', { id: uid('PAY'), trx_id: id, tanggal: tanggal, metode: k, nominal: payments[k], created_at: ts, updated_at: ts });
    });
    this._put('Transaksi_Harian', trx);
    this._log(existing ? 'UBAH' : 'TAMBAH', 'Transaksi_Harian', id, status + ' item ' + t.items + ' omzet ' + t.omzet +
      ' terima ' + t.penerimaan + (existing ? ' (sebelumnya omzet ' + CC.dayTotals(existing).omzet + ')' : ''));
    return self.getDay({ tanggal: tanggal });
  };

  // ---------- pengeluaran ----------
  var KATEGORI = ['Operasional', 'Lain-lain'];
  Service.prototype.listExpenses = function (p) {
    var from = date(p.from), to = date(p.to);
    return this.store.all('Pengeluaran').filter(function (e) { return !bool(e.deleted) && e.tanggal >= from && e.tanggal <= to; })
      .map(function (e) { return { id: e.id, tanggal: e.tanggal, kategori: e.kategori, nominal: Number(e.nominal), catatan: e.catatan || '' }; })
      .sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : -1; });
  };
  Service.prototype.saveExpense = function (p) {
    var x = p.expense || {};
    var old = x.id ? this._byId('Pengeluaran')[x.id] : null;
    if (x.id && (!old || bool(old.deleted))) fail('Pengeluaran tidak ditemukan.');
    if (KATEGORI.indexOf(x.kategori) < 0) fail('Kategori harus Operasional atau Lain-lain.');
    var nominal = money(x.nominal, 'Nominal'); if (!nominal) fail('Nominal harus lebih dari 0.');
    var catatan = str(x.catatan, 300);
    if (/\b(hpp|bahan baku)\b/i.test(catatan)) fail('HPP sudah dihitung dari penjualan. Jangan dicatat lagi sebagai pengeluaran.');
    if (/\b(gaji|upah|sewa)\b/i.test(catatan)) fail('Upah dan sewa dicatat di menu Penggajian/Sewa, bukan di pengeluaran.');
    var row = { id: old ? old.id : uid('EXP'), tanggal: date(x.tanggal), kategori: x.kategori, nominal: nominal, catatan: catatan, deleted: false };
    this._put('Pengeluaran', row);
    this._log(old ? 'UBAH' : 'TAMBAH', 'Pengeluaran', row.id, row.tanggal + ' ' + row.kategori + ' ' + nominal + ' ' + catatan +
      (old ? ' (sebelumnya ' + old.nominal + ')' : ''));
    return row;
  };
  Service.prototype.deleteExpense = function (p) {
    var old = this._byId('Pengeluaran')[p.id];
    if (!old || bool(old.deleted)) fail('Pengeluaran tidak ditemukan.');
    old.deleted = true;
    this._put('Pengeluaran', old);
    this._log('HAPUS', 'Pengeluaran', old.id, old.tanggal + ' ' + old.nominal + ' ' + old.catatan);
    return { ok: true };
  };

  // ---------- settlement platform ----------
  Service.prototype.saveSettlement = function (p) {
    var x = p.settlement || {};
    if (CC.ONLINE.indexOf(x.platform) < 0) fail('Platform harus GrabFood, ShopeeFood, atau GoFood.');
    var row = { id: x.id || uid('STL'), tanggal_cair: date(x.tanggal_cair, 'Tanggal cair'), platform: x.platform,
      periode_dari: x.periode_dari ? date(x.periode_dari) : '', periode_sampai: x.periode_sampai ? date(x.periode_sampai) : '',
      nominal_bersih: money(x.nominal_bersih, 'Nominal'), catatan: str(x.catatan, 300), deleted: false };
    this._put('Settlement_Platform', row);
    this._log(x.id ? 'UBAH' : 'TAMBAH', 'Settlement_Platform', row.id, row.platform + ' ' + row.tanggal_cair + ' ' + row.nominal_bersih);
    return row;
  };
  Service.prototype.deleteSettlement = function (p) {
    var old = this._byId('Settlement_Platform')[p.id];
    if (!old) fail('Data tidak ditemukan.');
    old.deleted = true; this._put('Settlement_Platform', old);
    this._log('HAPUS', 'Settlement_Platform', old.id, old.platform + ' ' + old.nominal_bersih);
    return { ok: true };
  };

  // ---------- kehadiran & penggajian ----------
  Service.prototype.setAttendance = function (p) {
    var w = this.workers().filter(function (x) { return x.id === p.pekerja_id; })[0];
    if (!w) fail('Pekerja tidak ditemukan.');
    var tanggal = date(p.tanggal);
    var status = p.status === 'MASUK' ? 'MASUK' : (p.status === 'TIDAK' ? 'TIDAK' : '');
    var id = 'ATT-' + w.id + '-' + tanggal.replace(/-/g, '');
    var old = this._byId('Kehadiran')[id];
    var per = CC.payrollPeriodOf(tanggal);
    var paid = this._byId('Penggajian')[per.id + '-' + w.id];
    if (paid && paid.status === 'DIBAYAR') fail('Periode ' + per.periode + ' ' + CC.bulanLabel(per.bulan) + ' sudah dibayar. Batalkan status bayar dulu untuk mengubah kehadiran.');
    if (!status) {
      if (old) { this.store.remove('Kehadiran', id); this._log('HAPUS', 'Kehadiran', id, tanggal); }
      return null;
    }
    var row = { id: id, pekerja_id: w.id, tanggal: tanggal, status: status,
      tarif: old && old.status === 'MASUK' ? Number(old.tarif) : (status === 'MASUK' ? w.tarif_harian : 0), catatan: str(p.catatan, 200) };
    if (status === 'MASUK' && !row.tarif) row.tarif = w.tarif_harian;
    this._put('Kehadiran', row);
    this._log(old ? 'UBAH' : 'TAMBAH', 'Kehadiran', id, tanggal + ' ' + status);
    return row;
  };
  Service.prototype.attendance = function (from, to) {
    return this.store.all('Kehadiran').filter(function (a) { return a.tanggal >= from && a.tanggal <= to; })
      .map(function (a) { return { id: a.id, pekerja_id: a.pekerja_id, tanggal: a.tanggal, status: a.status, tarif: Number(a.tarif), catatan: a.catatan || '' }; });
  };
  /** Rekap penggajian per periode untuk satu bulan (dihitung dari kehadiran aktual). */
  Service.prototype.payrollMonth = function (p) {
    var ym = p.bulan; if (!/^\d{4}-\d{2}$/.test(ym)) fail('Bulan tidak valid.');
    var self = this, paid = this._byId('Penggajian'), today = this.today();
    var workers = this.workers();
    var rows = [];
    workers.forEach(function (w) {
      CC.payrollPeriods(ym).forEach(function (per) {
        var id = per.id + '-' + w.id;
        var att = self.attendance(per.from, per.to).filter(function (a) { return a.pekerja_id === w.id; });
        var wage = CC.wageExpense(att, per.from, per.to);
        var pr = paid[id];
        rows.push({ id: id, pekerja_id: w.id, nama: w.nama, bulan: ym, periode: per.periode, from: per.from, to: per.to,
          jatuh_tempo: per.due, hari_kerja: wage.days, total_upah: wage.total,
          status: pr && pr.status === 'DIBAYAR' ? 'DIBAYAR' : 'BELUM DIBAYAR',
          tgl_bayar: pr ? pr.tgl_bayar : '', nominal_bayar: pr ? Number(pr.nominal_bayar) : 0,
          terlambat: !(pr && pr.status === 'DIBAYAR') && per.due < today && wage.total > 0 });
      });
    });
    return { bulan: ym, periods: rows, attendance: this.attendance(ym + '-01', CC.monthRange(ym).to) };
  };
  Service.prototype.payPayroll = function (p) {
    var ym = String(p.id || '').slice(5, 9) + '-' + String(p.id || '').slice(9, 11);
    var month = this.payrollMonth({ bulan: ym });
    var per = month.periods.filter(function (x) { return x.id === p.id; })[0];
    if (!per) fail('Periode penggajian tidak ditemukan.');
    var old = this._byId('Penggajian')[p.id];
    if (p.batal) {
      if (!old) return per;
      old.status = 'BELUM DIBAYAR'; old.tgl_bayar = ''; old.nominal_bayar = 0;
      this._put('Penggajian', old);
      this._log('BATAL BAYAR', 'Penggajian', p.id, per.nama + ' ' + per.periode + ' ' + ym);
      return old;
    }
    var row = { id: p.id, pekerja_id: per.pekerja_id, bulan: ym, periode: per.periode, tgl_mulai: per.from, tgl_selesai: per.to,
      hari_kerja: per.hari_kerja, total_upah: per.total_upah, jatuh_tempo: per.jatuh_tempo,
      tgl_bayar: date(p.tgl_bayar, 'Tanggal bayar'), nominal_bayar: money(p.nominal_bayar == null ? per.total_upah : p.nominal_bayar, 'Nominal bayar'),
      status: 'DIBAYAR', catatan: str(p.catatan, 200) };
    if (!row.nominal_bayar) fail('Nominal bayar harus lebih dari 0.');
    this._put('Penggajian', row);
    this._log('BAYAR', 'Penggajian', p.id, per.nama + ' ' + per.periode + ' ' + ym + ' ' + row.nominal_bayar + ' tgl ' + row.tgl_bayar);
    return row;
  };

  // ---------- sewa ----------
  Service.prototype.rents = function (p) {
    var s = this.settings(), byId = this._byId('Pembayaran_Sewa'), today = this.today();
    var from = (p && p.from) || CC.monthKey(CC.addDays(today, -330)), to = (p && p.to) || CC.monthKey(today);
    if (s.sewa_mulai && from < s.sewa_mulai) from = s.sewa_mulai;
    if (from > to) return [];
    return CC.monthsBetween(from + '-01', to + '-01').map(function (ym) {
      var r = byId['RENT-' + ym.replace('-', '')];
      var row = r ? { id: r.id, bulan: ym, nominal: Number(r.nominal), jatuh_tempo: r.jatuh_tempo, tgl_bayar: r.tgl_bayar || '',
        status: r.status, catatan: r.catatan || '' }
        : { id: 'RENT-' + ym.replace('-', ''), bulan: ym, nominal: s.sewa_bulanan, jatuh_tempo: CC.rentDue(ym, s.sewa_jatuh_tempo),
          tgl_bayar: '', status: 'BELUM', catatan: '' };
      row.pengingat = CC.rentStatus(row, today, s.pengingat_sewa_hari);
      return row;
    }).reverse();
  };
  Service.prototype.payRent = function (p) {
    if (!/^\d{4}-\d{2}$/.test(p.bulan || '')) fail('Bulan tidak valid.');
    var s = this.settings(), id = 'RENT-' + p.bulan.replace('-', '');
    var old = this._byId('Pembayaran_Sewa')[id];
    var row = { id: id, bulan: p.bulan, nominal: money(p.nominal == null ? (old ? old.nominal : s.sewa_bulanan) : p.nominal, 'Nilai sewa'),
      jatuh_tempo: old ? old.jatuh_tempo : CC.rentDue(p.bulan, s.sewa_jatuh_tempo), catatan: str(p.catatan, 200) };
    if (p.batal) { row.status = 'BELUM'; row.tgl_bayar = ''; }
    else {
      if (old && old.status === 'LUNAS' && !p.edit) fail('Sewa ' + CC.bulanLabel(p.bulan) + ' sudah tercatat LUNAS.');
      row.status = 'LUNAS'; row.tgl_bayar = date(p.tgl_bayar, 'Tanggal bayar');
    }
    this._put('Pembayaran_Sewa', row);
    this._log(p.batal ? 'BATAL BAYAR' : 'BAYAR', 'Pembayaran_Sewa', id, p.bulan + ' ' + row.nominal + ' ' + (row.tgl_bayar || ''));
    return row;
  };

  // ---------- data untuk laporan ----------
  Service.prototype.reportData = function (p) {
    var from = date(p.from), to = date(p.to);
    var self = this;
    return {
      settings: this.settings(),
      days: this._assembleDays(from, to),
      expenses: this.listExpenses({ from: from, to: to }),
      attendance: this.attendance(from, to),
      payroll: this.store.all('Penggajian').map(function (r) { return { id: r.id, status: r.status, tgl_bayar: r.tgl_bayar, nominal_bayar: Number(r.nominal_bayar) }; }),
      rents: this.store.all('Pembayaran_Sewa').map(function (r) { return { bulan: r.bulan, nominal: Number(r.nominal), status: r.status, tgl_bayar: r.tgl_bayar }; }),
      settlements: this.store.all('Settlement_Platform').filter(function (x) { return !bool(x.deleted); })
        .map(function (x) { return { id: x.id, tanggal_cair: x.tanggal_cair, platform: x.platform, nominal_bersih: Number(x.nominal_bersih),
          periode_dari: x.periode_dari, periode_sampai: x.periode_sampai, catatan: x.catatan }; }),
      from: from, to: to, today: self.today()
    };
  };

  Service.prototype.listLog = function (p) {
    var n = Math.min(int((p && p.limit) || 100, 'Limit', 1), 500);
    return this.store.all('Log_Aktivitas').sort(function (a, b) { return a.waktu < b.waktu ? 1 : -1; }).slice(0, n);
  };

  // ---------- impor historis ----------
  /**
   * payload: { days:[{tanggal,status,items:[{kode,pcs}],payments,catatan}], expenses:[], attendance:[{tanggal,tarif,catatan}],
   *            payroll:[{bulan,periode,tgl_bayar}], rents:[{bulan,tgl_bayar}] }
   * Harga & HPP diambil dari master pada saat impor (kode produk wajib ada di master).
   * overwrite=false: tanggal yang sudah ada dilewati (tidak ditimpa).
   */
  Service.prototype.importHistory = function (p) {
    var x = p.payload || {}, self = this, res = { hari: 0, dilewati: [], pengeluaran: 0, kehadiran: 0, gaji: 0, sewa: 0 };
    var byKode = {}; this.products().forEach(function (q) { byKode[q.kode] = q; });
    var worker = this.workers().filter(function (w) { return w.aktif; })[0];
    var exist = {}; this.store.all('Transaksi_Harian').forEach(function (t) { exist[t.tanggal] = true; });
    var today = this.today; this.today = function () { return '9999-12-31'; }; // impor boleh tanggal berapa pun yang lalu
    try {
      (x.days || []).forEach(function (d) {
        if (exist[d.tanggal] && !p.overwrite) { res.dilewati.push(d.tanggal); return; }
        var items = (d.items || []).map(function (it) {
          var q = byKode[it.kode]; if (!q) fail('Kode produk ' + it.kode + ' belum ada di master produk.');
          return { produk_id: q.id, pcs: it.pcs };
        });
        self.saveDay({ mode: 'edit', day: { tanggal: d.tanggal, status: d.status, items: items, payments: d.payments,
          catatan: d.catatan, alasan_selisih: d.alasan_selisih, sumber: 'impor' } });
        res.hari++;
      });
      var expKeys = {};
      this.store.all('Pengeluaran').forEach(function (e) { if (!bool(e.deleted)) expKeys[e.tanggal + '|' + e.nominal + '|' + e.catatan] = true; });
      (x.expenses || []).forEach(function (e) {
        var k = e.tanggal + '|' + e.nominal + '|' + e.catatan;
        if (expKeys[k]) return; // anti dobel saat impor ulang
        self.saveExpense({ expense: e }); res.pengeluaran++;
      });
      if (worker) {
        (x.attendance || []).forEach(function (a) {
          var id = 'ATT-' + worker.id + '-' + a.tanggal.replace(/-/g, '');
          self._put('Kehadiran', { id: id, pekerja_id: worker.id, tanggal: date(a.tanggal), status: 'MASUK',
            tarif: money(a.tarif, 'Tarif'), catatan: str(a.catatan, 200) });
          res.kehadiran++;
        });
        (x.payroll || []).forEach(function (g) {
          var id = 'PAYR-' + g.bulan.replace('-', '') + '-' + g.periode + '-' + worker.id;
          var cur = self._byId('Penggajian')[id];
          if (cur && cur.status === 'DIBAYAR') return;
          self.today = today;
          self.payPayroll({ id: id, tgl_bayar: g.tgl_bayar, catatan: g.catatan || 'Impor historis (diasumsikan dibayar)' });
          self.today = function () { return '9999-12-31'; };
          res.gaji++;
        });
      }
      (x.rents || []).forEach(function (r) {
        var cur = self._byId('Pembayaran_Sewa')['RENT-' + r.bulan.replace('-', '')];
        if (cur && cur.status === 'LUNAS') return;
        self.payRent({ bulan: r.bulan, tgl_bayar: r.tgl_bayar, catatan: r.catatan || 'Impor historis' });
        res.sewa++;
      });
    } finally { this.today = today; }
    this._log('IMPOR', 'Semua', '-', JSON.stringify(res).slice(0, 400));
    return res;
  };

  /** Pemanggil tunggal: action + payload. */
  Service.prototype.handle = function (action, payload) {
    var allowed = ['bootstrap', 'getDay', 'listDays', 'saveDay', 'listExpenses', 'saveExpense', 'deleteExpense',
      'saveSettlement', 'deleteSettlement', 'setAttendance', 'payrollMonth', 'payPayroll', 'rents', 'payRent',
      'reportData', 'saveProduct', 'saveWorker', 'saveSettings', 'listLog', 'importHistory'];
    if (allowed.indexOf(action) < 0) fail('Aksi tidak dikenal.');
    return this[action](payload || {});
  };

  /** Isi awal: master produk dari sheet Harga Satuan, 1 pekerja, pengaturan default. */
  Service.prototype.seed = function (seed) {
    var self = this;
    if (this.products().length) return false;
    (seed.products || []).forEach(function (p, i) {
      var row = { id: uid('PRD'), kode: p.kode, nama: p.nama, kategori: p.kategori || 'Menu', harga_jual: p.harga_jual,
        hpp: p.hpp, aktif: p.aktif !== false, urutan: i + 1 };
      self._put('Master_Produk', row);
      self._put('Riwayat_Harga', { id: uid('HRG'), produk_id: row.id, kode: row.kode, harga_jual: row.harga_jual, hpp: row.hpp,
        berlaku_mulai: seed.berlaku_mulai || '2026-08-01' });
    });
    if (!this.workers().length) this.saveWorker({ worker: { nama: seed.pekerja || 'Pekerja 1', tarif_harian: DEFAULT_SETTINGS.upah_harian } });
    this._log('SEED', 'Master_Produk', '-', (seed.products || []).length + ' produk');
    return true;
  };

  var api = { Service: Service, SCHEMA: SCHEMA, DEFAULT_SETTINGS: DEFAULT_SETTINGS, ValidationError: ValidationError, uid: uid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CCService = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
