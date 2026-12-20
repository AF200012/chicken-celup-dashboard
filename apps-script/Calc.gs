// FILE INI DIBUAT OTOMATIS dari js/calc.js (node tools/build-apps-script.js). Jangan diedit langsung.
/*
 * Chicken Celup – perhitungan keuangan.
 * File ini dipakai bersama oleh frontend (browser) dan backend (Google Apps Script),
 * sehingga rumus hanya ada di satu tempat.
 *
 * Semua tanggal berupa string 'YYYY-MM-DD'. Semua nominal dalam rupiah (angka).
 */
(function (root) {
  'use strict';

  var METODE = ['CASH', 'GRAB', 'SHOPEE', 'GOFOOD', 'QRIS'];
  var METODE_LABEL = { CASH: 'Cash', GRAB: 'GrabFood', SHOPEE: 'ShopeeFood', GOFOOD: 'GoFood', QRIS: 'QRIS' };
  var ONLINE = ['GRAB', 'SHOPEE', 'GOFOOD'];
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus',
    'September', 'Oktober', 'November', 'Desember'];

  // ---------- tanggal ----------
  function parse(s) {
    var p = String(s).split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function iso(d) {
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function addDays(s, n) { var d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function dayName(s) { return HARI[parse(s).getUTCDay()]; }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); } // m: 1..12
  function monthKey(s) { return s.slice(0, 7); }
  function isValidDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
    return iso(parse(s)) === s;
  }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  /** Senin–Minggu yang memuat tanggal s. */
  function weekRange(s) {
    var dow = parse(s).getUTCDay(); // 0 = Minggu
    var start = addDays(s, dow === 0 ? -6 : 1 - dow);
    return { from: start, to: addDays(start, 6) };
  }
  function monthRange(ym) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    return { from: ym + '-01', to: ym + '-' + pad(daysInMonth(y, m)) };
  }
  function eachDay(from, to, fn) {
    for (var d = from; d <= to; d = addDays(d, 1)) fn(d);
  }
  function monthsBetween(from, to) {
    var out = [], ym = monthKey(from), end = monthKey(to);
    while (ym <= end) {
      out.push(ym);
      var y = +ym.slice(0, 4), m = +ym.slice(5, 7) + 1;
      if (m > 12) { m = 1; y++; }
      ym = y + '-' + pad(m);
    }
    return out;
  }

  // ---------- penjualan harian ----------
  function num(v) { v = Number(v); return isFinite(v) ? v : 0; }

  /** Total satu transaksi harian. items memakai harga & HPP yang tersimpan di transaksi. */
  function dayTotals(day) {
    var t = { items: 0, omzet: 0, hpp: 0, margin: 0, penerimaan: 0, selisih: 0, online: 0, metode: {} };
    (day.items || []).forEach(function (it) {
      var pcs = num(it.pcs);
      t.items += pcs;
      t.omzet += pcs * num(it.harga_jual);
      t.hpp += pcs * num(it.hpp);
    });
    t.margin = t.omzet - t.hpp;
    METODE.forEach(function (k) {
      var v = num(day.payments && day.payments[k]);
      t.metode[k] = v;
      t.penerimaan += v;
      if (ONLINE.indexOf(k) >= 0) t.online += v;
    });
    t.selisih = t.penerimaan - t.omzet;
    return t;
  }

  // ---------- penggajian ----------
  /** Periode 1 = tgl 1–14 (dibayar akhir minggu ke-2), periode 2 = tgl 15–akhir bulan. */
  function payrollPeriods(ym) {
    var r = monthRange(ym);
    return [
      { id: 'PAYR-' + ym.replace('-', '') + '-P1', bulan: ym, periode: 'P1', from: r.from, to: ym + '-14', due: ym + '-14' },
      { id: 'PAYR-' + ym.replace('-', '') + '-P2', bulan: ym, periode: 'P2', from: ym + '-15', to: r.to, due: r.to }
    ];
  }
  function payrollPeriodOf(s) {
    var ps = payrollPeriods(monthKey(s));
    return s <= ps[0].to ? ps[0] : ps[1];
  }
  /** Beban upah = hari MASUK × tarif yang tersimpan di baris kehadiran. */
  function wageExpense(attendance, from, to) {
    var days = 0, total = 0;
    (attendance || []).forEach(function (a) {
      if (a.status === 'MASUK' && a.tanggal >= from && a.tanggal <= to) {
        days++;
        total += num(a.tarif);
      }
    });
    return { days: days, total: total };
  }

  // ---------- sewa ----------
  function rentNominal(ym, rents, defaultRent) {
    var r = (rents || []).filter(function (x) { return x.bulan === ym; })[0];
    return r ? num(r.nominal) : num(defaultRent);
  }
  /**
   * Beban sewa untuk rentang tanggal: proporsional per hari kalender.
   * Satu bulan penuh = tepat nilai sewa bulan itu (diakui sekali per bulan).
   */
  function rentExpense(from, to, rents, defaultRent, startYm) {
    var total = 0;
    monthsBetween(from, to).forEach(function (ym) {
      if (startYm && ym < startYm) return; // sebelum mulai sewa tidak ada beban
      var r = monthRange(ym);
      var a = from > r.from ? from : r.from, b = to < r.to ? to : r.to;
      var n = diffDays(a, b) + 1, dim = diffDays(r.from, r.to) + 1;
      var nominal = rentNominal(ym, rents, defaultRent);
      total += n === dim ? nominal : nominal * n / dim;
    });
    return total;
  }
  /** Status pengingat sewa. */
  function rentStatus(rent, today, remindDays) {
    if (rent.status === 'LUNAS') return 'LUNAS';
    remindDays = remindDays == null ? 3 : remindDays;
    var d = diffDays(today, rent.jatuh_tempo);
    if (d < 0) return 'TERLAMBAT';
    if (d === 0) return 'HARI_INI';
    if (d <= remindDays) return 'MENDEKATI';
    return 'BELUM';
  }
  function rentDue(ym, dueDay) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    return ym + '-' + pad(Math.min(num(dueDay) || 10, daysInMonth(y, m)));
  }

  // ---------- ringkasan periode ----------
  /**
   * data: { days:[], expenses:[], attendance:[], payroll:[], rents:[], settlements:[], settings:{} }
   * Menghasilkan laporan penjualan, laba-rugi, arus kas, penerimaan platform, statistik produk & operasional.
   */
  function summarize(data, from, to) {
    var settings = data.settings || {};
    var days = (data.days || []).filter(function (d) { return d.tanggal >= from && d.tanggal <= to; })
      .sort(function (a, b) { return a.tanggal < b.tanggal ? -1 : 1; });

    var s = {
      from: from, to: to,
      hariBuka: 0, hariTutup: 0, hariTercatat: days.length,
      items: 0, omzet: 0, hpp: 0, margin: 0, penerimaan: 0, selisih: 0,
      metode: {}, produk: {}, harian: [], perHari: {}
    };
    METODE.forEach(function (k) { s.metode[k] = 0; });

    days.forEach(function (d) {
      var t = dayTotals(d);
      if (d.status === 'TUTUP') s.hariTutup++; else s.hariBuka++;
      s.items += t.items; s.omzet += t.omzet; s.hpp += t.hpp; s.margin += t.margin;
      s.penerimaan += t.penerimaan; s.selisih += t.selisih;
      METODE.forEach(function (k) { s.metode[k] += t.metode[k]; });
      (d.items || []).forEach(function (it) {
        var key = it.kode || it.produk_id;
        var p = s.produk[key] || (s.produk[key] = { kode: it.kode, nama: it.nama, pcs: 0, omzet: 0, hpp: 0, margin: 0 });
        var pcs = num(it.pcs);
        p.pcs += pcs; p.omzet += pcs * num(it.harga_jual); p.hpp += pcs * num(it.hpp);
        p.margin = p.omzet - p.hpp;
      });
      s.harian.push({ tanggal: d.tanggal, status: d.status, items: t.items, omzet: t.omzet, margin: t.margin, penerimaan: t.penerimaan, selisih: t.selisih });
      if (d.status !== 'TUTUP') {
        var hn = dayName(d.tanggal);
        var h = s.perHari[hn] || (s.perHari[hn] = { hari: hn, n: 0, omzet: 0, items: 0 });
        h.n++; h.omzet += t.omzet; h.items += t.items;
      }
    });

    // Beban & pengeluaran
    var exp = (data.expenses || []).filter(function (e) { return !e.deleted && e.tanggal >= from && e.tanggal <= to; });
    s.pengeluaran = { Operasional: 0, 'Lain-lain': 0, total: 0 };
    exp.forEach(function (e) {
      var k = e.kategori === 'Lain-lain' ? 'Lain-lain' : 'Operasional';
      s.pengeluaran[k] += num(e.nominal);
      s.pengeluaran.total += num(e.nominal);
    });
    var w = wageExpense(data.attendance, from, to);
    s.hariKerja = w.days;
    s.bebanUpah = w.total;
    s.bebanSewa = rentExpense(from, to, data.rents, settings.sewa_bulanan, settings.sewa_mulai);
    s.totalBeban = s.pengeluaran.total + s.bebanUpah + s.bebanSewa;
    s.labaOperasional = s.margin - s.totalBeban;

    // Arus kas (berdasarkan tanggal uang masuk/keluar)
    var useSettlement = settings.mode_online === 'settlement';
    var kasMasuk = s.metode.CASH + s.metode.QRIS;
    var onlineMasuk = 0;
    if (useSettlement) {
      (data.settlements || []).forEach(function (x) {
        if (!x.deleted && x.tanggal_cair >= from && x.tanggal_cair <= to) onlineMasuk += num(x.nominal_bersih);
      });
    } else {
      onlineMasuk = s.metode.GRAB + s.metode.SHOPEE + s.metode.GOFOOD;
    }
    kasMasuk += onlineMasuk;
    var upahDibayar = 0, sewaDibayar = 0;
    (data.payroll || []).forEach(function (p) {
      if (p.status === 'DIBAYAR' && p.tgl_bayar >= from && p.tgl_bayar <= to) upahDibayar += num(p.nominal_bayar);
    });
    (data.rents || []).forEach(function (r) {
      if (r.status === 'LUNAS' && r.tgl_bayar && r.tgl_bayar >= from && r.tgl_bayar <= to) sewaDibayar += num(r.nominal);
    });
    s.kas = {
      masukTunaiQris: s.metode.CASH + s.metode.QRIS,
      masukOnline: onlineMasuk,
      masuk: kasMasuk,
      keluarPengeluaran: s.pengeluaran.total,
      keluarUpah: upahDibayar,
      keluarSewa: sewaDibayar,
      keluar: s.pengeluaran.total + upahDibayar + sewaDibayar
    };
    s.kas.bersih = s.kas.masuk - s.kas.keluar;

    // Statistik operasional
    s.rataOmzet = s.hariBuka ? s.omzet / s.hariBuka : 0;
    s.rataItem = s.hariBuka ? s.items / s.hariBuka : 0;
    var best = null;
    Object.keys(s.perHari).forEach(function (k) {
      var h = s.perHari[k]; h.rata = h.omzet / h.n;
      if (!best || h.rata > best.rata) best = h;
    });
    s.hariTerbaik = best;
    s.produkList = Object.keys(s.produk).map(function (k) { return s.produk[k]; });
    return s;
  }

  /** Produk yang PCS-nya turun > threshold dibanding periode sebelumnya yang sama panjang. */
  function decliningProducts(data, to, spanDays, threshold) {
    spanDays = spanDays || 28; threshold = threshold == null ? 0.2 : threshold;
    var curFrom = addDays(to, -(spanDays - 1));
    var prevTo = addDays(curFrom, -1), prevFrom = addDays(prevTo, -(spanDays - 1));
    var cur = summarize(data, curFrom, to).produk, prev = summarize(data, prevFrom, prevTo).produk;
    return Object.keys(prev).map(function (k) {
      var a = prev[k].pcs, b = cur[k] ? cur[k].pcs : 0;
      return { kode: k, nama: prev[k].nama, sebelum: a, sekarang: b, perubahan: a ? (b - a) / a : 0 };
    }).filter(function (x) { return x.sebelum >= 5 && x.perubahan <= -threshold; })
      .sort(function (x, y) { return x.perubahan - y.perubahan; });
  }

  function groupBy(harian, keyFn) {
    var m = {}, order = [];
    harian.forEach(function (h) {
      var k = keyFn(h.tanggal);
      if (!m[k]) { m[k] = { key: k, omzet: 0, margin: 0, items: 0, penerimaan: 0 }; order.push(k); }
      m[k].omzet += h.omzet; m[k].margin += h.margin; m[k].items += h.items; m[k].penerimaan += h.penerimaan;
    });
    return order.map(function (k) { return m[k]; });
  }

  // ---------- format Indonesia ----------
  function rupiah(n) {
    n = Math.round(num(n));
    var neg = n < 0; n = Math.abs(n);
    var s = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-' : '') + 'Rp' + s;
  }
  function angka(n, dec) {
    n = num(n);
    var f = dec ? n.toFixed(dec) : String(Math.round(n));
    var parts = f.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return parts.join(',');
  }
  function tgl(s) { if (!s) return ''; var p = s.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function bulanLabel(ym) { return BULAN[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4); }
  // ---------- perkiraan laba harian ----------
  function liburList(settings) {
    return String((settings && settings.hari_libur) || 'Jumat,Minggu').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  }
  /** Jumlah hari kerja terjadwal dalam sebulan (semua hari kecuali hari libur reguler, mis. Jumat & Minggu). */
  function hariJadwalBuka(ym, libur) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7), n = daysInMonth(y, m), c = 0;
    for (var d = 1; d <= n; d++) if (libur.indexOf(dayName(ym + '-' + pad(d))) < 0) c++;
    return c;
  }
  /**
   * Perkiraan laba per hari buka = margin hari itu − upah harian − jatah sewa per hari kerja.
   * Jatah sewa = sewa bulan itu ÷ jumlah hari kerja terjadwal bulan itu (asumsi libur reguler).
   * opt: { settings, upah (Rp/hari, total semua pekerja), rents (opsional, nominal sewa per bulan) }
   * Pengeluaran operasional & lain-lain tidak ikut dipotong.
   */
  function estimasiLaba(day, opt) {
    var st = opt.settings || {};
    var libur = liburList(st);
    var ym = monthKey(day.tanggal);
    var sewaBulan = num(st.sewa_bulanan);
    (opt.rents || []).forEach(function (r) { if (r.bulan === ym && num(r.nominal) > 0) sewaBulan = num(r.nominal); });
    if (st.sewa_mulai && ym < st.sewa_mulai) sewaBulan = 0;
    var hk = hariJadwalBuka(ym, libur) || 1;
    var t = dayTotals(day);
    var upah = opt.upah != null ? num(opt.upah) : num(st.upah_harian);
    var sewa = Math.round(sewaBulan / hk);
    return { tanggal: day.tanggal, margin: t.margin, upah: upah, sewa: sewa, hariKerjaBulan: hk, laba: t.margin - upah - sewa };
  }
  function estimasiLabaPeriode(data, from, to, opt) {
    opt = Object.assign({ settings: data.settings, rents: data.rents }, opt || {});
    var list = (data.days || []).filter(function (d) { return d.status === 'BUKA' && d.tanggal >= from && d.tanggal <= to; })
      .sort(function (a, b) { return a.tanggal < b.tanggal ? -1 : 1; })
      .map(function (d) { return estimasiLaba(d, opt); });
    var tot = list.reduce(function (a, x) { a.margin += x.margin; a.upah += x.upah; a.sewa += x.sewa; a.laba += x.laba; return a; }, { margin: 0, upah: 0, sewa: 0, laba: 0 });
    tot.hari = list.length; tot.rata = list.length ? tot.laba / list.length : 0;
    return { list: list, total: tot };
  }

  /** 'DD/MM/YYYY' -> 'YYYY-MM-DD' (null bila tidak valid) */
  function parseTgl(s) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s).trim());
    if (!m) return null;
    var out = m[3] + '-' + pad(+m[2]) + '-' + pad(+m[1]);
    return isValidDate(out) ? out : null;
  }

  var api = {
    METODE: METODE, METODE_LABEL: METODE_LABEL, ONLINE: ONLINE, HARI: HARI, BULAN: BULAN,
    parse: parse, iso: iso, pad: pad, addDays: addDays, dayName: dayName, daysInMonth: daysInMonth,
    monthKey: monthKey, isValidDate: isValidDate, diffDays: diffDays, weekRange: weekRange,
    monthRange: monthRange, eachDay: eachDay, monthsBetween: monthsBetween,
    dayTotals: dayTotals, payrollPeriods: payrollPeriods, payrollPeriodOf: payrollPeriodOf,
    wageExpense: wageExpense, rentExpense: rentExpense, rentStatus: rentStatus, rentDue: rentDue,
    summarize: summarize, decliningProducts: decliningProducts, groupBy: groupBy,
    rupiah: rupiah, angka: angka, tgl: tgl, bulanLabel: bulanLabel, parseTgl: parseTgl,
    hariJadwalBuka: hariJadwalBuka, estimasiLaba: estimasiLaba, estimasiLabaPeriode: estimasiLabaPeriode
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CC = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
