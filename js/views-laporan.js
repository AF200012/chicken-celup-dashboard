/* Halaman: Penggajian & Sewa, Rekap Mingguan, Rekap Bulanan + ekspor Excel/PDF. */
(function (root) {
  'use strict';
  var CC = root.CC, UI = root.UI, Api = root.CCApi, App = root.App;
  var esc = UI.esc, rp = UI.rp;
  function kpi() { return App.ui.kpi.apply(null, arguments); }
  function signed(v) { return App.ui.signed(v); }

  // ======================= PENGGAJIAN & SEWA =======================
  App.views.penggajian = {
    title: 'Penggajian & Sewa',
    render: function (el, params) {
      var ym = params.bulan || CC.monthKey(App.today());
      UI.loading(el);
      Promise.all([Api.call('payrollMonth', { bulan: ym }), Api.call('rents', {})])
        .then(function (r) { drawPayroll(el, ym, r[0], r[1]); })
        .catch(function (e) { UI.errorBox(el, e, function () { App.views.penggajian.render(el, params); }); });
    }
  };

  function drawPayroll(el, ym, pm, rents) {
    var today = App.today();
    var worker = App.boot.workers.filter(function (w) { return w.aktif; })[0] || App.boot.workers[0];
    if (!worker) { el.innerHTML = '<div class="card empty">Belum ada pekerja. Tambahkan di <a href="#/pengaturan">Pengaturan</a>.</div>'; return; }
    var att = {}; pm.attendance.filter(function (a) { return a.pekerja_id === worker.id; }).forEach(function (a) { att[a.tanggal] = a; });
    var periods = pm.periods.filter(function (p) { return p.pekerja_id === worker.id; });
    var paidPer = {}; periods.forEach(function (p) { if (p.status === 'DIBAYAR') paidPer[p.periode] = true; });
    var libur = String(App.boot.settings.hari_libur || '').split(',').map(function (s) { return s.trim(); });
    var r = CC.monthRange(ym);
    var firstDow = (CC.parse(r.from).getUTCDay() + 6) % 7; // Senin = 0
    var cells = '';
    ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].forEach(function (d) { cells += '<div class="dow">' + d + '</div>'; });
    for (var i = 0; i < firstDow; i++) cells += '<div></div>';
    CC.eachDay(r.from, r.to, function (d) {
      var a = att[d], cls = a ? (a.status === 'MASUK' ? 'masuk' : 'tidak') : '';
      if (libur.indexOf(CC.dayName(d)) >= 0) cls += ' libur';
      if (d === today) cls += ' today';
      var locked = paidPer[CC.payrollPeriodOf(d).periode];
      cells += '<button class="d ' + cls + '" data-day="' + d + '" ' + (d > today || locked ? 'disabled' : '') + ' aria-label="' + CC.tgl(d) + ' ' + (a ? a.status : 'belum diisi') + '">' +
        (+d.slice(8)) + '<small>' + (a ? (a.status === 'MASUK' ? 'masuk' : 'tidak') : '') + '</small></button>';
    });
    var totMonth = periods.reduce(function (s, p) { return s + p.total_upah; }, 0);
    var hariMonth = periods.reduce(function (s, p) { return s + p.hari_kerja; }, 0);

    el.innerHTML = App.monthNav(ym, 'penggajian') +
      '<div class="card"><h2>' + UI.icon('users') + esc(worker.nama) + '<span class="spacer"></span><span class="small muted">' + rp(worker.tarif_harian) + ' / hari kerja</span></h2>' +
      '<div class="grid grid-3">' + kpi('Hari kerja bulan ini', hariMonth, '', 'week') + kpi('Total kewajiban upah', rp(totMonth), '', 'wallet') +
      kpi('Sudah dibayar', rp(periods.reduce(function (s, p) { return s + (p.status === 'DIBAYAR' ? p.nominal_bayar : 0); }, 0)), '', 'cash', 'green') + '</div></div>' +
      '<div class="card"><h2>Kalender kehadiran</h2><p class="small muted" style="margin-top:-6px">Ketuk tanggal: kosong → MASUK → TIDAK MASUK → kosong. Hari toko tutup tidak otomatis jadi hari kerja.</p>' +
      '<div class="cal">' + cells + '</div></div>' +
      periods.map(function (p) {
        var status = p.status === 'DIBAYAR' ? '<span class="pill dibayar">DIBAYAR</span>' : (p.terlambat ? '<span class="pill terlambat">BELUM DIBAYAR · lewat jatuh tempo</span>' : '<span class="pill belum">BELUM DIBAYAR</span>');
        return '<div class="card"><h2>Periode ' + (p.periode === 'P1' ? '1 (minggu ke-1 & 2)' : '2 (minggu ke-3 & 4)') + '<span class="spacer"></span>' + status + '</h2>' +
          '<table class="t"><tr><td>Tanggal kerja</td><td class="r">' + CC.tgl(p.from) + ' – ' + CC.tgl(p.to) + '</td></tr>' +
          '<tr><td>Jumlah hari kerja</td><td class="r num">' + p.hari_kerja + ' hari</td></tr>' +
          '<tr><td>Total upah (beban)</td><td class="r num"><b>' + rp(p.total_upah) + '</b></td></tr>' +
          '<tr><td>Jadwal bayar</td><td class="r">' + CC.tgl(p.jatuh_tempo) + '</td></tr>' +
          (p.status === 'DIBAYAR' ? '<tr><td>Dibayar</td><td class="r num">' + rp(p.nominal_bayar) + ' · ' + CC.tgl(p.tgl_bayar) + '</td></tr>' : '') + '</table>' +
          '<div style="margin-top:12px">' + (p.status === 'DIBAYAR'
            ? '<button class="btn ghost sm" data-unpay="' + p.id + '">Batalkan status bayar</button>'
            : '<button class="btn primary block" data-pay="' + p.id + '" ' + (p.total_upah ? '' : 'disabled') + '>Tandai sudah dibayar</button>') + '</div></div>';
      }).join('') +
      rentSection(rents);

    UI.$$('[data-day]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        var d = b.getAttribute('data-day'), cur = att[d] ? att[d].status : '';
        var next = cur === '' ? 'MASUK' : (cur === 'MASUK' ? 'TIDAK' : '');
        b.disabled = true;
        Api.call('setAttendance', { pekerja_id: worker.id, tanggal: d, status: next }).then(function () {
          App.invalidate(); App.views.penggajian.render(el, { bulan: ym });
        }).catch(function (e) { b.disabled = false; App.err(e); });
      });
    });
    UI.$$('[data-pay]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        var p = periods.filter(function (x) { return x.id === b.getAttribute('data-pay'); })[0];
        payModal('Bayar upah ' + CC.tgl(p.from) + '–' + CC.tgl(p.to), p.total_upah, p.jatuh_tempo <= today ? p.jatuh_tempo : today, function (tgl, nominal, close, btn) {
          Api.call('payPayroll', { id: p.id, tgl_bayar: tgl, nominal_bayar: nominal }).then(function () {
            close(); App.invalidate(); UI.toast('Pembayaran upah tercatat.', 'ok'); App.views.penggajian.render(el, { bulan: ym });
          }).catch(function (e) { btn.disabled = false; App.err(e); });
        }, p.hari_kerja + ' hari × ' + rp(worker.tarif_harian));
      });
    });
    UI.$$('[data-unpay]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        UI.confirm('Batalkan status bayar?', '<p class="muted">Pembayaran upah periode ini akan dihapus dari arus kas.</p>', 'Batalkan', true).then(function (ok) {
          if (!ok) return;
          Api.call('payPayroll', { id: b.getAttribute('data-unpay'), batal: true }).then(function () { App.invalidate(); App.views.penggajian.render(el, { bulan: ym }); }).catch(App.err);
        });
      });
    });
    bindRent(el, rents, function () { App.views.penggajian.render(el, { bulan: ym }); });
    App.bindMonthNav(el, 'penggajian');
  }

  function payModal(title, amount, defDate, onOk, note) {
    var today = App.today();
    UI.modal('<h3>' + esc(title) + '</h3>' + (note ? '<p class="muted small">' + esc(note) + '</p>' : '') +
      '<div class="field"><label>Tanggal bayar (uang keluar)</label><input type="date" class="input" name="tgl" value="' + defDate + '" max="' + today + '"></div>' +
      '<div class="field"><label>Nominal dibayar</label>' + UI.moneyInput('nominal', amount) + '</div>' +
      '<div class="actions"><button class="btn ghost" data-close>Batal</button><button class="btn primary" data-ok>Simpan</button></div>', function (m, close) {
      UI.bindMoney(m);
      UI.$('[data-ok]', m).addEventListener('click', function () {
        this.disabled = true;
        onOk(UI.$('[name=tgl]', m).value, UI.moneyVal(UI.$('[name=nominal]', m)), close, this);
      });
    });
  }

  function rentSection(rents) {
    var label = { LUNAS: 'LUNAS', BELUM: 'BELUM DIBAYAR', MENDEKATI: 'MENDEKATI JATUH TEMPO', HARI_INI: 'JATUH TEMPO HARI INI', TERLAMBAT: 'TERLAMBAT' };
    return '<div class="card" id="sewa"><h2>' + UI.icon('home') + 'Sewa tempat<span class="spacer"></span><span class="small muted">' + rp(App.boot.settings.sewa_bulanan) +
      ' / bulan · jatuh tempo tgl ' + App.boot.settings.sewa_jatuh_tempo + '</span></h2>' +
      '<div class="scroll-x"><table class="t"><tr><th>Bulan</th><th class="r">Nilai</th><th>Jatuh tempo</th><th>Dibayar</th><th>Status</th><th></th></tr>' +
      rents.map(function (r) {
        return '<tr><td><b>' + CC.bulanLabel(r.bulan) + '</b></td><td class="r num">' + rp(r.nominal) + '</td><td>' + CC.tgl(r.jatuh_tempo) + '</td><td>' + (r.tgl_bayar ? CC.tgl(r.tgl_bayar) : '–') +
          '</td><td><span class="pill ' + r.pengingat.toLowerCase() + '">' + label[r.pengingat] + '</span></td><td class="r">' +
          (r.status === 'LUNAS' ? '<button class="btn ghost sm" data-rent-undo="' + r.bulan + '">Batal</button>' : '<button class="btn primary sm" data-rent="' + r.bulan + '">Bayar</button>') + '</td></tr>';
      }).join('') + '</table></div></div>';
  }
  function bindRent(el, rents, reload) {
    UI.$$('[data-rent]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        var r = rents.filter(function (x) { return x.bulan === b.getAttribute('data-rent'); })[0];
        payModal('Bayar sewa ' + CC.bulanLabel(r.bulan), r.nominal, App.today(), function (tgl, nominal, close, btn) {
          Api.call('payRent', { bulan: r.bulan, tgl_bayar: tgl, nominal: nominal }).then(function () {
            close(); App.invalidate(); UI.toast('Pembayaran sewa tercatat.', 'ok'); reload();
          }).catch(function (e) { btn.disabled = false; App.err(e); });
        });
      });
    });
    UI.$$('[data-rent-undo]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        UI.confirm('Batalkan status LUNAS sewa ' + CC.bulanLabel(b.getAttribute('data-rent-undo')) + '?', '', 'Batalkan', true).then(function (ok) {
          if (!ok) return;
          Api.call('payRent', { bulan: b.getAttribute('data-rent-undo'), batal: true }).then(function () { App.invalidate(); reload(); }).catch(App.err);
        });
      });
    });
  }

  // ======================= LAPORAN =======================
  function plRows(s, prev, withRentNote) {
    function row(label, key, cls, fmt) {
      var v = key(s), p = prev ? key(prev) : null;
      var diff = prev ? v - p : null;
      return '<tr class="' + (cls || '') + '"><td>' + label + '</td><td class="r num">' + (fmt || rp)(v) + '</td>' +
        (prev ? '<td class="r num muted">' + (fmt || rp)(p) + '</td><td class="r num ' + (diff > 0 ? 'pos' : diff < 0 ? 'neg' : 'muted') + '">' +
          (diff > 0 ? '+' : '') + (fmt || rp)(diff) + (p ? ' <span class="small">(' + (diff >= 0 ? '+' : '') + CC.angka(diff / Math.abs(p) * 100, 0) + '%)</span>' : '') + '</td>' : '') + '</tr>';
    }
    var pcs = function (v) { return CC.angka(v); };
    return '<div class="scroll-x"><table class="t"><tr><th></th><th class="r">Periode ini</th>' + (prev ? '<th class="r">Sebelumnya</th><th class="r">Perubahan</th>' : '') + '</tr>' +
      row('Hari buka', function (x) { return x.hariBuka; }, '', pcs) +
      row('Hari tutup (tercatat)', function (x) { return x.hariTutup; }, 'sub', pcs) +
      row('Jumlah PCS', function (x) { return x.items; }, '', pcs) +
      row('Omzet', function (x) { return x.omzet; }) +
      row('HPP', function (x) { return -x.hpp; }, 'sub') +
      row('<b>Margin kotor</b>', function (x) { return x.margin; }) +
      row('Pengeluaran operasional', function (x) { return -x.pengeluaran.Operasional; }, 'sub') +
      row('Pengeluaran lain-lain', function (x) { return -x.pengeluaran['Lain-lain']; }, 'sub') +
      row('Beban upah (' + s.hariKerja + ' hari kerja)', function (x) { return -x.bebanUpah; }, 'sub') +
      row('Beban sewa' + (withRentNote ? ' (proporsional)' : ''), function (x) { return -x.bebanSewa; }, 'sub') +
      row('<b>Estimasi laba operasional</b>', function (x) { return x.labaOperasional; }, 'total') +
      row('Penerimaan bersih', function (x) { return x.penerimaan; }) +
      row('Selisih penerimaan − omzet', function (x) { return x.selisih; }, 'sub') +
      '</table></div>';
  }
  function cashRows(s) {
    return '<table class="t"><tr><td>Kas masuk: Cash + QRIS</td><td class="r num">' + rp(s.kas.masukTunaiQris) + '</td></tr>' +
      '<tr><td>Kas masuk: platform online' + (App.boot.settings.mode_online === 'settlement' ? ' (tanggal cair)' : '') + '</td><td class="r num">' + rp(s.kas.masukOnline) + '</td></tr>' +
      '<tr class="sub"><td>Kas keluar: pengeluaran</td><td class="r num">' + rp(-s.kas.keluarPengeluaran) + '</td></tr>' +
      '<tr class="sub"><td>Kas keluar: upah dibayar</td><td class="r num">' + rp(-s.kas.keluarUpah) + '</td></tr>' +
      '<tr class="sub"><td>Kas keluar: sewa dibayar</td><td class="r num">' + rp(-s.kas.keluarSewa) + '</td></tr>' +
      '<tr class="total"><td>Arus kas bersih</td><td class="r num">' + signed(s.kas.bersih) + '</td></tr></table>';
  }
  function platformRows(s, data, from, to) {
    var rows = CC.METODE.map(function (k) { return '<tr><td>' + CC.METODE_LABEL[k] + '</td><td class="r num">' + rp(s.metode[k]) + '</td><td class="r num muted">' +
      (s.penerimaan ? CC.angka(s.metode[k] / s.penerimaan * 100, 1) + '%' : '–') + '</td></tr>'; }).join('');
    var st = (data.settlements || []).filter(function (x) { return x.tanggal_cair >= from && x.tanggal_cair <= to; });
    return '<table class="t"><tr><th>Metode</th><th class="r">Nilai bersih</th><th class="r">Porsi</th></tr>' + rows +
      '<tr class="total"><td>Total</td><td class="r num">' + rp(s.penerimaan) + '</td><td></td></tr></table>' +
      (st.length ? '<h3>Pencairan platform (tanggal dana diterima)</h3><table class="t">' + st.map(function (x) {
        return '<tr><td>' + CC.tgl(x.tanggal_cair) + '</td><td>' + CC.METODE_LABEL[x.platform] + '</td><td class="r num">' + rp(x.nominal_bersih) + '</td></tr>';
      }).join('') + '</table>' : '');
  }
  function productTable(s) {
    var list = s.produkList.slice().sort(function (a, b) { return b.pcs - a.pcs; });
    if (!list.length) return '<div class="empty small">Belum ada penjualan.</div>';
    return '<div class="scroll-x"><table class="t"><tr><th>Produk</th><th class="r">PCS</th><th class="r">Omzet</th><th class="r">HPP</th><th class="r">Margin</th></tr>' +
      list.map(function (p) { return '<tr><td>' + esc(p.nama) + '</td><td class="r num">' + CC.angka(p.pcs) + '</td><td class="r num">' + rp(p.omzet) + '</td><td class="r num">' + rp(p.hpp) + '</td><td class="r num">' + rp(p.margin) + '</td></tr>'; }).join('') +
      '<tr class="total"><td>Total</td><td class="r num">' + CC.angka(s.items) + '</td><td class="r num">' + rp(s.omzet) + '</td><td class="r num">' + rp(s.hpp) + '</td><td class="r num">' + rp(s.margin) + '</td></tr></table></div>';
  }
  function exportButtons() {
    return '<div class="row no-print" style="margin-bottom:16px"><button class="btn ghost" data-xlsx>' + UI.icon('download') + 'Excel</button><button class="btn ghost" data-pdf>' + UI.icon('printer') + 'PDF</button></div>';
  }

  /** Ekspor laporan ke .xlsx (SheetJS). */
  function exportXlsx(title, fileName, s, data) {
    var X = root.XLSX, wb = X.utils.book_new();
    var pl = [['Laporan Laba-Rugi', title], [], ['Pos', 'Nilai (Rp)'], ['Hari buka', s.hariBuka], ['Hari tutup', s.hariTutup], ['Jumlah PCS', s.items],
      ['Omzet', s.omzet], ['HPP', s.hpp], ['Margin kotor', s.margin], ['Pengeluaran operasional', s.pengeluaran.Operasional],
      ['Pengeluaran lain-lain', s.pengeluaran['Lain-lain']], ['Beban upah', s.bebanUpah], ['Hari kerja', s.hariKerja], ['Beban sewa', Math.round(s.bebanSewa)],
      ['Laba operasional', Math.round(s.labaOperasional)], ['Penerimaan bersih', s.penerimaan], ['Selisih penerimaan - omzet', s.selisih]];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(pl), 'Laba Rugi');
    var kas = [['Laporan Arus Kas', title], [], ['Pos', 'Nilai (Rp)'], ['Kas masuk Cash + QRIS', s.kas.masukTunaiQris], ['Kas masuk platform online', s.kas.masukOnline],
      ['Kas keluar pengeluaran', s.kas.keluarPengeluaran], ['Kas keluar upah', s.kas.keluarUpah], ['Kas keluar sewa', s.kas.keluarSewa], ['Arus kas bersih', s.kas.bersih]];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(kas), 'Arus Kas');
    var sales = [['Laporan Penjualan', title], [], ['Produk', 'PCS', 'Omzet', 'HPP', 'Margin']].concat(
      s.produkList.slice().sort(function (a, b) { return b.pcs - a.pcs; }).map(function (p) { return [p.nama, p.pcs, p.omzet, Math.round(p.hpp), Math.round(p.margin)]; }));
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(sales), 'Penjualan Produk');
    var plat = [['Laporan Penerimaan Platform', title], [], ['Metode', 'Nilai bersih']].concat(CC.METODE.map(function (k) { return [CC.METODE_LABEL[k], s.metode[k]]; }));
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(plat), 'Penerimaan');
    var daily = [['Tanggal', 'Hari', 'Status', 'PCS', 'Omzet', 'Margin', 'Penerimaan', 'Selisih']].concat(s.harian.map(function (h) {
      return [CC.tgl(h.tanggal), CC.dayName(h.tanggal), h.status, h.items, h.omzet, Math.round(h.margin), h.penerimaan, h.selisih]; }));
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(daily), 'Harian');
    var exp = [['Tanggal', 'Kategori', 'Nominal', 'Catatan']].concat((data.expenses || []).filter(function (e) { return e.tanggal >= s.from && e.tanggal <= s.to; })
      .map(function (e) { return [CC.tgl(e.tanggal), e.kategori, e.nominal, e.catatan]; }));
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(exp), 'Pengeluaran');
    X.writeFile(wb, fileName);
  }
  function bindExport(el, title, file, s, data) {
    UI.$('[data-xlsx]', el).addEventListener('click', function () {
      UI.needXlsx().then(function () { exportXlsx(title, file + '.xlsx', s, data); }).catch(App.err);
    });
    UI.$('[data-pdf]', el).addEventListener('click', function () { UI.toast('Pilih "Simpan sebagai PDF" di jendela cetak.'); setTimeout(function () { window.print(); }, 300); });
  }

  // ---------- mingguan ----------
  App.views.mingguan = {
    title: 'Rekap Mingguan',
    render: function (el, params) {
      var today = App.today();
      var wk = CC.weekRange(params.tanggal && CC.isValidDate(params.tanggal) ? params.tanggal : today);
      UI.loading(el);
      App.reportData().then(function (data) {
        var prevW = { from: CC.addDays(wk.from, -7), to: CC.addDays(wk.to, -7) };
        var s = CC.summarize(data, wk.from, wk.to), p = CC.summarize(data, prevW.from, prevW.to);
        var title = 'Minggu ' + CC.tgl(wk.from) + ' – ' + CC.tgl(wk.to);
        el.innerHTML = '<div class="print-head"><h2>Chicken Celup – Rekap Mingguan</h2><div>' + title + '</div></div>' +
          '<div class="card row no-print" style="padding:10px 12px"><button class="btn ghost sm" style="flex:none" data-w="' + prevW.from + '">' + UI.icon('chev_l') + '</button>' +
          '<div style="text-align:center"><b>' + CC.tgl(wk.from) + ' – ' + CC.tgl(wk.to) + '</b><div class="small muted">Senin – Minggu</div></div>' +
          '<button class="btn ghost sm" style="flex:none" data-w="' + CC.addDays(wk.from, 7) + '" ' + (CC.addDays(wk.from, 7) > today ? 'disabled' : '') + '>' + UI.icon('chev_r') + '</button></div>' +
          exportButtons() +
          '<div class="grid grid-3" style="margin-bottom:16px">' + kpi('Omzet', rp(s.omzet), 'minggu lalu ' + rp(p.omzet), 'cash') + kpi('Margin kotor', rp(s.margin), 'minggu lalu ' + rp(p.margin), 'trend', 'green') +
          kpi('Estimasi laba', signed(s.labaOperasional), 'minggu lalu ' + rp(p.labaOperasional), 'trend') + '</div>' +
          '<div class="card"><h2>Laba-rugi minggu ini vs minggu lalu</h2>' + plRows(s, p, true) +
          '<p class="small muted">Sewa dialokasikan proporsional per hari kalender (' + rp(App.boot.settings.sewa_bulanan) + ' ÷ jumlah hari bulan) hanya untuk analisis, bukan pengeluaran kas mingguan.</p></div>' +
          '<div class="grid cols-2"><div class="card"><h2>Penerimaan per metode</h2>' + platformRows(s, data, wk.from, wk.to) + '</div>' +
          '<div class="card"><h2>Arus kas minggu ini</h2>' + cashRows(s) + '</div></div>' +
          '<div class="card"><h2>Penjualan per produk</h2>' + productTable(s) + '</div>' +
          '<div class="card"><h2>Omzet harian</h2><div class="chart-box sm"><canvas id="ch-wd"></canvas></div></div>';
        UI.$$('[data-w]', el).forEach(function (b) { b.addEventListener('click', function () { App.go('mingguan', { tanggal: b.getAttribute('data-w') }); }); });
        bindExport(el, title, 'Rekap-Mingguan-' + wk.from, s, data);
        var by = {}; s.harian.forEach(function (h) { by[h.tanggal] = h; });
        var labels = [], cur = [], prev = [];
        for (var i = 0; i < 7; i++) {
          var d = CC.addDays(wk.from, i), pd = CC.addDays(prevW.from, i);
          labels.push(CC.dayName(d).slice(0, 3)); cur.push(by[d] ? by[d].omzet : 0);
          var ph = p.harian.filter(function (h) { return h.tanggal === pd; })[0]; prev.push(ph ? ph.omzet : 0);
        }
        UI.chart(UI.$('#ch-wd'), { type: 'bar', data: { labels: labels, datasets: [
          { label: 'Minggu lalu', data: prev, backgroundColor: '#eadbc9', borderRadius: 6, maxBarThickness: 26 },
          { label: 'Minggu ini', data: cur, backgroundColor: UI.COLORS.brand, borderRadius: 6, maxBarThickness: 26 }] },
          options: { plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12 } } } } });
      }).catch(function (e) { UI.errorBox(el, e, function () { App.views.mingguan.render(el, params); }); });
    }
  };

  // ---------- bulanan ----------
  App.views.bulanan = {
    title: 'Rekap Bulanan',
    render: function (el, params) {
      var today = App.today();
      var ym = params.bulan || CC.monthKey(today);
      UI.loading(el);
      App.reportData().then(function (data) {
        var startM = App.boot.settings.sewa_mulai || '2026-08';
        var months = CC.monthsBetween(data.from, today).filter(function (m) { return m >= startM; });
        var sums = {};
        months.forEach(function (m) { var r = CC.monthRange(m); sums[m] = CC.summarize(data, r.from, r.to < today ? r.to : today); });
        var r = CC.monthRange(ym);
        var s = sums[ym] || CC.summarize(data, r.from, r.to);
        var prevYm = CC.monthKey(CC.addDays(r.from, -1));
        var p = sums[prevYm] || null;
        var full = months.filter(function (m) { return m < CC.monthKey(today) && sums[m].hariTercatat; });
        var best = full.slice().sort(function (a, b) { return sums[b].omzet - sums[a].omzet; })[0];
        var avg = full.length ? {
          omzet: full.reduce(function (a, m) { return a + sums[m].omzet; }, 0) / full.length,
          margin: full.reduce(function (a, m) { return a + sums[m].margin; }, 0) / full.length,
          laba: full.reduce(function (a, m) { return a + sums[m].labaOperasional; }, 0) / full.length,
          items: full.reduce(function (a, m) { return a + sums[m].items; }, 0) / full.length } : null;
        var topPcs = s.produkList.slice().sort(function (a, b) { return b.pcs - a.pcs; })[0];
        var topMargin = s.produkList.slice().sort(function (a, b) { return b.margin - a.margin; })[0];
        var title = CC.bulanLabel(ym);
        function cmp(label, x) {
          return x ? '<tr><td>' + label + '</td><td class="r num">' + rp(x.omzet) + '</td><td class="r num">' + rp(x.margin) + '</td><td class="r num">' + signed(x.laba != null ? x.laba : x.labaOperasional) + '</td><td class="r num">' + CC.angka(x.items) + '</td></tr>' : '';
        }
        el.innerHTML = '<div class="print-head"><h2>Chicken Celup – Rekap Bulanan</h2><div>' + title + '</div></div>' +
          App.monthNav(ym, 'bulanan') + exportButtons() +
          (ym === CC.monthKey(today) ? '<div class="alert info small"><div>Bulan berjalan: data sampai ' + CC.tgl(today) + '. Sewa bulan ini sudah diakui penuh ' + rp(s.bebanSewa) + '.</div></div>' : '') +
          '<div class="grid grid-3" style="margin-bottom:16px">' + kpi('Omzet', rp(s.omzet), CC.angka(s.items) + ' pcs · ' + s.hariBuka + ' hari buka', 'cash') +
          kpi('Laba operasional', signed(s.labaOperasional), 'margin ' + rp(s.margin), 'trend', 'green') + kpi('Arus kas bersih', signed(s.kas.bersih), 'masuk ' + rp(s.kas.masuk), 'wallet') + '</div>' +
          '<div class="card"><h2>Laba-rugi ' + title + (p ? ' vs ' + CC.bulanLabel(prevYm) : '') + '</h2>' + plRows(s, p, false) + '</div>' +
          '<div class="card"><h2>Perbandingan</h2><div class="scroll-x"><table class="t"><tr><th></th><th class="r">Omzet</th><th class="r">Margin</th><th class="r">Laba</th><th class="r">PCS</th></tr>' +
          cmp('Bulan ini (' + CC.bulanLabel(ym) + ')', s) + cmp('Bulan sebelumnya', p) + (best ? cmp('Bulan terbaik (' + CC.bulanLabel(best) + ')', sums[best]) : '') + cmp('Rata-rata bulanan (' + full.length + ' bln)', avg) +
          '</table></div><p class="small muted">Agustus 2026 dimulai tanggal 8; November 2026 hanya tercatat sampai 21 November.</p></div>' +
          '<div class="card"><h2>Perkembangan bulanan</h2><div class="chart-box"><canvas id="ch-mm"></canvas></div></div>' +
          '<div class="grid cols-2"><div class="card"><h2>Arus kas</h2>' + cashRows(s) + '</div><div class="card"><h2>Penerimaan platform</h2>' + platformRows(s, data, r.from, r.to) + '</div></div>' +
          '<div class="grid grid-2" style="margin-bottom:16px">' + kpi('Produk terlaris', topPcs ? esc(topPcs.nama) : '–', topPcs ? CC.angka(topPcs.pcs) + ' pcs' : '', 'box') +
          kpi('Paling menguntungkan', topMargin ? esc(topMargin.nama) : '–', topMargin ? 'margin ' + rp(topMargin.margin) : '', 'trend', 'green') + '</div>' +
          '<div class="card"><h2>Laporan penjualan per produk</h2>' + productTable(s) + '</div>';
        App.bindMonthNav(el, 'bulanan');
        bindExport(el, title, 'Rekap-Bulanan-' + ym, s, data);
        var lbl = months.map(function (m) { return CC.BULAN[+m.slice(5) - 1].slice(0, 3) + ' ' + m.slice(2, 4); });
        UI.chart(UI.$('#ch-mm'), { type: 'bar', data: { labels: lbl, datasets: [
          { label: 'Omzet', data: months.map(function (m) { return sums[m].omzet; }), backgroundColor: months.map(function (m) { return m === ym ? UI.COLORS.brand : '#f3c896'; }), borderRadius: 6, maxBarThickness: 40 },
          { type: 'line', label: 'Laba operasional', data: months.map(function (m) { return sums[m].labaOperasional; }), borderColor: UI.COLORS.green, backgroundColor: UI.COLORS.green, tension: .3 }] },
          options: { plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12 } } } } });
      }).catch(function (e) { UI.errorBox(el, e, function () { App.views.bulanan.render(el, params); }); });
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
