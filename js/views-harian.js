/* Halaman: Dashboard, Input Harian, Riwayat, Pengeluaran. */
(function (root) {
  'use strict';
  var CC = root.CC, UI = root.UI, Api = root.CCApi, App = root.App;
  var esc = UI.esc, rp = UI.rp;

  function kpi(label, value, sub, icon, cls) {
    return '<div class="kpi ' + (cls || '') + '"><div class="label"><span class="ic">' + UI.icon(icon) + '</span>' + esc(label) +
      '</div><div class="value num">' + value + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>';
  }
  function signed(v) { return '<span class="' + (v < 0 ? 'neg' : 'pos') + '">' + rp(v) + '</span>'; }
  App.ui = { kpi: kpi, signed: signed };

  // ======================= DASHBOARD =======================
  var PERIODS = [
    { id: 'today', label: 'Hari ini' }, { id: '7d', label: '7 hari' }, { id: 'week', label: 'Minggu ini' },
    { id: 'month', label: 'Bulan ini' }, { id: 'lastmonth', label: 'Bulan lalu' }, { id: '90d', label: '3 bulan' }, { id: 'custom', label: 'Pilih tanggal' }
  ];
  function periodRange(id, today, custom) {
    var mr = CC.monthRange(CC.monthKey(today));
    switch (id) {
      case 'today': return { from: today, to: today };
      case '7d': return { from: CC.addDays(today, -6), to: today };
      case 'week': return { from: CC.weekRange(today).from, to: today };
      case 'lastmonth': return CC.monthRange(CC.monthKey(CC.addDays(mr.from, -1)));
      case '90d': return { from: CC.addDays(today, -89), to: today };
      case 'custom': return custom || { from: mr.from, to: today };
      default: return { from: mr.from, to: today };
    }
  }
  var dashState = { period: 'month', custom: null };

  /** Upah per hari kerja = jumlah tarif pekerja aktif (cadangan: pengaturan upah harian). */
  App.upahHarian = function () {
    var w = ((App.boot && App.boot.workers) || []).filter(function (x) { return x.aktif; });
    var t = w.reduce(function (a, x) { return a + (Number(x.tarif_harian) || 0); }, 0);
    return t || Number(App.boot && App.boot.settings.upah_harian) || 0;
  };
  App.estimasiOpt = function (data) {
    return { settings: (data && data.settings) || App.boot.settings, rents: data && data.rents, upah: App.upahHarian() };
  };

  function dashboardData() {
    return Promise.all([App.reportData(), Api.call('rents', {}), Api.call('payrollMonth', { bulan: CC.monthKey(App.today()) }),
      Api.call('payrollMonth', { bulan: CC.monthKey(CC.addDays(CC.monthKey(App.today()) + '-01', -1)) })]);
  }
  /** Dipanggil saat aplikasi dibuka: data dashboard diminta bersamaan dengan data awal. */
  App.prefetchDashboard = function () { dashboardData().catch(function () { /* ditangani saat halaman dibuka */ }); };

  App.views.dashboard = {
    title: 'Dashboard',
    render: function (el) {
      UI.loading(el);
      dashboardData()
        .then(function (r) { drawDashboard(el, r[0], r[1], r[2].periods.concat(r[3].periods)); })
        .catch(function (e) { UI.errorBox(el, e, function () { App.views.dashboard.render(el); }); });
    }
  };

  function drawDashboard(el, data, rents, payroll) {
    var today = App.today();
    var range = periodRange(dashState.period, today, dashState.custom);
    var s = CC.summarize(data, range.from, range.to);
    var td = CC.summarize(data, today, today);
    var todayDay = data.days.filter(function (d) { return d.tanggal === today; })[0];

    // pengingat
    var alerts = '';
    rents.forEach(function (r) {
      if (r.pengingat === 'TERLAMBAT') alerts += '<div class="alert danger">' + UI.icon('bell') + '<div><b>Sewa ' + CC.bulanLabel(r.bulan) + ' terlambat.</b> Jatuh tempo ' + CC.tgl(r.jatuh_tempo) + ', ' + rp(r.nominal) + '. <a href="#/penggajian">Catat pembayaran</a></div></div>';
      else if (r.pengingat === 'HARI_INI') alerts += '<div class="alert warn">' + UI.icon('bell') + '<div><b>Sewa ' + CC.bulanLabel(r.bulan) + ' jatuh tempo hari ini</b> (' + rp(r.nominal) + '). <a href="#/penggajian">Catat pembayaran</a></div></div>';
      else if (r.pengingat === 'MENDEKATI') alerts += '<div class="alert info">' + UI.icon('bell') + '<div>Sewa ' + CC.bulanLabel(r.bulan) + ' jatuh tempo ' + CC.tgl(r.jatuh_tempo) + ' (' + rp(r.nominal) + ').</div></div>';
    });
    payroll.forEach(function (p) {
      if (p.status !== 'DIBAYAR' && p.total_upah > 0 && p.jatuh_tempo <= today) {
        alerts += '<div class="alert warn">' + UI.icon('bell') + '<div><b>Upah ' + esc(p.nama) + ' periode ' + CC.tgl(p.from) + '–' + CC.tgl(p.to) +
          ' belum dibayar:</b> ' + rp(p.total_upah) + ' (' + p.hari_kerja + ' hari). <a href="#/penggajian?bulan=' + p.bulan + '">Buka penggajian</a></div></div>';
      }
    });
    if (!todayDay && today >= '2000-01-01') {
      alerts += '<div class="alert info">' + UI.icon('plus') + '<div>Penjualan hari ini (' + CC.dayName(today) + ', ' + CC.tgl(today) + ') belum dicatat. <a href="#/input">Input sekarang</a></div></div>';
    }

    var chips = PERIODS.map(function (p) {
      return '<button class="chip ' + (dashState.period === p.id ? 'active' : '') + '" data-p="' + p.id + '">' + p.label + '</button>';
    }).join('');
    var periodLabel = range.from === range.to ? CC.dayName(range.from) + ', ' + CC.tgl(range.from) : CC.tgl(range.from) + ' – ' + CC.tgl(range.to);

    var top = function (key, n) {
      return s.produkList.slice().sort(function (a, b) { return b[key] - a[key]; }).slice(0, n || 5);
    };
    function prodList(list, key, fmt) {
      if (!list.length) return '<div class="empty small">Belum ada penjualan.</div>';
      var max = list[0][key] || 1;
      return list.map(function (p, i) {
        return '<div class="list-item" style="cursor:default"><span class="rank">' + (i + 1) + '</span><div class="grow"><div class="row" style="gap:8px"><b style="flex:1">' +
          esc(p.nama) + '</b><span class="num">' + fmt(p[key]) + '</span></div><div class="bar"><i style="width:' + Math.max(3, p[key] / max * 100) + '%"></i></div></div></div>';
      }).join('');
    }
    var declining = CC.decliningProducts(data, today, 28, 0.2);
    var hb = s.hariTerbaik;

    el.innerHTML = alerts +
      '<div class="chips no-print">' + chips + '</div>' +
      '<div class="muted small" style="margin:-4px 0 12px">Periode: <b>' + periodLabel + '</b> · ' + s.hariBuka + ' hari buka</div>' +
      '<div class="grid grid-3 grid-6" style="margin-bottom:16px">' +
      kpi(range.from === today && range.to === today ? 'Omzet hari ini' : 'Omzet', rp(s.omzet), dashState.period === 'today' ? '' : 'Hari ini ' + rp(td.omzet), 'cash') +
      kpi('Item terjual', CC.angka(s.items) + ' pcs', dashState.period === 'today' ? '' : 'Hari ini ' + CC.angka(td.items) + ' pcs', 'box') +
      kpi('Penerimaan bersih', rp(s.penerimaan), 'Selisih ' + rp(s.selisih), 'receipt') +
      kpi('Total pengeluaran', rp(s.totalBeban), 'Biaya ' + rp(s.pengeluaran.total) + ' · upah ' + rp(s.bebanUpah) + ' · sewa ' + rp(s.bebanSewa), 'wallet') +
      kpi('Margin kotor', rp(s.margin), s.omzet ? CC.angka(s.margin / s.omzet * 100, 1) + '% dari omzet' : '', 'trend', 'green') +
      kpi('Estimasi laba operasional', signed(s.labaOperasional), 'Margin − seluruh beban', 'trend', s.labaOperasional >= 0 ? 'green' : '') +
      '</div>' +
      estCard(data, range, today) +
      '<div class="grid cols-2">' +
      '<div class="card"><h2>Tren omzet harian<span class="spacer"></span><span class="small muted">' + (range.from === range.to ? '14 hari terakhir' : 'periode') + '</span></h2><div class="chart-box"><canvas id="ch-daily"></canvas></div></div>' +
      '<div class="card"><h2>Komposisi penerimaan</h2><div class="chart-box"><canvas id="ch-pay"></canvas></div></div>' +
      '<div class="card"><h2>Tren omzet mingguan<span class="spacer"></span><span class="small muted">12 minggu</span></h2><div class="chart-box"><canvas id="ch-week"></canvas></div></div>' +
      '<div class="card"><h2>Tren omzet bulanan</h2><div class="chart-box"><canvas id="ch-month"></canvas></div></div>' +
      '<div class="card"><h2>Pengeluaran per bulan</h2><div class="chart-box"><canvas id="ch-exp"></canvas></div></div>' +
      '<div class="card"><h2>Margin & laba per bulan</h2><div class="chart-box"><canvas id="ch-margin"></canvas></div></div>' +
      '</div>' +
      '<div class="grid cols-2">' +
      '<div class="card"><h2>Produk terlaris (pcs)</h2>' + prodList(top('pcs'), 'pcs', function (v) { return CC.angka(v) + ' pcs'; }) + '</div>' +
      '<div class="card"><h2>Omzet tertinggi</h2>' + prodList(top('omzet'), 'omzet', rp) + '</div>' +
      '<div class="card"><h2>Margin tertinggi</h2>' + prodList(top('margin'), 'margin', rp) + '</div>' +
      '<div class="card"><h2>Penjualan menurun<span class="spacer"></span><span class="small muted">4 minggu vs 4 minggu sebelumnya</span></h2>' +
      (declining.length ? declining.slice(0, 6).map(function (d) {
        return '<div class="list-item" style="cursor:default"><div class="grow"><b>' + esc(d.nama) + '</b><div class="small muted">' + d.sebelum + ' → ' + d.sekarang + ' pcs</div></div><span class="neg num"><b>' +
          CC.angka(d.perubahan * 100, 0) + '%</b></span></div>';
      }).join('') : '<div class="empty small">Tidak ada produk yang turun lebih dari 20%.</div>') + '</div>' +
      '</div>' +
      '<div class="card"><h2>Operasional</h2><div class="grid grid-3">' +
      kpi('Hari buka', s.hariBuka, '', 'home') + kpi('Hari tutup', s.hariTutup, 'tercatat', 'home') +
      kpi('Hari paling produktif', hb ? hb.hari : '–', hb ? 'rata-rata ' + rp(hb.rata) : '', 'trend') +
      kpi('Rata-rata omzet / hari buka', rp(s.rataOmzet), '', 'cash') +
      kpi('Rata-rata PCS / hari buka', CC.angka(s.rataItem, 1), '', 'box') +
      kpi('Hari kerja pekerja', s.hariKerja, rp(s.bebanUpah), 'users') +
      '</div></div>';

    UI.$$('[data-p]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-p');
        if (id === 'custom') return pickRange(function (r) { dashState.period = 'custom'; dashState.custom = r; drawDashboard(el, data, rents, payroll); });
        dashState.period = id; drawDashboard(el, data, rents, payroll);
      });
    });
    drawDashCharts(data, range, s, today);
  }

  function estRange(range) { return range.from === range.to ? { from: CC.addDays(range.to, -13), to: range.to } : range; }
  function estCard(data, range, today) {
    var opt = App.estimasiOpt(data);
    var r = estRange(range);
    var per = CC.estimasiLabaPeriode(data, r.from, r.to, opt);
    var tdDay = data.days.filter(function (d) { return d.tanggal === today && d.status === 'BUKA'; })[0];
    var td = tdDay ? CC.estimasiLaba(tdDay, opt) : null;
    var refDay = r.to < today ? r.to : today;
    var contoh = CC.estimasiLaba({ tanggal: refDay, items: [] }, opt);
    var cls = function (v) { return v >= 0 ? 'green' : ''; };
    return '<div class="card"><h2>' + UI.icon('trend') + 'Perkiraan laba harian<span class="spacer"></span><span class="small muted">setelah upah & sewa</span></h2>' +
      '<div class="grid grid-3" style="margin-bottom:12px">' +
      kpi('Hari ini', td ? signed(td.laba) : '–', td ? 'Margin ' + rp(td.margin) : 'Belum ada penjualan tercatat', 'cash', td ? cls(td.laba) : '') +
      kpi('Rata-rata / hari buka', per.total.hari ? signed(Math.round(per.total.rata)) : '–', per.total.hari + ' hari buka' + (range.from === range.to ? ' (14 hari terakhir)' : ''), 'trend', cls(per.total.rata)) +
      kpi('Total periode', per.total.hari ? signed(per.total.laba) : '–', 'Margin ' + rp(per.total.margin), 'wallet', cls(per.total.laba)) +
      '</div><div class="chart-box"><canvas id="ch-est"></canvas></div>' +
      '<div class="small muted" style="margin-top:8px">Perkiraan = margin kotor hari itu − upah ' + rp(contoh.upah) + ' − jatah sewa ' + rp(contoh.sewa) +
      ' per hari (sewa ' + CC.bulanLabel(CC.monthKey(refDay)) + ' ÷ ' + contoh.hariKerjaBulan + ' hari kerja, libur ' + esc(String(opt.settings.hari_libur || 'Jumat,Minggu').replace(/,/g, ' & ')) +
      '). Biaya operasional & lain-lain belum dipotong.</div></div>';
  }

  function pickRange(cb) {
    var t = App.today();
    UI.modal('<h3>Pilih periode</h3><div class="row"><div class="field"><label>Dari</label><input type="date" class="input" name="from" value="' + CC.addDays(t, -29) + '" max="' + t + '"></div>' +
      '<div class="field"><label>Sampai</label><input type="date" class="input" name="to" value="' + t + '" max="' + t + '"></div></div>' +
      '<div class="actions"><button class="btn ghost" data-close>Batal</button><button class="btn primary" data-ok>Terapkan</button></div>', function (m, close) {
      UI.$('[data-ok]', m).addEventListener('click', function () {
        var f = UI.$('[name=from]', m).value, to = UI.$('[name=to]', m).value;
        if (!CC.isValidDate(f) || !CC.isValidDate(to) || f > to) return UI.toast('Rentang tanggal tidak valid.', 'err');
        close(); cb({ from: f, to: to });
      });
    });
  }

  function drawDashCharts(data, range, s, today) {
    var C = UI.COLORS;
    var dFrom = range.from === range.to ? CC.addDays(range.to, -13) : range.from;
    var daily = CC.summarize(data, dFrom, range.to).harian;
    var byDate = {}; daily.forEach(function (h) { byDate[h.tanggal] = h; });
    var labels = [], vals = [];
    CC.eachDay(dFrom, range.to, function (d) { labels.push(d.slice(8) + '/' + d.slice(5, 7)); vals.push(byDate[d] ? byDate[d].omzet : 0); });
    UI.chart(UI.$('#ch-daily'), { type: 'bar', data: { labels: labels, datasets: [{ label: 'Omzet', data: vals, backgroundColor: C.brand, borderRadius: 6, maxBarThickness: 28 }] } });

    var er = estRange(range);
    var est = CC.estimasiLabaPeriode(data, er.from, er.to, App.estimasiOpt(data)).list;
    if (!est.length) UI.$('#ch-est').parentNode.innerHTML = '<div class="empty small">Belum ada hari buka di periode ini.</div>';
    else UI.chart(UI.$('#ch-est'), { type: 'bar', data: { labels: est.map(function (e) { return e.tanggal.slice(8) + '/' + e.tanggal.slice(5, 7); }),
      datasets: [{ label: 'Perkiraan laba', data: est.map(function (e) { return e.laba; }),
        backgroundColor: est.map(function (e) { return e.laba >= 0 ? C.green : C.red; }), borderRadius: 6, maxBarThickness: 28 }] } });

    var keys = CC.METODE.filter(function (k) { return s.metode[k] > 0; });
    if (!keys.length) UI.$('#ch-pay').parentNode.innerHTML = '<div class="empty small">Belum ada penerimaan di periode ini.</div>';
    else
    UI.chart(UI.$('#ch-pay'), { type: 'doughnut', data: { labels: keys.map(function (k) { return CC.METODE_LABEL[k]; }),
      datasets: [{ data: keys.map(function (k) { return s.metode[k]; }), backgroundColor: keys.map(function (k) { return C.metode[k]; }), borderWidth: 2, borderColor: '#fff' }] },
      options: { cutout: '62%', plugins: { legend: { display: true, position: 'right', labels: { boxWidth: 12, generateLabels: function (ch) {
        var tot = s.penerimaan || 1;
        return keys.map(function (k, i) { return { text: CC.METODE_LABEL[k] + ' ' + CC.angka(s.metode[k] / tot * 100, 0) + '%', fillStyle: ch.data.datasets[0].backgroundColor[i], strokeStyle: '#fff', index: i }; });
      } } } } } });

    var wFrom = CC.weekRange(CC.addDays(today, -77)).from;
    var weeks = CC.groupBy(CC.summarize(data, wFrom, today).harian, function (d) { return CC.weekRange(d).from; });
    UI.chart(UI.$('#ch-week'), { type: 'line', data: { labels: weeks.map(function (w) { return w.key.slice(8) + '/' + w.key.slice(5, 7); }),
      datasets: [{ label: 'Omzet', data: weeks.map(function (w) { return w.omzet; }), borderColor: C.brand, backgroundColor: C.brandSoft, fill: true, tension: .3, pointRadius: 3 }] } });

    var startM = App.boot.settings.sewa_mulai || CC.monthKey(data.from);
    var months = CC.monthsBetween(data.from, today).filter(function (m) { return m >= startM; }).slice(-12);
    var ms = months.map(function (ym) { var r = CC.monthRange(ym); return CC.summarize(data, r.from, r.to < today ? r.to : today); });
    var mLabels = months.map(function (ym) { return CC.BULAN[+ym.slice(5) - 1].slice(0, 3) + ' ' + ym.slice(2, 4); });
    UI.chart(UI.$('#ch-month'), { type: 'bar', data: { labels: mLabels, datasets: [{ label: 'Omzet', data: ms.map(function (m) { return m.omzet; }), backgroundColor: C.brand, borderRadius: 6, maxBarThickness: 36 }] } });
    UI.chart(UI.$('#ch-exp'), { type: 'bar', data: { labels: mLabels, datasets: [
      { label: 'Operasional & lain', data: ms.map(function (m) { return m.pengeluaran.total; }), backgroundColor: '#e7c7a3', borderRadius: 4 },
      { label: 'Upah', data: ms.map(function (m) { return m.bebanUpah; }), backgroundColor: C.brand, borderRadius: 4 },
      { label: 'Sewa', data: ms.map(function (m) { return m.bebanSewa; }), backgroundColor: '#8a5a2b', borderRadius: 4 }] },
      options: { scales: { x: { stacked: true }, y: { stacked: true } }, plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12 } } } } });
    UI.chart(UI.$('#ch-margin'), { type: 'bar', data: { labels: mLabels, datasets: [
      { type: 'line', label: 'Margin kotor', data: ms.map(function (m) { return m.margin; }), borderColor: C.green, backgroundColor: C.green, tension: .3, pointRadius: 3 },
      { label: 'Laba operasional', data: ms.map(function (m) { return m.labaOperasional; }), backgroundColor: ms.map(function (m) { return m.labaOperasional < 0 ? C.red : 'rgba(46,158,91,.35)'; }), borderRadius: 4 }] },
      options: { plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12 } } } } });
  }

  // ======================= INPUT HARIAN =======================
  var DRAFT_KEY = 'cc_draft_';
  App.views.input = {
    title: 'Input Harian',
    render: function (el, params) {
      var tanggal = params.tanggal && CC.isValidDate(params.tanggal) ? params.tanggal : App.today();
      loadDay(el, tanggal);
    }
  };

  function loadDay(el, tanggal) {
    UI.loading(el);
    Api.call('getDay', { tanggal: tanggal }).then(function (day) { drawInput(el, tanggal, day); })
      .catch(function (e) { UI.errorBox(el, e, function () { loadDay(el, tanggal); }); });
  }

  function drawInput(el, tanggal, existing) {
    var products = App.boot.products;
    var libur = String(App.boot.settings.hari_libur || '').split(',').map(function (s) { return s.trim(); });
    var isLibur = libur.indexOf(CC.dayName(tanggal)) >= 0;
    var draft = null;
    try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY + tanggal) || 'null'); } catch (e) { draft = null; }

    // state awal: data tersimpan > draf lokal > kosong
    var st = { status: existing ? existing.status : (isLibur ? 'TUTUP' : 'BUKA'), pcs: {}, pay: {}, catatan: '', alasan: '' };
    var priceOf = {}; // harga yang dipakai untuk baris ini (transaksi lama memakai harga tersimpan)
    products.forEach(function (p) { priceOf[p.id] = { harga_jual: p.harga_jual, hpp: p.hpp, nama: p.nama }; });
    if (existing) {
      existing.items.forEach(function (it) { st.pcs[it.produk_id] = it.pcs; priceOf[it.produk_id] = { harga_jual: it.harga_jual, hpp: it.hpp, nama: it.nama }; });
      st.pay = Object.assign({}, existing.payments); st.catatan = existing.catatan; st.alasan = existing.alasan_selisih;
    }
    var usingDraft = false;
    if (draft && (!existing || draft.base === existing.updated_at)) { st = Object.assign(st, draft.st); usingDraft = true; }

    // produk aktif + produk nonaktif yang ada di transaksi ini
    var list = products.filter(function (p) { return p.aktif || st.pcs[p.id]; });
    var cats = [];
    list.forEach(function (p) { if (cats.indexOf(p.kategori) < 0) cats.push(p.kategori); });

    var banner = existing
      ? '<div class="alert info"><div><b>Mode edit.</b> Tanggal ini sudah punya data (terakhir disimpan ' + esc(fmtTime(existing.updated_at)) + '). Perubahan akan memperbarui data yang ada.' +
        (existing.items.some(function (it) { var p = products.filter(function (x) { return x.id === it.produk_id; })[0]; return p && p.harga_jual !== it.harga_jual; })
          ? ' Harga di transaksi ini tetap memakai harga saat disimpan.' : '') + '</div></div>'
      : '<div class="alert ok"><div><b>Data baru</b> untuk ' + CC.dayName(tanggal) + ', ' + CC.tgl(tanggal) + '.</div></div>';
    if (usingDraft) banner += '<div class="alert warn"><div>Draf yang belum tersimpan dipulihkan dari perangkat ini. <a href="#" data-cleardraft>Buang draf</a></div></div>';

    el.innerHTML =
      '<div class="card"><div class="row" style="align-items:flex-end">' +
      '<button class="btn ghost sm" style="flex:none" data-prev aria-label="Hari sebelumnya">' + UI.icon('chev_l') + '</button>' +
      '<div class="field" style="margin:0"><label for="tgl">Tanggal</label><input id="tgl" type="date" class="input" value="' + tanggal + '" max="' + App.today() + '"></div>' +
      '<button class="btn ghost sm" style="flex:none" data-next aria-label="Hari berikutnya" ' + (tanggal >= App.today() ? 'disabled' : '') + '>' + UI.icon('chev_r') + '</button></div>' +
      '<div style="margin:10px 0 12px;font-weight:800;font-size:17px">' + CC.dayName(tanggal) + ', ' + CC.tgl(tanggal) + (isLibur ? ' <span class="pill belum">libur reguler</span>' : '') + '</div>' +
      '<div class="seg" role="group" aria-label="Status toko"><button data-st="BUKA">BUKA</button><button data-st="TUTUP">TUTUP</button></div></div>' +
      banner +
      '<div class="card" id="prodcard"><h2>Penjualan (PCS)<span class="spacer"></span><a class="small" href="#/pengaturan?tab=produk">Atur menu</a></h2>' +
      cats.map(function (c) {
        return '<div class="cat-title">' + esc(c) + '</div>' + list.filter(function (p) { return p.kategori === c; }).map(function (p) {
          var pr = priceOf[p.id];
          return '<div class="prod" data-pid="' + p.id + '"><div class="info"><div class="name">' + esc(pr.nama) + (p.aktif ? '' : ' <span class="pill tutup">nonaktif</span>') + '</div>' +
            '<div class="price">' + rp(pr.harga_jual) + '</div><div class="subtotal" data-sub></div></div>' +
            '<div class="stepper"><button type="button" data-minus aria-label="Kurangi">−</button><input type="number" inputmode="numeric" min="0" step="1" value="' +
            (st.pcs[p.id] || '') + '" placeholder="0" aria-label="PCS ' + esc(p.nama) + '"><button type="button" class="plus" data-plus aria-label="Tambah">+</button></div></div>';
        }).join('');
      }).join('') + '</div>' +
      '<div class="card"><h2>Penerimaan bersih</h2><p class="small muted" style="margin-top:-6px">Online: nilai bersih setelah potongan platform. Cash & QRIS: nominal aktual.</p>' +
      CC.METODE.map(function (k) {
        return '<div class="field"><label>' + CC.METODE_LABEL[k] + '</label>' + UI.moneyInput('pay_' + k, st.pay[k]) + '</div>';
      }).join('') + '</div>' +
      '<div class="card"><h2>Validasi harian</h2><table class="t" id="val"></table>' +
      '<div class="field" style="margin-top:12px"><label for="alasan">Penjelasan selisih</label><textarea id="alasan" class="input" placeholder="mis. potongan GrabFood, promo, dana belum cair">' + esc(st.alasan) + '</textarea></div>' +
      '<div class="field"><label for="catatan">Catatan harian</label><textarea id="catatan" class="input" placeholder="opsional">' + esc(st.catatan) + '</textarea></div></div>' +
      '<div class="sumbar"><div class="s"><small>Omzet</small><b class="num" data-s="omzet"></b></div><div class="s"><small>Diterima</small><b class="num" data-s="terima"></b></div><div class="s"><small>Perk. laba</small><b class="num" data-s="laba"></b></div>' +
      '<button class="btn primary" style="flex:none" data-save>Simpan</button></div>';

    UI.bindMoney(el);
    var tglInput = UI.$('#tgl', el);
    tglInput.addEventListener('change', function () { if (CC.isValidDate(tglInput.value)) App.go('input', { tanggal: tglInput.value }); });
    UI.$('[data-prev]', el).addEventListener('click', function () { App.go('input', { tanggal: CC.addDays(tanggal, -1) }); });
    UI.$('[data-next]', el).addEventListener('click', function () { App.go('input', { tanggal: CC.addDays(tanggal, 1) }); });
    var cd = UI.$('[data-cleardraft]', el);
    if (cd) cd.addEventListener('click', function (e) { e.preventDefault(); localStorage.removeItem(DRAFT_KEY + tanggal); drawInput(el, tanggal, existing); });

    function readState() {
      UI.$$('.prod', el).forEach(function (row) {
        var v = parseInt(UI.$('input', row).value, 10);
        st.pcs[row.getAttribute('data-pid')] = v > 0 ? v : 0;
      });
      CC.METODE.forEach(function (k) { st.pay[k] = UI.moneyVal(UI.$('[name=pay_' + k + ']', el)); });
      st.alasan = UI.$('#alasan', el).value; st.catatan = UI.$('#catatan', el).value;
    }
    function dayObj() {
      var items = [];
      Object.keys(st.pcs).forEach(function (pid) {
        if (st.pcs[pid] > 0 && priceOf[pid]) items.push({ produk_id: pid, pcs: st.pcs[pid], harga_jual: priceOf[pid].harga_jual, hpp: priceOf[pid].hpp, nama: priceOf[pid].nama });
      });
      return { tanggal: tanggal, status: st.status, items: items, payments: st.pay, catatan: st.catatan, alasan_selisih: st.alasan };
    }
    function update(saveDraft) {
      readState();
      UI.$$('[data-st]', el).forEach(function (b) {
        var on = b.getAttribute('data-st') === st.status;
        b.className = on ? (st.status === 'BUKA' ? 'on-buka' : 'on-tutup') : '';
        b.setAttribute('aria-pressed', on);
      });
      UI.$('#prodcard', el).style.opacity = st.status === 'TUTUP' ? .45 : 1;
      UI.$$('.prod', el).forEach(function (row) {
        var pid = row.getAttribute('data-pid'), n = st.pcs[pid] || 0;
        row.classList.toggle('has', n > 0);
        UI.$('[data-sub]', row).textContent = n > 0 ? n + ' × ' + rp(priceOf[pid].harga_jual) + ' = ' + rp(n * priceOf[pid].harga_jual) : '';
        UI.$$('input,button', row).forEach(function (x) { x.disabled = st.status === 'TUTUP'; });
      });
      var t = CC.dayTotals(dayObj());
      var est = st.status === 'BUKA' ? CC.estimasiLaba(dayObj(), App.estimasiOpt(null)) : null;
      UI.$('#val', el).innerHTML =
        '<tr><td>Total item</td><td class="r num">' + CC.angka(t.items) + ' pcs</td></tr>' +
        '<tr><td>Total omzet</td><td class="r num"><b>' + rp(t.omzet) + '</b></td></tr>' +
        '<tr class="sub"><td>Total HPP</td><td class="r num">' + rp(t.hpp) + '</td></tr>' +
        '<tr><td>Margin kotor</td><td class="r num pos"><b>' + rp(t.margin) + '</b></td></tr>' +
        (est ? '<tr class="sub"><td>&nbsp;&nbsp;− Upah pekerja</td><td class="r num">' + rp(-est.upah) + '</td></tr>' +
          '<tr class="sub"><td>&nbsp;&nbsp;− Jatah sewa (' + rp(est.sewa) + ' × 1 hari)</td><td class="r num">' + rp(-est.sewa) + '</td></tr>' +
          '<tr><td>Perkiraan laba hari ini</td><td class="r num"><b>' + signed(est.laba) + '</b></td></tr>' : '') +
        '<tr><td>Total penerimaan bersih</td><td class="r num"><b>' + rp(t.penerimaan) + '</b></td></tr>' +
        CC.METODE.filter(function (k) { return t.metode[k]; }).map(function (k) { return '<tr class="sub"><td>&nbsp;&nbsp;' + CC.METODE_LABEL[k] + '</td><td class="r num">' + rp(t.metode[k]) + '</td></tr>'; }).join('') +
        '<tr><td>Selisih (penerimaan − omzet)</td><td class="r num">' + signed(t.selisih) + '</td></tr>';
      UI.$('[data-s=omzet]', el).textContent = rp(t.omzet);
      UI.$('[data-s=terima]', el).textContent = rp(t.penerimaan);
      var sl = UI.$('[data-s=laba]', el);
      sl.textContent = est ? rp(est.laba) : '–'; sl.className = 'num ' + (est && est.laba < 0 ? 'neg' : '');
      if (saveDraft) {
        try { localStorage.setItem(DRAFT_KEY + tanggal, JSON.stringify({ base: existing ? existing.updated_at : null, st: st })); } catch (e) { /* abaikan */ }
      }
      return t;
    }

    UI.$$('[data-st]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        var want = b.getAttribute('data-st');
        if (want === 'TUTUP' && Object.keys(st.pcs).some(function (k) { return st.pcs[k] > 0; })) {
          return UI.toast('Kosongkan penjualan dulu sebelum mengubah status ke TUTUP.', 'err');
        }
        st.status = want; update(true);
      });
    });
    UI.$$('.prod', el).forEach(function (row) {
      var inp = UI.$('input', row);
      UI.$('[data-plus]', row).addEventListener('click', function () { inp.value = (parseInt(inp.value, 10) || 0) + 1; update(true); });
      UI.$('[data-minus]', row).addEventListener('click', function () { var v = (parseInt(inp.value, 10) || 0) - 1; inp.value = v > 0 ? v : ''; update(true); });
      inp.addEventListener('input', function () { update(true); });
      inp.addEventListener('focus', function () { inp.select(); });
    });
    UI.$$('[data-money], textarea', el).forEach(function (x) { x.addEventListener('input', function () { update(true); }); });
    update(false);

    UI.$('[data-save]', el).addEventListener('click', function () {
      var t = update(false), day = dayObj();
      if (st.status === 'BUKA' && !t.items && !t.penerimaan) return UI.toast('Belum ada penjualan atau penerimaan yang diisi.', 'err');
      var warn = '';
      if (t.omzet && Math.abs(t.selisih) > 0 && !st.alasan.trim()) warn = '<div class="alert warn small"><div>Ada selisih ' + rp(t.selisih) + '. Sebaiknya isi penjelasan selisih (boleh dikosongkan).</div></div>';
      UI.confirm((existing ? 'Simpan perubahan ' : 'Simpan data ') + CC.tgl(tanggal) + '?',
        warn + '<table class="t"><tr><td>Status toko</td><td class="r"><span class="pill ' + st.status.toLowerCase() + '">' + st.status + '</span></td></tr>' +
        '<tr><td>Item</td><td class="r num">' + t.items + ' pcs</td></tr><tr><td>Omzet</td><td class="r num">' + rp(t.omzet) + '</td></tr>' +
        '<tr><td>Margin kotor</td><td class="r num">' + rp(t.margin) + '</td></tr><tr><td>Penerimaan bersih</td><td class="r num">' + rp(t.penerimaan) + '</td></tr>' +
        '<tr><td>Selisih</td><td class="r num">' + signed(t.selisih) + '</td></tr></table>', 'Simpan').then(function (ok) {
        if (!ok) return;
        var btn = UI.$('[data-save]', el); btn.disabled = true; btn.textContent = 'Menyimpan…';
        Api.call('saveDay', { mode: existing ? 'edit' : 'baru', expected_updated_at: existing ? existing.updated_at : null, day: day })
          .then(function (saved) {
            localStorage.removeItem(DRAFT_KEY + tanggal);
            App.invalidate();
            UI.toast('Data ' + CC.tgl(tanggal) + ' berhasil disimpan.', 'ok');
            drawInput(el, tanggal, saved);
          })
          .catch(function (e) {
            btn.disabled = false; btn.textContent = 'Simpan';
            UI.toast('Gagal menyimpan: ' + e.message + (e.code === 'NETWORK' ? ' Draf tetap tersimpan di perangkat ini.' : ''), 'err');
          });
      });
    });
  }
  function fmtTime(isoStr) {
    if (!isoStr) return '-';
    var d = new Date(isoStr);
    if (isNaN(d)) return isoStr;
    var w = new Date(d.getTime() + 7 * 3600000);
    return CC.tgl(CC.iso(w)) + ' ' + CC.pad(w.getUTCHours()) + '.' + CC.pad(w.getUTCMinutes());
  }
  App.fmtTime = fmtTime;

  // ======================= RIWAYAT =======================
  App.views.riwayat = {
    title: 'Riwayat',
    render: function (el, params) {
      var ym = params.bulan || CC.monthKey(App.today());
      UI.loading(el);
      var r = CC.monthRange(ym);
      Api.call('listDays', { from: r.from, to: r.to }).then(function (days) {
        var by = {}; days.forEach(function (d) { by[d.tanggal] = d; });
        var tot = days.reduce(function (a, d) { a.omzet += d.omzet; a.items += d.items; a.terima += d.penerimaan; a.selisih += d.selisih; return a; }, { omzet: 0, items: 0, terima: 0, selisih: 0 });
        var opt = App.estimasiOpt(null), labaOf = {}, labaTot = 0;
        days.forEach(function (d) {
          if (d.status !== 'BUKA') return;
          var e = CC.estimasiLaba({ tanggal: d.tanggal, items: [] }, opt);
          labaOf[d.tanggal] = d.margin - e.upah - e.sewa; labaTot += labaOf[d.tanggal];
        });
        var rows = [];
        var end = r.to < App.today() ? r.to : App.today();
        for (var d = end; d >= r.from; d = CC.addDays(d, -1)) rows.push(d);
        el.innerHTML = monthNav(ym, 'riwayat') +
          '<div class="grid grid-3" style="margin-bottom:16px">' + kpi('Omzet', rp(tot.omzet), days.filter(function (x) { return x.status === 'BUKA'; }).length + ' hari buka · perk. laba ' + signed(labaTot), 'cash') +
          kpi('Item', CC.angka(tot.items) + ' pcs', '', 'box') + kpi('Penerimaan', rp(tot.terima), 'Selisih ' + rp(tot.selisih), 'receipt') + '</div>' +
          '<div class="card">' + (rows.length ? rows.map(function (t) {
            var x = by[t];
            return '<div class="list-item" data-d="' + t + '"><div style="width:44px;text-align:center"><div style="font-weight:800;font-size:18px">' + t.slice(8) + '</div><div class="small muted">' + CC.dayName(t).slice(0, 3) + '</div></div>' +
              '<div class="grow">' + (x ? '<span class="pill ' + x.status.toLowerCase() + '">' + x.status + '</span> ' + (x.sumber === 'impor' ? '<span class="pill belum">impor</span> ' : '') +
              (x.status === 'BUKA' ? '<span class="small muted">' + x.items + ' pcs</span>' : '') +
              (x.catatan ? '<div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(x.catatan) + '</div>' : '')
              : '<span class="small muted">Belum dicatat</span>') + '</div>' +
              (x ? '<div style="text-align:right"><div class="num"><b>' + rp(x.omzet) + '</b></div>' + (x.status === 'BUKA' ? '<div class="small num">laba ' + signed(labaOf[t]) + '</div>' : '') + '<div class="small num ' + (Math.abs(x.selisih) >= 20000 ? 'neg' : 'muted') + '">selisih ' + rp(x.selisih) + '</div></div>' : '<span class="btn sm">Input</span>') +
              '</div>';
          }).join('') : '<div class="empty">Belum ada tanggal di bulan ini.</div>') + '</div>';
        bindMonthNav(el, 'riwayat');
        UI.$$('[data-d]', el).forEach(function (row) { row.addEventListener('click', function () { App.go('input', { tanggal: row.getAttribute('data-d') }); }); });
      }).catch(function (e) { UI.errorBox(el, e, function () { App.views.riwayat.render(el, params); }); });
    }
  };

  function monthNav(ym, view, extra) {
    var y = +ym.slice(0, 4), m = +ym.slice(5);
    var prev = m === 1 ? (y - 1) + '-12' : y + '-' + CC.pad(m - 1);
    var next = m === 12 ? (y + 1) + '-01' : y + '-' + CC.pad(m + 1);
    var canNext = next <= CC.monthKey(App.today());
    return '<div class="card row no-print" style="padding:10px 12px"><button class="btn ghost sm" style="flex:none" data-m="' + prev + '" aria-label="Bulan sebelumnya">' + UI.icon('chev_l') + '</button>' +
      '<div style="text-align:center;font-weight:800">' + CC.bulanLabel(ym) + '</div>' +
      '<button class="btn ghost sm" style="flex:none" data-m="' + next + '" aria-label="Bulan berikutnya" ' + (canNext ? '' : 'disabled') + '>' + UI.icon('chev_r') + '</button>' + (extra || '') + '</div>';
  }
  function bindMonthNav(el, view) {
    UI.$$('[data-m]', el).forEach(function (b) { b.addEventListener('click', function () { App.go(view, { bulan: b.getAttribute('data-m') }); }); });
  }
  App.monthNav = monthNav; App.bindMonthNav = bindMonthNav;

  // ======================= PENGELUARAN =======================
  var expState = null;
  App.views.pengeluaran = {
    title: 'Pengeluaran',
    render: function (el) {
      var today = App.today();
      if (!expState) expState = { from: CC.monthKey(today) + '-01', to: today };
      drawExpenses(el);
    }
  };
  function drawExpenses(el) {
    UI.loading(el);
    Api.call('listExpenses', { from: expState.from, to: expState.to }).then(function (list) {
      var tot = { Operasional: 0, 'Lain-lain': 0 };
      list.forEach(function (e) { tot[e.kategori] += e.nominal; });
      var byDate = {}, dates = [];
      list.forEach(function (e) { if (!byDate[e.tanggal]) { byDate[e.tanggal] = []; dates.push(e.tanggal); } byDate[e.tanggal].push(e); });
      el.innerHTML =
        '<button class="btn primary block lg" data-add style="margin-bottom:16px">' + UI.icon('plus') + ' Tambah pengeluaran</button>' +
        '<div class="card"><div class="row"><div class="field" style="margin:0"><label>Dari</label><input type="date" class="input" name="from" value="' + expState.from + '"></div>' +
        '<div class="field" style="margin:0"><label>Sampai</label><input type="date" class="input" name="to" value="' + expState.to + '"></div></div></div>' +
        '<div class="grid grid-3" style="margin-bottom:16px">' + kpi('Operasional', rp(tot.Operasional), '', 'wallet') + kpi('Lain-lain', rp(tot['Lain-lain']), '', 'wallet') +
        kpi('Total', rp(tot.Operasional + tot['Lain-lain']), list.length + ' transaksi', 'receipt') + '</div>' +
        '<div class="alert info small"><div>HPP sudah dihitung dari penjualan, sedangkan upah dan sewa dicatat di menu Penggajian & Sewa. Jangan dicatat lagi di sini agar tidak dobel.</div></div>' +
        '<div class="card">' + (dates.length ? dates.map(function (d) {
          return '<div class="cat-title">' + CC.dayName(d) + ', ' + CC.tgl(d) + '</div>' + byDate[d].map(function (e) {
            return '<div class="list-item" data-id="' + e.id + '"><div class="grow"><b>' + esc(e.catatan || e.kategori) + '</b><div class="small muted">' + e.kategori + '</div></div><b class="num">' + rp(e.nominal) + '</b></div>';
          }).join('');
        }).join('') : '<div class="empty">Belum ada pengeluaran di periode ini.</div>') + '</div>';
      UI.$$('input[type=date]', el).forEach(function (i) {
        i.addEventListener('change', function () {
          var f = UI.$('[name=from]', el).value, t = UI.$('[name=to]', el).value;
          if (CC.isValidDate(f) && CC.isValidDate(t) && f <= t) { expState = { from: f, to: t }; drawExpenses(el); }
        });
      });
      UI.$('[data-add]', el).addEventListener('click', function () { expenseForm(null, function () { drawExpenses(el); }); });
      UI.$$('[data-id]', el).forEach(function (row) {
        row.addEventListener('click', function () {
          var e = list.filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
          expenseForm(e, function () { drawExpenses(el); });
        });
      });
    }).catch(function (e) { UI.errorBox(el, e, function () { drawExpenses(el); }); });
  }
  function expenseForm(e, done) {
    var today = App.today();
    UI.modal('<h3>' + (e ? 'Edit pengeluaran' : 'Tambah pengeluaran') + '</h3>' +
      '<div class="field"><label>Tanggal</label><input type="date" class="input" name="tanggal" value="' + (e ? e.tanggal : today) + '" max="' + today + '"></div>' +
      '<div class="field"><label>Kategori</label><div class="seg" data-kat><button type="button" data-k="Operasional">Operasional</button><button type="button" data-k="Lain-lain">Lain-lain</button></div></div>' +
      '<div class="field"><label>Nominal</label>' + UI.moneyInput('nominal', e ? e.nominal : '') + '</div>' +
      '<div class="field"><label>Catatan</label><input class="input" name="catatan" maxlength="300" placeholder="mis. gas, minyak goreng, plastik, parkir" value="' + esc(e ? e.catatan : '') + '"></div>' +
      '<div class="actions">' + (e ? '<button class="btn danger" data-del>' + UI.icon('trash') + 'Hapus</button>' : '<button class="btn ghost" data-close>Batal</button>') +
      '<button class="btn primary" data-ok>Simpan</button></div>', function (m, close) {
      var kat = e ? e.kategori : 'Operasional';
      function paint() { UI.$$('[data-k]', m).forEach(function (b) { b.className = b.getAttribute('data-k') === kat ? 'on-buka' : ''; }); }
      UI.$$('[data-k]', m).forEach(function (b) { b.addEventListener('click', function () { kat = b.getAttribute('data-k'); paint(); }); });
      paint(); UI.bindMoney(m);
      if (!e) setTimeout(function () { UI.$('[name=nominal]', m).focus(); }, 50);
      UI.$('[data-ok]', m).addEventListener('click', function () {
        var btn = this; btn.disabled = true;
        Api.call('saveExpense', { expense: { id: e && e.id, tanggal: UI.$('[name=tanggal]', m).value, kategori: kat,
          nominal: UI.moneyVal(UI.$('[name=nominal]', m)), catatan: UI.$('[name=catatan]', m).value } })
          .then(function () { close(); App.invalidate(); UI.toast('Pengeluaran tersimpan.', 'ok'); done(); })
          .catch(function (err) { btn.disabled = false; App.err(err); });
      });
      var del = UI.$('[data-del]', m);
      if (del) del.addEventListener('click', function () {
        UI.confirm('Hapus pengeluaran ini?', '<p>' + esc(e.catatan || e.kategori) + ' · ' + rp(e.nominal) + ' · ' + CC.tgl(e.tanggal) + '</p>', 'Hapus', true).then(function (ok) {
          if (!ok) return;
          Api.call('deleteExpense', { id: e.id }).then(function () { close(); App.invalidate(); UI.toast('Pengeluaran dihapus.', 'ok'); done(); }).catch(App.err);
        });
      });
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
