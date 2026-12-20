/* Penyimpanan di memori/localStorage dengan antarmuka yang sama seperti SheetStore di Apps Script. */
(function (root) {
  'use strict';
  function MemStore(data, persist) {
    this.data = data || {};
    this.persist = persist || null;
  }
  MemStore.prototype._t = function (t) { return this.data[t] || (this.data[t] = []); };
  MemStore.prototype.all = function (t) { return this._t(t).map(function (r) { return Object.assign({}, r); }); };
  MemStore.prototype.insert = function (t, row) { this._t(t).push(Object.assign({}, row)); this._save(); };
  MemStore.prototype.update = function (t, row) {
    var a = this._t(t);
    for (var i = 0; i < a.length; i++) if (a[i].id === row.id) { a[i] = Object.assign({}, row); this._save(); return; }
    throw new Error('Baris ' + row.id + ' tidak ditemukan di ' + t);
  };
  MemStore.prototype.remove = function (t, id) {
    this.data[t] = this._t(t).filter(function (r) { return r.id !== id; }); this._save();
  };
  MemStore.prototype._save = function () { if (this.persist) this.persist(this.data); };
  if (typeof module !== 'undefined' && module.exports) module.exports = MemStore;
  root.CCMemStore = MemStore;
})(typeof globalThis !== 'undefined' ? globalThis : this);
