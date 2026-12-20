/* Utilitas tampilan: escape, ikon, toast, modal, konfirmasi, chart. */
(function (root) {
  'use strict';
  var CC = root.CC;
  var UI = {};

  UI.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  UI.rp = CC.rupiah;
  UI.$ = function (sel, el) { return (el || document).querySelector(sel); };
  UI.$$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  var P = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  var ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/><path d="M6 6V5a2 2 0 0 1 2-2h9"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M17 4a4 4 0 0 1 0 8M22 21a6 6 0 0 0-4-5.6"/>',
    week: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 14h4"/>',
    month: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
    cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    chev_l: '<path d="m15 18-6-6 6-6"/>',
    chev_r: '<path d="m9 18 6-6-6-6"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    printer: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
    edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'
  };
  UI.icon = function (name) { return '<svg viewBox="0 0 24 24" ' + P + '>' + (ICONS[name] || '') + '</svg>'; };

  // ---------- toast ----------
  UI.toast = function (msg, type) {
    var wrap = UI.$('.toast-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; document.body.appendChild(wrap); }
    var t = document.createElement('div');
    t.className = 'toast ' + (type || '');
    t.setAttribute('role', type === 'err' ? 'alert' : 'status');
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(function () { t.remove(); }, type === 'err' ? 6000 : 3000);
  };

  // ---------- modal ----------
  UI.modal = function (html, onMount) {
    var bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(bg);
    function close() { bg.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    UI.$$('[data-close]', bg).forEach(function (b) { b.addEventListener('click', close); });
    if (onMount) onMount(bg.firstChild, close);
    return close;
  };
  /** Konfirmasi; resolve true bila disetujui. */
  UI.confirm = function (title, bodyHtml, okLabel, danger) {
    return new Promise(function (resolve) {
      var done = false;
      UI.modal('<h3>' + UI.esc(title) + '</h3><div>' + (bodyHtml || '') + '</div>' +
        '<div class="actions"><button class="btn ghost" data-close>Batal</button>' +
        '<button class="btn ' + (danger ? 'danger' : 'primary') + '" data-ok>' + UI.esc(okLabel || 'Ya') + '</button></div>',
        function (m, close) {
          UI.$('[data-ok]', m).addEventListener('click', function () { done = true; close(); resolve(true); });
          UI.$$('[data-close]', m).forEach(function (b) { b.addEventListener('click', function () { if (!done) resolve(false); }); });
        });
    });
  };

  UI.loading = function (el, msg) { el.innerHTML = '<div class="loading"><div class="spinner"></div>' + UI.esc(msg || 'Memuat…') + '</div>'; };
  UI.errorBox = function (el, err, retry) {
    el.innerHTML = '<div class="card"><div class="alert danger"><div><b>Gagal memuat.</b> ' + UI.esc(err && err.message || err) +
      '</div></div><button class="btn primary" data-retry>Coba lagi</button></div>';
    var b = UI.$('[data-retry]', el); if (b && retry) b.addEventListener('click', retry);
  };

  /** Input nominal rupiah dengan pemisah ribuan saat mengetik. */
  UI.moneyInput = function (name, value, attrs) {
    return '<div class="money"><input class="input num" inputmode="numeric" autocomplete="off" name="' + name + '" value="' +
      (value ? CC.angka(value) : '') + '" ' + (attrs || '') + ' data-money></div>';
  };
  UI.bindMoney = function (el) {
    UI.$$('[data-money]', el).forEach(function (inp) {
      inp.addEventListener('input', function () {
        var digits = inp.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
        inp.value = digits ? CC.angka(Number(digits)) : '';
      });
      inp.addEventListener('focus', function () { setTimeout(function () { inp.select(); }, 0); });
    });
  };
  UI.moneyVal = function (inp) { return Number(String(inp.value || '').replace(/\D/g, '')) || 0; };

  // ---------- chart ----------
  var charts = {};
  UI.chart = function (canvas, config) {
    if (!root.Chart) { canvas.parentNode.innerHTML = '<div class="empty small">Grafik tidak dapat dimuat (offline).</div>'; return null; }
    if (charts[canvas.id]) charts[canvas.id].destroy();
    config.options = config.options || {};
    var o = config.options;
    o.responsive = true; o.maintainAspectRatio = false;
    o.plugins = o.plugins || {};
    o.plugins.legend = o.plugins.legend || { display: false };
    o.plugins.tooltip = o.plugins.tooltip || {};
    o.plugins.tooltip.callbacks = o.plugins.tooltip.callbacks || {
      label: function (c) {
        var v = c.parsed && typeof c.parsed === 'object' ? (c.parsed.y != null ? c.parsed.y : c.parsed) : c.parsed;
        return (c.dataset.label ? c.dataset.label + ': ' : '') + (config._money === false ? CC.angka(v) : CC.rupiah(v));
      }
    };
    if (config.type !== 'doughnut') {
      o.scales = o.scales || {};
      o.scales.x = Object.assign({ grid: { display: false }, ticks: { color: '#8a7b6e', maxRotation: 0, autoSkip: true } }, o.scales.x || {});
      o.scales.y = Object.assign({ grid: { color: '#f3eadf' }, border: { display: false }, ticks: { color: '#8a7b6e',
        callback: function (v) { return config._money === false ? v : UI.short(v); } } }, o.scales.y || {});
    }
    charts[canvas.id] = new root.Chart(canvas, config);
    return charts[canvas.id];
  };
  UI.short = function (v) {
    var a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',') + ' jt';
    if (a >= 1e3) return s + Math.round(a / 1e3) + ' rb';
    return s + a;
  };
  UI.COLORS = { brand: '#f08a24', brandSoft: 'rgba(240,138,36,.15)', green: '#2e9e5b', red: '#d64545', ink: '#2b2118',
    metode: { CASH: '#8a5a2b', QRIS: '#7a5af8', GRAB: '#00b14f', SHOPEE: '#ee4d2d', GOFOOD: '#e0a800' } };

  /** Muat modul Excel (SheetJS) hanya saat dibutuhkan, karena ukurannya besar. */
  var xlsxP = null;
  UI.needXlsx = function () {
    if (root.XLSX) return Promise.resolve(root.XLSX);
    if (!xlsxP) {
      xlsxP = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'js/vendor/xlsx.full.min.js';
        s.onload = function () { resolve(root.XLSX); };
        s.onerror = function () { xlsxP = null; reject(new Error('Modul Excel gagal dimuat. Periksa koneksi lalu coba lagi.')); };
        document.head.appendChild(s);
      });
    }
    return xlsxP;
  };

  /**
   * Tampilkan semua input tanggal sebagai DD/MM/YYYY (dan bulan sebagai "Bulan YYYY"), apa pun bahasa browser.
   * Input asli tetap dipakai (transparan di atas label) sehingga pemilih tanggal bawaan HP tetap muncul.
   */
  function enhance(inp) {
    if (inp.dataset.enh) return;
    inp.dataset.enh = '1';
    var wrap = document.createElement('div');
    wrap.className = 'dateinp';
    inp.parentNode.insertBefore(wrap, inp);
    var face = document.createElement('div');
    face.className = 'input num';
    wrap.appendChild(face);
    wrap.appendChild(inp);
    function paint() {
      var v = inp.value;
      face.textContent = !v ? (inp.type === 'month' ? 'Pilih bulan' : 'DD/MM/YYYY') : (inp.type === 'month' ? CC.bulanLabel(v) : CC.tgl(v));
      face.classList.toggle('muted', !v);
    }
    inp.addEventListener('change', paint);
    inp.addEventListener('input', paint);
    inp.addEventListener('click', function () { try { if (inp.showPicker) inp.showPicker(); } catch (e) { /* abaikan */ } });
    paint();
  }
  UI.enhanceDates = function (el) { UI.$$('input[type=date],input[type=month]', el).forEach(enhance); };
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    new MutationObserver(function () { UI.enhanceDates(document); }).observe(document.documentElement, { childList: true, subtree: true });
  }

  root.UI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
