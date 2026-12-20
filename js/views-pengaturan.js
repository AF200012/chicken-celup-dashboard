/* Halaman: Pengaturan (master produk, pekerja, biaya tetap, pencairan platform, impor Excel, backup, log). */
(function (root) {
  'use strict';
  var CC = root.CC, UI = root.UI, Api = root.CCApi, App = root.App;
  var esc = UI.esc, rp = UI.rp;

  var TABS = [{ id: 'produk', label: 'Menu & harga' }, { id: 'biaya', label: 'Pekerja & biaya tetap' }, { id: 'platform', label: 'Pencairan platform' },
    { id: 'impor', label: 'Impor Excel' }, { id: 'data', label: 'Backup & log' }];

  App.views.pengaturan = {
    title: 'Pengaturan',
    render: function (el, params) {
      var tab = params.tab || 'produk';
      el.innerHTML = '<div class="chips">' + TABS.map(function (t) { return '<button class="chip ' + (t.id === tab ? 'active' : '') + '" data-tab="' + t.id + '">' + t.label + '</button>'; }).join('') +
        '</div><div id="tab"></div>';
      UI.$$('[data-tab]', el).forEach(function (b) { b.addEventListener('click', function () { App.go('pengaturan', { tab: b.getAttribute('data-tab') }); }); });
      var box = UI.$('#tab', el);
      ({ produk: tabProduk, biaya: tabBiaya, platform: tabPlatform, impor: tabImpor, data: tabData }[tab] || tabProduk)(box);
    }
  };
  function reload(tab) { App.refreshBoot().then(function () { App.invalidate(); App.views.pengaturan.render(UI.$('#view'), { tab: tab }); }).catch(App.err); }

  // ---------- produk ----------
  function tabProduk(box) {
    var ps = App.boot.products;
    box.innerHTML = '<button class="btn primary block lg" data-add style="margin-bottom:16px">' + UI.icon('plus') + ' Tambah produk</button>' +
      '<div class="alert info small"><div>Perubahan harga hanya berlaku untuk transaksi baru. Transaksi yang sudah tersimpan tetap memakai harga lamanya.</div></div>' +
      '<div class="card"><div class="scroll-x"><table class="t"><tr><th>Kode</th><th>Produk</th><th class="r">Harga</th><th class="r">HPP</th><th class="r">Margin</th><th>Status</th></tr>' +
      ps.map(function (p) {
        return '<tr data-id="' + p.id + '" style="cursor:pointer"><td class="small muted">' + esc(p.kode) + '</td><td><b>' + esc(p.nama) + '</b><div class="small muted">' + esc(p.kategori) + '</div></td>' +
          '<td class="r num">' + rp(p.harga_jual) + '</td><td class="r num">' + rp(p.hpp) + '</td><td class="r num">' + rp(p.harga_jual - p.hpp) + '</td>' +
          '<td><span class="pill ' + (p.aktif ? 'buka' : 'tutup') + '">' + (p.aktif ? 'aktif' : 'nonaktif') + '</span></td></tr>';
      }).join('') + '</table></div></div>';
    UI.$('[data-add]', box).addEventListener('click', function () { productForm(null); });
    UI.$$('[data-id]', box).forEach(function (tr) {
      tr.addEventListener('click', function () { productForm(ps.filter(function (p) { return p.id === tr.getAttribute('data-id'); })[0]); });
    });
  }
  function productForm(p) {
    var cats = [];
    App.boot.products.forEach(function (x) { if (cats.indexOf(x.kategori) < 0) cats.push(x.kategori); });
    UI.modal('<h3>' + (p ? 'Edit produk' : 'Tambah produk') + '</h3>' +
      '<div class="row"><div class="field" style="flex:.6"><label>Kode</label><input class="input" name="kode" maxlength="20" value="' + esc(p ? p.kode : '') + '" placeholder="mis. CB"></div>' +
      '<div class="field"><label>Kategori</label><input class="input" name="kategori" list="cats" value="' + esc(p ? p.kategori : '') + '"><datalist id="cats">' +
      cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div></div>' +
      '<div class="field"><label>Nama produk</label><input class="input" name="nama" maxlength="80" value="' + esc(p ? p.nama : '') + '"></div>' +
      '<div class="row"><div class="field"><label>Harga jual</label>' + UI.moneyInput('harga', p ? p.harga_jual : '') + '</div>' +
      '<div class="field"><label>HPP</label>' + UI.moneyInput('hpp', p ? p.hpp : '') + '</div></div>' +
      '<div class="small muted" data-margin style="margin:-4px 0 12px"></div>' +
      '<div class="row"><div class="field"><label>Harga berlaku mulai</label><input type="date" class="input" name="mulai" value="' + App.today() + '"></div>' +
      '<div class="field"><label>Urutan tampil</label><input class="input" type="number" name="urutan" min="0" value="' + (p ? p.urutan : '') + '"></div></div>' +
      '<label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" name="aktif" style="flex:none;width:20px;height:20px" ' + (!p || p.aktif ? 'checked' : '') + '> <span>Aktif (tampil di Input Harian)</span></label>' +
      '<div class="actions"><button class="btn ghost" data-close>Batal</button><button class="btn primary" data-ok>Simpan</button></div>', function (m, close) {
      UI.bindMoney(m);
      function mg() { var h = UI.moneyVal(UI.$('[name=harga]', m)), c = UI.moneyVal(UI.$('[name=hpp]', m)); UI.$('[data-margin]', m).textContent = h ? 'Margin ' + rp(h - c) + ' (' + CC.angka((h - c) / h * 100, 1) + '%)' : ''; }
      UI.$$('[data-money]', m).forEach(function (i) { i.addEventListener('input', mg); }); mg();
      UI.$('[data-ok]', m).addEventListener('click', function () {
        var btn = this; btn.disabled = true;
        Api.call('saveProduct', { product: { id: p && p.id, kode: UI.$('[name=kode]', m).value, nama: UI.$('[name=nama]', m).value,
          kategori: UI.$('[name=kategori]', m).value, harga_jual: UI.moneyVal(UI.$('[name=harga]', m)), hpp: UI.moneyVal(UI.$('[name=hpp]', m)),
          berlaku_mulai: UI.$('[name=mulai]', m).value, urutan: UI.$('[name=urutan]', m).value, aktif: UI.$('[name=aktif]', m).checked } })
          .then(function () { close(); UI.toast('Produk tersimpan.', 'ok'); reload('produk'); })
          .catch(function (e) { btn.disabled = false; App.err(e); });
      });
    });
  }

  // ---------- pekerja & biaya tetap ----------
  function tabBiaya(box) {
    var s = App.boot.settings, w = App.boot.workers[0] || { nama: '', tarif_harian: s.upah_harian };
    box.innerHTML = '<div class="card"><h2>Pekerja</h2>' +
      '<div class="field"><label>Nama pekerja</label><input class="input" name="nama" value="' + esc(w.nama) + '"></div>' +
      '<div class="row"><div class="field"><label>Tarif per hari kerja</label>' + UI.moneyInput('tarif', w.tarif_harian) + '</div>' +
      '<div class="field"><label>Mulai kerja</label><input type="date" class="input" name="mulai" value="' + esc(w.mulai_kerja || '') + '"></div></div>' +
      '<p class="small muted">Tarif baru hanya berlaku untuk hari kerja yang dicatat setelah perubahan.</p>' +
      '<button class="btn primary" data-save-w>Simpan pekerja</button></div>' +
      '<div class="card"><h2>Sewa & jadwal</h2>' +
      '<div class="row"><div class="field"><label>Sewa per bulan</label>' + UI.moneyInput('sewa', s.sewa_bulanan) + '</div>' +
      '<div class="field"><label>Jatuh tempo (tanggal)</label><input class="input" type="number" min="1" max="28" name="due" value="' + s.sewa_jatuh_tempo + '"></div></div>' +
      '<div class="field"><label>Sewa mulai dihitung sejak bulan</label><input type="month" class="input" name="mulai_sewa" value="' + esc(s.sewa_mulai) + '"></div>' +
      '<div class="row"><div class="field"><label>Pengingat sewa (hari sebelum)</label><input class="input" type="number" min="0" max="15" name="remind" value="' + s.pengingat_sewa_hari + '"></div>' +
      '<div class="field"><label>Libur reguler</label><input class="input" name="libur" value="' + esc(s.hari_libur) + '"></div></div>' +
      '<p class="small muted">Libur reguler hanya jadi status awal di Input Harian; status BUKA/TUTUP tetap bisa diubah setiap tanggal.</p>' +
      '<div class="field"><label>Penerimaan online di arus kas</label><select class="input" name="mode"><option value="harian">Dicatat pada tanggal penjualan (input harian)</option>' +
      '<option value="settlement">Dicatat pada tanggal dana cair (menu Pencairan platform)</option></select></div>' +
      '<button class="btn primary" data-save-s>Simpan pengaturan</button></div>';
    UI.bindMoney(box);
    UI.$('[name=mode]', box).value = s.mode_online;
    UI.$('[data-save-w]', box).addEventListener('click', function () {
      Api.call('saveWorker', { worker: { id: w.id, nama: UI.$('[name=nama]', box).value, tarif_harian: UI.moneyVal(UI.$('[name=tarif]', box)), mulai_kerja: UI.$('[name=mulai]', box).value } })
        .then(function () { UI.toast('Pekerja tersimpan.', 'ok'); reload('biaya'); }).catch(App.err);
    });
    UI.$('[data-save-s]', box).addEventListener('click', function () {
      Api.call('saveSettings', { settings: { sewa_bulanan: UI.moneyVal(UI.$('[name=sewa]', box)), sewa_jatuh_tempo: UI.$('[name=due]', box).value,
        pengingat_sewa_hari: UI.$('[name=remind]', box).value, hari_libur: UI.$('[name=libur]', box).value, mode_online: UI.$('[name=mode]', box).value, sewa_mulai: UI.$('[name=mulai_sewa]', box).value,
        upah_harian: UI.moneyVal(UI.$('[name=tarif]', box)) } })
        .then(function () { UI.toast('Pengaturan tersimpan.', 'ok'); reload('biaya'); }).catch(App.err);
    });
  }

  // ---------- pencairan platform ----------
  function tabPlatform(box) {
    UI.loading(box);
    var today = App.today();
    App.reportData().then(function (data) {
      var list = (data.settlements || []).slice().sort(function (a, b) { return a.tanggal_cair < b.tanggal_cair ? 1 : -1; });
      box.innerHTML = '<div class="alert info small"><div>Catat dana GrabFood/ShopeeFood/GoFood yang masuk ke rekening pada tanggal cair. Dipakai di arus kas bila mode "tanggal dana cair" dipilih di Pekerja & biaya tetap' +
        (App.boot.settings.mode_online === 'settlement' ? ' (aktif).' : ' (saat ini belum aktif).') + '</div></div>' +
        '<div class="card"><h2>Catat pencairan</h2><div class="row"><div class="field"><label>Tanggal cair</label><input type="date" class="input" name="tgl" value="' + today + '" max="' + today + '"></div>' +
        '<div class="field"><label>Platform</label><select class="input" name="pf">' + CC.ONLINE.map(function (k) { return '<option value="' + k + '">' + CC.METODE_LABEL[k] + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="row"><div class="field"><label>Periode penjualan dari</label><input type="date" class="input" name="dari"></div><div class="field"><label>sampai</label><input type="date" class="input" name="sampai"></div></div>' +
        '<div class="field"><label>Nominal bersih diterima</label>' + UI.moneyInput('nom', '') + '</div>' +
        '<div class="field"><label>Catatan</label><input class="input" name="cat"></div><button class="btn primary" data-add>Simpan</button></div>' +
        '<div class="card"><h2>Riwayat pencairan</h2>' + (list.length ? '<table class="t">' + list.map(function (x) {
          return '<tr><td>' + CC.tgl(x.tanggal_cair) + '</td><td>' + CC.METODE_LABEL[x.platform] + (x.catatan ? '<div class="small muted">' + esc(x.catatan) + '</div>' : '') + '</td><td class="r num">' + rp(x.nominal_bersih) +
            '</td><td class="r"><button class="btn ghost sm" data-del="' + x.id + '">' + UI.icon('trash') + '</button></td></tr>';
        }).join('') + '</table>' : '<div class="empty small">Belum ada.</div>') + '</div>';
      UI.bindMoney(box);
      UI.$('[data-add]', box).addEventListener('click', function () {
        Api.call('saveSettlement', { settlement: { tanggal_cair: UI.$('[name=tgl]', box).value, platform: UI.$('[name=pf]', box).value,
          periode_dari: UI.$('[name=dari]', box).value, periode_sampai: UI.$('[name=sampai]', box).value,
          nominal_bersih: UI.moneyVal(UI.$('[name=nom]', box)), catatan: UI.$('[name=cat]', box).value } })
          .then(function () { App.invalidate(); UI.toast('Pencairan tersimpan.', 'ok'); tabPlatform(box); }).catch(App.err);
      });
      UI.$$('[data-del]', box).forEach(function (b) {
        b.addEventListener('click', function () {
          UI.confirm('Hapus data pencairan ini?', '', 'Hapus', true).then(function (ok) {
            if (ok) Api.call('deleteSettlement', { id: b.getAttribute('data-del') }).then(function () { App.invalidate(); tabPlatform(box); }).catch(App.err);
          });
        });
      });
    }).catch(function (e) { UI.errorBox(box, e, function () { tabPlatform(box); }); });
  }

  // ---------- impor Excel ----------
  function tabImpor(box) {
    box.innerHTML = '<div class="card"><h2>Impor data historis dari Excel</h2>' +
      '<p class="small muted">Pilih file <b>Catatan keuangan.xlsx</b>. File tidak diubah; data dibaca di perangkat ini lalu dikirim ke database setelah Anda konfirmasi. ' +
      'Tanggal yang sudah ada di aplikasi tidak ditimpa, jadi aman bila impor diulang.</p>' +
      '<input type="file" accept=".xlsx,.xls" class="input" data-file></div><div data-preview></div>';
    UI.$('[data-file]', box).addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      var pv = UI.$('[data-preview]', box); UI.loading(pv, 'Membaca file…');
      UI.needXlsx().then(function () { return f.arrayBuffer(); }).then(function (buf) {
        var wb = root.XLSX.read(buf, { type: 'array', cellDates: true });
        var name = wb.SheetNames.filter(function (n) { return /rekap/i.test(n); })[0] || wb.SheetNames[0];
        var rows = root.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
        var parsed = root.CCImporter.parseRekapHarian(rows, { abaikanTanggalSetelah: App.today() });
        preview(pv, parsed, name);
      }).catch(function (err) { pv.innerHTML = '<div class="alert danger"><div><b>File tidak bisa dibaca.</b> ' + esc(err.message) + '</div></div>'; });
    });
  }
  function preview(pv, parsed, sheet) {
    var r = parsed.ringkasan, P = parsed.payload;
    var prices = {}; App.boot.products.forEach(function (p) { prices[p.kode] = p; });
    var byMonth = {};
    P.days.forEach(function (d) {
      var m = CC.monthKey(d.tanggal), x = byMonth[m] || (byMonth[m] = { hari: 0, buka: 0, items: 0, omzet: 0, terima: 0 });
      x.hari++; if (d.status === 'BUKA') x.buka++;
      d.items.forEach(function (i) { x.items += i.pcs; x.omzet += i.pcs * (prices[i.kode] ? prices[i.kode].harga_jual : 0); });
      CC.METODE.forEach(function (k) { x.terima += d.payments[k] || 0; });
    });
    var missing = {};
    P.days.forEach(function (d) { d.items.forEach(function (i) { if (!prices[i.kode]) missing[i.kode] = true; }); });
    var groups = { dikoreksi: [], 'tidak lengkap': [], 'perlu cek': [] };
    parsed.notes.forEach(function (n) { (groups[n.jenis] = groups[n.jenis] || []).push(n); });
    pv.innerHTML = '<div class="card"><h2>Pratinjau impor (sheet "' + esc(sheet) + '")</h2>' +
      '<p>' + r.hari + ' tanggal (' + r.buka + ' hari buka), ' + CC.tgl(r.mulai) + ' – ' + CC.tgl(r.sampai) + ', ' + CC.angka(r.items) + ' item.</p>' +
      '<div class="scroll-x"><table class="t"><tr><th>Bulan</th><th class="r">Hari buka</th><th class="r">PCS</th><th class="r">Omzet</th><th class="r">Penerimaan</th></tr>' +
      Object.keys(byMonth).sort().map(function (m) { var x = byMonth[m]; return '<tr><td>' + CC.bulanLabel(m) + '</td><td class="r num">' + x.buka + '</td><td class="r num">' + CC.angka(x.items) + '</td><td class="r num">' + rp(x.omzet) + '</td><td class="r num">' + rp(x.terima) + '</td></tr>'; }).join('') +
      '</table></div>' +
      '<table class="t" style="margin-top:12px"><tr><td>Kehadiran pekerja</td><td class="r">' + P.attendance.length + ' hari</td></tr><tr><td>Pengeluaran (ongkir & lainnya)</td><td class="r">' + P.expenses.length + ' transaksi</td></tr>' +
      '<tr><td>Periode gaji ditandai dibayar</td><td class="r">' + P.payroll.length + '</td></tr><tr><td>Sewa ditandai lunas</td><td class="r">' + P.rents.map(function (x) { return CC.bulanLabel(x.bulan); }).join(', ') + '</td></tr></table>' +
      (Object.keys(missing).length ? '<div class="alert danger"><div>Kode produk belum ada di master: <b>' + Object.keys(missing).join(', ') + '</b>. Tambahkan dulu di Menu & harga.</div></div>' : '') +
      Object.keys(groups).map(function (g) {
        if (!groups[g].length) return '';
        return '<h3>' + g + ' (' + groups[g].length + ')</h3>' + groups[g].map(function (n) { return '<div class="small" style="padding:4px 0;border-bottom:1px solid var(--line)"><b>' + CC.tgl(n.tanggal) + '</b> · ' + esc(n.pesan) + '</div>'; }).join('');
      }).join('') +
      '<button class="btn primary block lg" style="margin-top:16px" data-go ' + (Object.keys(missing).length ? 'disabled' : '') + '>Impor ' + r.hari + ' tanggal</button></div>';
    UI.$('[data-go]', pv).addEventListener('click', function () {
      UI.confirm('Impor data historis?', '<p>Data akan ditambahkan ke database. Tanggal yang sudah ada tidak ditimpa.</p>', 'Impor').then(function (ok) {
        if (!ok) return;
        var btn = UI.$('[data-go]', pv); btn.disabled = true; btn.textContent = 'Mengimpor… (bisa 1–2 menit)';
        Api.call('importHistory', { payload: P }).then(function (res) {
          App.invalidate();
          pv.innerHTML = '<div class="alert ok"><div><b>Impor selesai.</b> ' + res.hari + ' tanggal, ' + res.kehadiran + ' hari kerja, ' + res.pengeluaran + ' pengeluaran, ' +
            res.gaji + ' periode gaji, ' + res.sewa + ' bulan sewa.' + (res.dilewati.length ? ' ' + res.dilewati.length + ' tanggal dilewati karena sudah ada.' : '') + ' <a href="#/bulanan">Lihat rekap bulanan</a></div></div>';
        }).catch(function (e) { btn.disabled = false; btn.textContent = 'Coba impor lagi'; App.err(e); });
      });
    });
  }

  // ---------- backup & log ----------
  function tabData(box) {
    box.innerHTML = '<div class="card"><h2>Backup</h2>' +
      (Api.demo ? '<p class="small muted">Mode demo: unduh seluruh data perangkat ini sebagai file JSON.</p>'
        : '<p class="small muted">Backup otomatis dibuat setiap hari ke folder Google Drive "Backup Chicken Celup" (30 terakhir disimpan). Tombol di bawah membuat backup sekarang.</p>') +
      '<button class="btn primary" data-backup>' + UI.icon('download') + 'Backup sekarang</button>' +
      (Api.demo ? ' <button class="btn danger" data-reset>Hapus data demo</button>' : '') + '</div>' +
      (Api.demo ? '' : '<div class="card"><h2>Keamanan</h2><div class="field"><label>Password lama</label><input type="password" class="input" name="old" autocomplete="current-password"></div>' +
        '<div class="field"><label>Password baru (min. 8 karakter)</label><input type="password" class="input" name="new" autocomplete="new-password"></div>' +
        '<div class="row"><button class="btn primary" data-pw>Ganti password</button><button class="btn ghost" data-logout-all>Keluar dari semua perangkat</button></div></div>') +
      '<div class="card"><h2>Log perubahan<span class="spacer"></span><span class="small muted">100 terakhir</span></h2><div data-log></div></div>';
    UI.$('[data-backup]', box).addEventListener('click', function () {
      var b = this; b.disabled = true;
      Api.call('backupNow').then(function (r) {
        b.disabled = false;
        if (r.data) {
          var blob = new Blob([JSON.stringify(r.data, null, 1)], { type: 'application/json' });
          var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'backup-chicken-celup-' + App.today() + '.json'; a.click();
        }
        UI.toast(r.file ? 'Backup dibuat: ' + r.file : 'Backup diunduh.', 'ok');
      }).catch(function (e) { b.disabled = false; App.err(e); });
    });
    var rs = UI.$('[data-reset]', box);
    if (rs) rs.addEventListener('click', function () {
      UI.confirm('Hapus semua data demo di perangkat ini?', '', 'Hapus', true).then(function (ok) {
        if (ok) Api.call('resetDemo').then(function () { location.hash = ''; location.reload(); });
      });
    });
    var pw = UI.$('[data-pw]', box);
    if (pw) pw.addEventListener('click', function () {
      Api.call('changePassword', { old: UI.$('[name=old]', box).value, password: UI.$('[name=new]', box).value })
        .then(function () { UI.toast('Password diganti. Perangkat lain otomatis keluar.', 'ok'); UI.$('[name=old]', box).value = ''; UI.$('[name=new]', box).value = ''; }).catch(App.err);
    });
    var la = UI.$('[data-logout-all]', box);
    if (la) la.addEventListener('click', function () { Api.logout(true).then(function () { location.reload(); }); });
    Api.call('listLog', { limit: 100 }).then(function (log) {
      UI.$('[data-log]', box).innerHTML = log.length ? '<div class="scroll-x"><table class="t">' + log.map(function (l) {
        return '<tr><td class="small muted" style="white-space:nowrap">' + App.fmtTime(l.waktu) + '</td><td><b>' + esc(l.aksi) + '</b> ' + esc(l.sheet) + '<div class="small muted">' + esc(l.ringkasan) + '</div></td></tr>';
      }).join('') + '</table></div>' : '<div class="empty small">Belum ada.</div>';
    }).catch(function (e) { UI.$('[data-log]', box).textContent = e.message; });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
