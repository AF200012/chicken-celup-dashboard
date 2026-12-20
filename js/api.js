/*
 * Klien API.
 * - Mode server: memanggil Google Apps Script Web App (CC_CONFIG.apiUrl) dengan token sesi owner.
 * - Mode demo (apiUrl kosong): logika server yang sama berjalan di browser, data di localStorage perangkat ini.
 */
(function (root) {
  'use strict';
  var cfg = root.CC_CONFIG || {};
  var TOKEN_KEY = 'cc_token';
  var DEMO_KEY = 'cc_demo_db_v1';

  function ApiError(msg, code) { this.message = msg; this.code = code; }
  ApiError.prototype = Object.create(Error.prototype);

  var Api = {
    demo: !cfg.apiUrl,
    token: function () { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } },
    setToken: function (t) {
      try { if (t) localStorage.setItem(TOKEN_KEY, t); else { localStorage.removeItem(TOKEN_KEY); if (Api.clearCache) Api.clearCache(); } } catch (e) { /* abaikan */ }
    },
    isLoggedIn: function () { return Api.demo ? !!Api.token() : !!Api.token(); }
  };

  // ---------- mode server ----------
  function remote(action, payload) {
    var body = JSON.stringify({ action: action, payload: payload || {}, token: Api.token() });
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 30000) : null;
    // text/plain agar tidak memicu preflight CORS (Apps Script tidak menjawab OPTIONS)
    return fetch(cfg.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body,
      redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .catch(function () { throw new ApiError('Tidak ada koneksi ke server. Periksa internet lalu coba lagi.', 'NETWORK'); })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new ApiError('Server error (' + res.status + '). Coba lagi.', 'HTTP');
        return res.json().catch(function () { throw new ApiError('Balasan server tidak valid.', 'PARSE'); });
      })
      .then(function (r) {
        if (!r.ok) {
          if (r.code === 'AUTH') { Api.setToken(''); if (Api.onAuthLost) Api.onAuthLost(); }
          throw new ApiError(r.error || 'Gagal.', r.code);
        }
        return r.data;
      });
  }

  // ---------- mode demo ----------
  var demoSvc = null;
  function demoService() {
    if (demoSvc) return demoSvc;
    var data = {};
    try { data = JSON.parse(localStorage.getItem(DEMO_KEY) || '{}'); } catch (e) { data = {}; }
    var store = new root.CCMemStore(data, function (d) {
      try { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch (e) { /* penuh */ }
    });
    demoSvc = new root.CCService.Service(store, { today: function () { return root.CC.iso(new Date(Date.now() + 7 * 3600000)); } });
    demoSvc.seed({ products: root.CCImporter.MASTER_AWAL, pekerja: 'Pekerja 1' });
    return demoSvc;
  }
  function local(action, payload) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          if (action === 'login') { Api.setToken('demo'); return resolve({ token: 'demo' }); }
          if (action === 'logout') { Api.setToken(''); return resolve({ ok: true }); }
          if (action === 'backupNow') return resolve({ file: null, data: demoService().store.data });
          if (action === 'resetDemo') { localStorage.removeItem(DEMO_KEY); demoSvc = null; return resolve({ ok: true }); }
          if (action === 'changePassword') return resolve({ ok: true });
          resolve(JSON.parse(JSON.stringify(demoService().handle(action, payload))));
        } catch (e) { reject(new ApiError(e.message || String(e), e.name === 'ValidationError' ? 'VALIDATION' : 'ERROR')); }
      }, 60);
    });
  }

  function raw(action, payload) { return Api.demo ? local(action, payload) : remote(action, payload); }

  // ---------- cache baca di perangkat ----------
  // Data yang pernah dibuka langsung ditampilkan dari perangkat, lalu diperbarui diam-diam dari server.
  // Bila data server berbeda, Api.onStale(action) dipanggil agar halaman digambar ulang.
  var READ = ['bootstrap', 'listDays', 'listExpenses', 'payrollMonth', 'rents', 'reportData', 'listLog'];
  var NO_CLEAR = ['backupNow'];
  var CACHE_KEY = 'cc_cache_v1', FRESH_MS = 10000, MAX_ENTRIES = 40;
  var mem = {}, inflight = {}, persistTimer = null;
  try { if (cfg.apiUrl && localStorage.getItem(TOKEN_KEY)) mem = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { mem = {}; }
  function persist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      var keys = Object.keys(mem).sort(function (a, b) { return mem[b].t - mem[a].t; });
      keys.slice(MAX_ENTRIES).forEach(function (k) { delete mem[k]; });
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(mem)); } catch (e) { try { localStorage.removeItem(CACHE_KEY); } catch (x) { /* abaikan */ } }
    }, 300);
  }
  function fetchInto(key, action, payload) {
    if (inflight[key]) return inflight[key];
    var p = raw(action, payload).then(function (data) {
      delete inflight[key];
      var json = JSON.stringify(data);
      var old = mem[key];
      mem[key] = { t: Date.now(), j: json };
      persist();
      return { data: JSON.parse(json), changed: !old || old.j !== json };
    }, function (e) { delete inflight[key]; throw e; });
    inflight[key] = p;
    return p;
  }
  Api.clearCache = function () {
    mem = {};
    try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* abaikan */ }
  };
  Api.call = function (action, payload) {
    if (Api.demo) return raw(action, payload);
    if (READ.indexOf(action) < 0) {
      return raw(action, payload).then(function (r) {
        if (NO_CLEAR.indexOf(action) < 0 && action !== 'logout') {
          // data berubah: buang cache lalu muat ulang di latar belakang halaman yang terakhir dibuka
          var recent = Object.keys(mem).sort(function (a, b) { return mem[b].t - mem[a].t; }).slice(0, 6);
          Api.clearCache();
          if (action !== 'login') setTimeout(function () {
            recent.forEach(function (k) {
              var i = k.indexOf('|');
              fetchInto(k, k.slice(0, i), JSON.parse(k.slice(i + 1))).catch(function () { /* abaikan */ });
            });
          }, 400);
        }
        return r;
      });
    }
    var key = action + '|' + JSON.stringify(payload || {});
    var c = mem[key];
    if (c) {
      if (Date.now() - c.t > FRESH_MS) {
        fetchInto(key, action, payload).then(function (r) {
          if (r.changed && Api.onStale) Api.onStale(action);
        }).catch(function () { /* tetap pakai data lama */ });
      }
      return Promise.resolve(JSON.parse(c.j));
    }
    return fetchInto(key, action, payload).then(function (r) { return r.data; });
  };
  Api.isSyncing = function () { return Object.keys(inflight).length > 0; };
  Api.login = function (password) {
    return Api.call('login', { password: password, device: navigator.userAgent.slice(0, 120) }).then(function (r) { Api.setToken(r.token); return r; });
  };
  Api.logout = function (all) {
    return Api.call('logout', { all: !!all }).catch(function () { /* tetap keluar */ }).then(function () { Api.setToken(''); });
  };
  Api.ApiError = ApiError;
  root.CCApi = Api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
