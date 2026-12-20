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
    setToken: function (t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* abaikan */ } },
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

  Api.call = function (action, payload) { return Api.demo ? local(action, payload) : remote(action, payload); };
  Api.login = function (password) {
    return Api.call('login', { password: password, device: navigator.userAgent.slice(0, 120) }).then(function (r) { Api.setToken(r.token); return r; });
  };
  Api.logout = function (all) {
    return Api.call('logout', { all: !!all }).catch(function () { /* tetap keluar */ }).then(function () { Api.setToken(''); });
  };
  Api.ApiError = ApiError;
  root.CCApi = Api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
