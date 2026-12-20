// FILE INI DIBUAT OTOMATIS dari js/importer.js (node tools/build-apps-script.js). Jangan diedit langsung.
/*
 * Impor data historis dari "Catatan keuangan.xlsx" (sheet Rekap Harian).
 * Input: baris-baris sheet sebagai array 2D (hasil SheetJS sheet_to_json {header:1}).
 * Output: payload untuk Service.importHistory + laporan koreksi yang diterapkan.
 *
 * Koreksi yang diterapkan (hasil audit 20/12/2026):
 *  - Tanggal diambil dari blok bulan (AGUSTUS, SEPTEMBER, ...) + nomor hari; tanggal yang salah bulan dikoreksi.
 *  - Kentang (K, KCC, KMC) ikut dihitung sebagai item.
 *  - Sewa per hari (Booth) TIDAK diimpor sebagai biaya harian; sewa diakui Rp800.000 sekali per bulan.
 *  - Upah diimpor sebagai kehadiran (tarif sesuai periode; 2 pekerja = tarif ×2 dengan catatan).
 *  - Hari tanpa rincian metode pembayaran: total penerimaan dicatat sebagai Cash dengan catatan.
 */
(function (root) {
  'use strict';
  var CC = root.CC || (typeof require !== 'undefined' ? require('./calc.js') : null);

  var KODE = { 'CO': 'CO', 'CO+N': 'CO-N', 'CC': 'CC', 'CC+N': 'CC-N', 'MCC': 'MCC', 'MCC+N': 'MCC-N', 'SC': 'SC',
    'DC-M': 'DM', 'DC-J': 'DJ', 'D-C': 'DCS', 'D-T': 'DT', 'NS': 'NS', 'K': 'K', 'KCC': 'KCC', 'KMC': 'KMC' };
  var BULAN_MAP = { JANUARI: 1, FEBRUARI: 2, MARET: 3, APRIL: 4, MEI: 5, JUNI: 6, JULI: 7, AGUSTUS: 8,
    SEPTEMBER: 9, OKTOBER: 10, NOVEMBER: 11, DESEMBER: 12 };
  var HARI_SET = { MINGGU: 1, SENIN: 1, SELASA: 1, RABU: 1, KAMIS: 1, JUMAT: 1, SABTU: 1 };

  /** Master produk awal sesuai sheet Harga Satuan (dikonfirmasi owner 20/12/2026 sebagai harga berlaku). */
  var MASTER_AWAL = [
    { kode: 'CO', nama: 'Chicken Original', kategori: 'Chicken', harga_jual: 8000, hpp: 5425 },
    { kode: 'CO-N', nama: 'Chicken Original + Nasi', kategori: 'Chicken', harga_jual: 12000, hpp: 7091 },
    { kode: 'CC', nama: 'Chicken Celup', kategori: 'Chicken', harga_jual: 13000, hpp: 8099 },
    { kode: 'CC-N', nama: 'Chicken Celup + Nasi', kategori: 'Chicken', harga_jual: 16000, hpp: 9766 },
    { kode: 'MCC', nama: 'Mini Chicken Celup', kategori: 'Chicken', harga_jual: 10000, hpp: 6556 },
    { kode: 'MCC-N', nama: 'Mini Chicken Celup + Nasi', kategori: 'Chicken', harga_jual: 13000, hpp: 8223 },
    { kode: 'K', nama: 'Kentang', kategori: 'Kentang', harga_jual: 10000, hpp: 6000 },
    { kode: 'KCC', nama: 'Kentang Chicken Celup', kategori: 'Kentang', harga_jual: 18000, hpp: 12099 },
    { kode: 'KMC', nama: 'Kentang Mini Chicken', kategori: 'Kentang', harga_jual: 15000, hpp: 10556 },
    { kode: 'SC', nama: 'Sempol Celup', kategori: 'Sempol & Dimsum', harga_jual: 10000, hpp: 6568 },
    { kode: 'DM', nama: 'Dimsum Mini', kategori: 'Sempol & Dimsum', harga_jual: 10000, hpp: 7510, aktif: false },
    { kode: 'DJ', nama: 'Dimsum Jumbo', kategori: 'Sempol & Dimsum', harga_jual: 13000, hpp: 8559 },
    { kode: 'DCS', nama: 'Dimsum Casserole', kategori: 'Sempol & Dimsum', harga_jual: 28000, hpp: 19687, aktif: false },
    { kode: 'DT', nama: 'Dimsum Tray', kategori: 'Sempol & Dimsum', harga_jual: 30000, hpp: 20498 },
    { kode: 'SAUS', nama: 'Extra Saus', kategori: 'Tambahan', harga_jual: 4000, hpp: 2000 },
    { kode: 'NS', nama: 'Nasi', kategori: 'Tambahan', harga_jual: 4000, hpp: 1667 },
    { kode: 'NDJ', nama: 'Nasi Daun Jeruk', kategori: 'Tambahan', harga_jual: 5000, hpp: 2000 },
    { kode: 'MIN', nama: 'Le Minerale', kategori: 'Minuman', harga_jual: 4000, hpp: 4000 }
  ];

  function colIndex(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }
  function cell(row, i) { return row && i < row.length ? row[i] : null; }
  function num(v) { if (v == null || v === '') return 0; var n = Number(v); return isFinite(n) ? n : 0; }
  function up(v) { return v == null ? '' : String(v).trim().toUpperCase(); }

  /** Nilai sel tanggal -> {y,m,d} atau null. Menerima Date, serial Excel, 'DD/MM/YYYY', 'YYYY-MM-DD'. */
  function readDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) {
      // SheetJS memberi Date tengah malam waktu lokal
      return { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
    }
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      var dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
    }
    var s = String(v).trim(), m;
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return { y: +m[3], m: +m[2], d: +m[1] };
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return { y: +m[1], m: +m[2], d: +m[3] };
    return null;
  }
  function ymd(y, m, d) { return y + '-' + CC.pad(m) + '-' + CC.pad(d); }

  /**
   * rows: array 2D sheet Rekap Harian.
   * opts.tarif(tanggal) -> tarif upah harian historis (default: < 1 Sep 2026 Rp70.000, sesudahnya Rp85.000).
   * opts.abaikanTanggalSetelah: tanggal terakhir yang boleh diimpor (default hari ini).
   */
  function parseRekapHarian(rows, opts) {
    if (!CC) CC = root.CC;
    opts = opts || {};
    var tarif = opts.tarif || function (t) { return t < '2026-09-01' ? 70000 : 85000; };

    // 1. cari baris header kode menu (berisi CO dan Omset)
    var hdr = -1, cols = {};
    for (var r = 0; r < Math.min(rows.length, 40); r++) {
      var row = rows[r] || [];
      var up_ = row.map(up);
      if (up_.indexOf('CO') >= 0 && up_.indexOf('OMSET') >= 0) { hdr = r; break; }
    }
    if (hdr < 0) throw new Error('Header kode menu (CO … Omset) tidak ditemukan. Pastikan memilih sheet "Rekap Harian".');
    var start = (rows[hdr] || []).map(up).indexOf('CO'); // abaikan tabel harga di sisi kiri sheet
    (rows[hdr] || []).forEach(function (v, i) {
      if (i < start) return;
      var k = up(v);
      if (KODE[k] && !(k in cols)) cols[k] = i;
      if (k === 'CASH') cols.CASH = i;
      if (k === 'GO') cols.GO = i;
      if (k === 'GRAB') cols.GRAB = i;
      if (k === 'SHOPEE') cols.SHOPEE = i;
      if (k === 'QRIS') cols.QRIS = i;
      if (k === 'PEK') cols.PEK = i;
      if (k === 'BOOTH') cols.BOOTH = i;
      if (k === 'ONGKIR') cols.ONGKIR = i;
      if (k === 'LAINNYA') cols.LAINNYA = i;
      if (k === 'OMSET') cols.OMSET = i;
      if (k === 'JUMLAH' && 'QRIS' in cols && !('TOTALPAY' in cols)) cols.TOTALPAY = i;
    });
    // kolom No/Hari/Tanggal ada di baris header di atasnya
    var top = rows[hdr - 1] || [];
    top.forEach(function (v, i) {
      if (i >= start) return;
      var k = up(v);
      if (k === 'NO') cols.NO = i;
      if (k === 'HARI') cols.HARI = i;
      if (k === 'TANGGAL') cols.TGL = i;
    });
    ['NO', 'HARI', 'TGL', 'CASH', 'QRIS', 'PEK'].forEach(function (k) {
      if (!(k in cols)) throw new Error('Kolom ' + k + ' tidak ditemukan di sheet.');
    });

    var out = { days: [], expenses: [], attendance: [], payroll: [], rents: [] };
    var notes = [];
    var year = null, month = null, last = null; // last = tanggal baris sebelumnya dalam blok bulan
    var batas = opts.abaikanTanggalSetelah || CC.iso(new Date());

    for (r = hdr + 1; r < rows.length; r++) {
      row = rows[r] || [];
      var noCell = cell(row, cols.NO);
      var bulanBaru = BULAN_MAP[up(noCell)];
      if (bulanBaru) { month = bulanBaru; last = null; continue; }
      if (!month) continue;

      var hari = up(cell(row, cols.HARI));
      var no = typeof noCell === 'number' ? noCell : null;
      var raw = readDate(cell(row, cols.TGL));
      if (raw && !year) year = raw.y;

      var tanggal = null, koreksi = '';
      if (raw && raw.m === month) tanggal = ymd(raw.y, raw.m, raw.d);
      else if (raw && raw.m !== month) {
        // contoh: blok NOVEMBER berisi 2026-10-01 dst. -> pakai bulan blok, hari dari tanggal
        tanggal = ymd(raw.y, month, raw.d);
        koreksi = 'Tanggal di Excel ' + CC.tgl(ymd(raw.y, raw.m, raw.d)) + ' dikoreksi ke ' + CC.tgl(tanggal) + '.';
      } else if (last && (HARI_SET[hari] || no != null || hasData(row, cols))) {
        // baris tanpa tanggal: tanggal sebelumnya + 1, hanya bila masih di bulan yang sama
        var cand = CC.addDays(last, 1);
        if (+cand.slice(5, 7) === month) { tanggal = cand; koreksi = 'Tanggal kosong di Excel, diisi ' + CC.tgl(cand) + '.'; }
      }
      if (!tanggal || !CC.isValidDate(tanggal)) continue;
      if (HARI_SET[hari] && CC.dayName(tanggal).toUpperCase() !== hari) {
        notes.push({ tanggal: tanggal, jenis: 'perlu cek', pesan: 'Nama hari di Excel (' + hari + ') tidak cocok dengan ' + CC.dayName(tanggal) + '.' });
      }
      last = tanggal;
      if (tanggal > batas) continue;

      var items = [];
      Object.keys(KODE).forEach(function (k) {
        if (!(k in cols)) return;
        var pcs = num(cell(row, cols[k]));
        if (pcs > 0) items.push({ kode: KODE[k], pcs: Math.round(pcs) });
      });
      var pay = { CASH: num(cell(row, cols.CASH)), GOFOOD: num(cell(row, cols.GO)), GRAB: num(cell(row, cols.GRAB)),
        SHOPEE: num(cell(row, cols.SHOPEE)), QRIS: num(cell(row, cols.QRIS)) };
      var totalPay = pay.CASH + pay.GOFOOD + pay.GRAB + pay.SHOPEE + pay.QRIS;
      var pek = num(cell(row, cols.PEK));
      var ongkir = num(cell(row, cols.ONGKIR)), lain = num(cell(row, cols.LAINNYA));
      var catatan = [];
      if (koreksi) catatan.push(koreksi);

      if (!items.length && !totalPay && !pek && !ongkir && !lain) continue; // baris kosong

      var omzetExcel = num(cell(row, cols.OMSET));
      var totalExcel = num(cell(row, cols.TOTALPAY));
      if (totalPay && totalExcel && Math.abs(totalExcel - totalPay) >= 1) {
        notes.push({ tanggal: tanggal, jenis: 'dikoreksi', pesan: 'Jumlah penerimaan di Excel ' + CC.rupiah(totalExcel) +
          ' tidak sama dengan rincian metode ' + CC.rupiah(totalPay) + '; yang dipakai rincian metode.' });
      }
      if (items.length && !totalPay && omzetExcel) {
        pay.CASH = omzetExcel;
        catatan.push('Rincian metode pembayaran tidak tercatat di Excel; total dicatat sebagai Cash.');
        notes.push({ tanggal: tanggal, jenis: 'tidak lengkap', pesan: 'Tanpa rincian metode pembayaran, dicatat Cash ' + CC.rupiah(omzetExcel) + '.' });
      }
      out.days.push({ tanggal: tanggal, status: items.length ? 'BUKA' : 'TUTUP', items: items, payments: pay,
        catatan: catatan.join(' '), alasan_selisih: items.length && totalPay ? 'Data historis Excel (potongan platform/pembulatan).' : '' });
      if (koreksi) notes.push({ tanggal: tanggal, jenis: 'dikoreksi', pesan: koreksi });
      if (!items.length) notes.push({ tanggal: tanggal, jenis: 'perlu cek', pesan: 'Tanpa penjualan tetapi ada biaya; dicatat toko TUTUP.' });

      if (pek > 0) {
        var t = tarif(tanggal);
        out.attendance.push({ tanggal: tanggal, tarif: t * pek, catatan: pek > 1 ? pek + ' pekerja × ' + CC.rupiah(t) : 'Impor Excel' });
        if (pek > 1) notes.push({ tanggal: tanggal, jenis: 'perlu cek', pesan: pek + ' pekerja tercatat; upah ' + CC.rupiah(t * pek) + '.' });
      }
      if (ongkir > 0) out.expenses.push({ tanggal: tanggal, kategori: 'Operasional', nominal: ongkir, catatan: 'Ongkir (impor Excel)' });
      if (lain > 0) out.expenses.push({ tanggal: tanggal, kategori: 'Lain-lain', nominal: lain, catatan: 'Lainnya (impor Excel)' });
    }

    // Gaji & sewa historis dianggap sudah dibayar (keputusan owner 20/12/2026), sampai bulan data terakhir yang lengkap.
    var months = {};
    out.days.forEach(function (d) { months[CC.monthKey(d.tanggal)] = true; });
    var lastDay = out.days.length ? out.days[out.days.length - 1].tanggal : null;
    Object.keys(months).sort().forEach(function (ym) {
      CC.payrollPeriods(ym).forEach(function (per) {
        if (lastDay && per.from <= lastDay && out.attendance.some(function (a) { return a.tanggal >= per.from && a.tanggal <= per.to; })) {
          out.payroll.push({ bulan: ym, periode: per.periode, tgl_bayar: per.due < lastDay ? per.due : lastDay,
            catatan: 'Impor historis (diasumsikan dibayar)' });
        }
      });
      out.rents.push({ bulan: ym, tgl_bayar: ym + '-10', catatan: 'Impor historis (diasumsikan lunas)' });
    });

    var sum = { hari: out.days.length, buka: 0, items: 0, mulai: out.days.length ? out.days[0].tanggal : null, sampai: lastDay };
    out.days.forEach(function (d) {
      if (d.status === 'BUKA') sum.buka++;
      d.items.forEach(function (i) { sum.items += i.pcs; });
    });
    return { payload: out, notes: notes, ringkasan: sum };
  }

  function hasData(row, cols) {
    var keys = Object.keys(KODE).concat(['CASH', 'QRIS', 'PEK']);
    return keys.some(function (k) { return k in cols && num(cell(row, cols[k])) > 0; });
  }

  var api = { parseRekapHarian: parseRekapHarian, MASTER_AWAL: MASTER_AWAL, KODE: KODE, colIndex: colIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CCImporter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
