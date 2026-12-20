/* Chicken Celup – Business Dashboard: router, login, layout. Halaman ada di views-*.js. */
(function (root) {
  'use strict';
  var CC = root.CC, UI = root.UI, Api = root.CCApi;
  var App = root.App = { views: {}, boot: null, _report: null };

  var NAV = [
    { id: 'dashboard', label: 'Dashboard', icon: 'home', mobile: true },
    { id: 'input', label: 'Input Harian', short: 'Input', icon: 'plus', mobile: true },
    { id: 'riwayat', label: 'Riwayat', icon: 'list' },
    { id: 'pengeluaran', label: 'Pengeluaran', short: 'Biaya', icon: 'wallet', mobile: true },
    { id: 'penggajian', label: 'Penggajian & Sewa', short: 'Gaji', icon: 'users', mobile: true },
    { id: 'mingguan', label: 'Rekap Mingguan', icon: 'week' },
    { id: 'bulanan', label: 'Rekap Bulanan', icon: 'month' },
    { id: 'pengaturan', label: 'Pengaturan', icon: 'gear' }
  ];

  App.today = function () { return (App.boot && App.boot.today) || CC.iso(new Date(Date.now() + 7 * 3600000)); };
  App.go = function (view, params) {
    var q = params ? '?' + Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&') : '';
    location.hash = '#/' + view + q;
  };
  App.invalidate = function () { App._report = null; };
  /** Data laporan 13 bulan terakhir (di-cache sampai ada perubahan). */
  App.reportData = function (from) {
    var today = App.today();
    var start = from || CC.monthKey(CC.addDays(today, -400)) + '-01';
    return Api.call('reportData', { from: start, to: today }).then(function (d) { App._report = d; return d; });
  };
  App.err = function (e) { UI.toast((e && e.message) || 'Terjadi kesalahan.', 'err'); };

  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var parts = h.split('?');
    var params = {};
    (parts[1] || '').split('&').forEach(function (kv) {
      if (!kv) return; var p = kv.split('='); params[p[0]] = decodeURIComponent(p[1] || '');
    });
    return { view: parts[0] || 'dashboard', params: params };
  }

  function navHtml() {
    var side = '<div class="brand"><img src="icons/icon-192.png" alt=""><div>Chicken Celup<div class="small muted">Business Dashboard</div></div></div>' +
      NAV.map(function (n) { return '<a href="#/' + n.id + '" data-nav="' + n.id + '">' + UI.icon(n.icon) + '<span>' + n.label + '</span></a>'; }).join('') +
      '<div style="flex:1"></div><a href="#" data-logout>' + UI.icon('logout') + '<span>Keluar</span></a>';
    var bottom = NAV.filter(function (n) { return n.mobile; }).map(function (n) {
      return '<a href="#/' + n.id + '" data-nav="' + n.id + '">' + UI.icon(n.icon) + '<span>' + (n.short || n.label) + '</span></a>';
    }).join('') + '<a href="#/lainnya" data-nav="lainnya">' + UI.icon('more') + '<span>Lainnya</span></a>';
    return '<aside class="sidebar">' + side + '</aside>' +
      '<div class="main"><header class="topbar"><img class="logo" src="icons/icon-192.png" alt=""><h1 id="title"></h1>' +
      (Api.demo ? '<span class="badge-demo" title="Data tersimpan di perangkat ini saja">MODE DEMO</span>' : '') +
      '</header><div class="content" id="view"></div></div><nav class="bottomnav">' + bottom + '</nav>';
  }

  App.views.lainnya = {
    title: 'Lainnya',
    render: function (el) {
      el.innerHTML = '<div class="card">' + NAV.filter(function (n) { return !n.mobile; }).concat([{ id: 'dashboard', label: 'Dashboard', icon: 'home' }])
        .map(function (n) {
          return '<a class="list-item" style="text-decoration:none;color:inherit" href="#/' + n.id + '"><span class="rank">' + UI.icon(n.icon) +
            '</span><div class="grow"><b>' + n.label + '</b></div>' + UI.icon('chev_r') + '</a>';
        }).join('') +
        '<a class="list-item" style="text-decoration:none;color:inherit" href="#" data-logout2><span class="rank">' + UI.icon('logout') +
        '</span><div class="grow"><b>Keluar</b></div></a></div>';
      UI.$('[data-logout2]', el).addEventListener('click', function (e) { e.preventDefault(); App.logout(); });
    }
  };

  var current = null, currentName = null;
  // Data server berubah setelah halaman ditampilkan dari cache perangkat: gambar ulang halaman yang aman.
  var staleTimer = null;
  Api.onStale = function (action) {
    clearTimeout(staleTimer);
    staleTimer = setTimeout(function () {
      var p = action === 'bootstrap' ? Api.call('bootstrap').then(function (b) { App.boot = b; }) : Promise.resolve();
      p.then(function () {
        if (!current || currentName === 'input' || currentName === 'pengaturan') return;
        if (document.querySelector('.modal-bg')) return;
        var a = document.activeElement;
        if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return;
        var y = window.scrollY;
        current.render(UI.$('#view'), parseHash().params);
        setTimeout(function () { window.scrollTo(0, y); }, 0);
      }).catch(function () { /* abaikan */ });
    }, 250);
  };
  function route() {
    var r = parseHash();
    var v = App.views[r.view] || App.views.dashboard;
    if (current && current.leave) { try { current.leave(); } catch (e) { /* abaikan */ } }
    current = v; currentName = App.views[r.view] ? r.view : 'dashboard';
    UI.$$('[data-nav]').forEach(function (a) {
      var on = a.getAttribute('data-nav') === r.view ||
        (a.getAttribute('data-nav') === 'lainnya' && ['riwayat', 'mingguan', 'bulanan', 'pengaturan', 'lainnya'].indexOf(r.view) >= 0);
      a.classList.toggle('active', on);
    });
    UI.$('#title').textContent = v.title;
    document.title = v.title + ' – Chicken Celup';
    var el = UI.$('#view');
    window.scrollTo(0, 0);
    v.render(el, r.params);
  }

  App.logout = function () {
    UI.confirm('Keluar dari aplikasi?', '<p class="muted">Anda perlu login lagi di perangkat ini.</p>', 'Keluar').then(function (ok) {
      if (!ok) return;
      Api.logout().then(function () { location.hash = ''; start(); });
    });
  };

  function showLogin(msg) {
    var body = document.body;
    body.innerHTML = '<div class="login"><form class="box card" autocomplete="on">' +
      '<img src="icons/icon-192.png" alt="Chicken Celup"><h1>Chicken Celup</h1><p class="muted">Business Dashboard · khusus owner</p>' +
      (Api.demo ? '<div class="alert warn small"><div><b>Mode demo.</b> Backend Google belum disambungkan; data hanya tersimpan di perangkat ini. Password apa saja bisa dipakai.</div></div>' : '') +
      (msg ? '<div class="alert danger small"><div>' + UI.esc(msg) + '</div></div>' : '') +
      '<div class="field" style="text-align:left"><label for="pw">Password</label><input id="pw" class="input" type="password" name="password" autocomplete="current-password" required></div>' +
      '<button class="btn primary block lg" type="submit">Masuk</button></form></div>';
    var f = UI.$('form', body);
    UI.$('#pw').focus();
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = UI.$('button', f); btn.disabled = true; btn.textContent = 'Memeriksa…';
      Api.login(UI.$('#pw').value).then(start).catch(function (err) { showLogin(err.message); });
    });
  }

  function start() {
    if (!Api.isLoggedIn()) return showLogin();
    document.body.innerHTML = '<div class="app">' + navHtml() + '</div>';
    UI.loading(UI.$('#view'), 'Menyiapkan data…');
    UI.$$('[data-logout]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); App.logout(); }); });
    if (!Api.demo && (parseHash().view === 'dashboard') && App.prefetchDashboard) App.prefetchDashboard();
    Api.call('bootstrap').then(function (b) {
      App.boot = b; App._report = null;
      window.removeEventListener('hashchange', route);
      window.addEventListener('hashchange', route);
      route();
    }).catch(function (e) {
      if (e.code === 'AUTH') return showLogin('Sesi berakhir. Silakan login lagi.');
      UI.errorBox(UI.$('#view'), e, start);
    });
  }
  Api.onAuthLost = function () { showLogin('Sesi berakhir. Silakan login lagi.'); };
  App.refreshBoot = function () { return Api.call('bootstrap').then(function (b) { App.boot = b; return b; }); };

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* opsional */ });
  }
  document.addEventListener('DOMContentLoaded', start);
})(typeof globalThis !== 'undefined' ? globalThis : this);
