/* Uji perhitungan & logika server. Jalankan: node tests/run.js [path-rekap.json] */
const assert = require('assert');
const path = require('path');
const CC = global.CC = require('../js/calc.js');
const { Service } = require('../js/service.js');
const MemStore = require('../js/memstore.js');
const Importer = require('../js/importer.js');

let pass = 0;
function t(name, fn) { try { fn(); pass++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n     ', e.message); process.exitCode = 1; } }
function svc(today) {
  const s = new Service(new MemStore(), { today: () => today || '2026-12-20' });
  s.seed({ products: Importer.MASTER_AWAL, pekerja: 'Pekerja 1' });
  return s;
}
const pid = (s, kode) => s.products().find(p => p.kode === kode).id;

// ---------- calc ----------
t('format rupiah & tanggal', () => {
  assert.strictEqual(CC.rupiah(1000000), 'Rp1.000.000');
  assert.strictEqual(CC.rupiah(-4500.4), '-Rp4.500');
  assert.strictEqual(CC.tgl('2026-12-05'), '05/12/2026');
  assert.strictEqual(CC.parseTgl('5/12/2026'), '2026-12-05');
  assert.strictEqual(CC.parseTgl('31/02/2026'), null);
  assert.strictEqual(CC.dayName('2026-12-20'), 'Minggu');
});
t('minggu Senin–Minggu', () => {
  assert.deepStrictEqual(CC.weekRange('2026-12-20'), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepStrictEqual(CC.weekRange('2026-12-14'), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepStrictEqual(CC.weekRange('2027-01-01'), { from: '2026-12-28', to: '2027-01-03' });
});
t('omzet/HPP/margin harian', () => {
  const d = { items: [{ pcs: 3, harga_jual: 16000, hpp: 9766 }, { pcs: 2, harga_jual: 8000, hpp: 5425 }],
    payments: { CASH: 40000, GRAB: 18000 } };
  const r = CC.dayTotals(d);
  assert.strictEqual(r.items, 5); assert.strictEqual(r.omzet, 64000);
  assert.strictEqual(r.hpp, 3 * 9766 + 2 * 5425); assert.strictEqual(r.margin, 64000 - r.hpp);
  assert.strictEqual(r.penerimaan, 58000); assert.strictEqual(r.selisih, -6000);
});
t('sewa: sebulan penuh tepat 800rb, mingguan proporsional', () => {
  assert.strictEqual(CC.rentExpense('2026-12-01', '2026-12-31', [], 800000), 800000);
  assert.strictEqual(CC.rentExpense('2026-11-01', '2026-11-30', [], 800000), 800000);
  assert.ok(Math.abs(CC.rentExpense('2026-12-14', '2026-12-20', [], 800000) - 800000 * 7 / 31) < 1e-6);
  // minggu lintas bulan
  const w = CC.rentExpense('2026-11-30', '2026-12-06', [], 800000);
  assert.ok(Math.abs(w - (800000 / 30 + 800000 * 6 / 31)) < 1e-6);
  // satu tahun = 12 × sewa
  assert.ok(Math.abs(CC.rentExpense('2026-01-01', '2026-12-31', [], 800000) - 9600000) < 1e-6);
});
t('periode gaji 1–14 dan 15–akhir', () => {
  const p = CC.payrollPeriods('2026-02');
  assert.strictEqual(p[0].to, '2026-02-14'); assert.strictEqual(p[1].from, '2026-02-15'); assert.strictEqual(p[1].to, '2026-02-28');
  assert.strictEqual(CC.payrollPeriodOf('2026-12-14').periode, 'P1');
  assert.strictEqual(CC.payrollPeriodOf('2026-12-31').periode, 'P2');
});
t('pengingat sewa', () => {
  const r = { jatuh_tempo: '2026-12-10', status: 'BELUM' };
  assert.strictEqual(CC.rentStatus(r, '2026-12-06', 3), 'BELUM');
  assert.strictEqual(CC.rentStatus(r, '2026-12-07', 3), 'MENDEKATI');
  assert.strictEqual(CC.rentStatus(r, '2026-12-10', 3), 'HARI_INI');
  assert.strictEqual(CC.rentStatus(r, '2026-12-11', 3), 'TERLAMBAT');
  assert.strictEqual(CC.rentStatus({ jatuh_tempo: '2026-12-10', status: 'LUNAS' }, '2026-12-20'), 'LUNAS');
});

// ---------- service ----------
t('simpan harian, cegah duplikasi, harga lama tidak berubah', () => {
  const s = svc();
  s.saveDay({ mode: 'baru', day: { tanggal: '2026-12-01', status: 'BUKA', items: [{ produk_id: pid(s, 'CC-N'), pcs: 10 }], payments: { CASH: 160000 } } });
  assert.throws(() => s.saveDay({ mode: 'baru', day: { tanggal: '2026-12-01', status: 'BUKA', items: [], payments: {} } }), /sudah punya data/);
  // ubah harga master
  const p = s.products().find(x => x.kode === 'CC-N');
  s.saveProduct({ product: Object.assign({}, p, { harga_jual: 17000 }) });
  assert.strictEqual(CC.dayTotals(s.getDay({ tanggal: '2026-12-01' })).omzet, 160000);
  // edit tanggal lama: baris yang sudah ada tetap pakai harga lama
  s.saveDay({ mode: 'edit', day: { tanggal: '2026-12-01', status: 'BUKA', items: [{ produk_id: p.id, pcs: 11 }], payments: { CASH: 176000 } } });
  assert.strictEqual(CC.dayTotals(s.getDay({ tanggal: '2026-12-01' })).omzet, 176000);
  // tanggal baru memakai harga baru
  s.saveDay({ mode: 'baru', day: { tanggal: '2026-12-02', status: 'BUKA', items: [{ produk_id: p.id, pcs: 1 }], payments: {} } });
  assert.strictEqual(CC.dayTotals(s.getDay({ tanggal: '2026-12-02' })).omzet, 17000);
  assert.strictEqual(s.store.all('Transaksi_Harian').length, 2);
  assert.strictEqual(s.store.all('Detail_Penjualan').length, 2);
});
t('validasi server', () => {
  const s = svc();
  assert.throws(() => s.saveDay({ day: { tanggal: '2026-13-01', items: [] } }), /Tanggal/);
  assert.throws(() => s.saveDay({ day: { tanggal: '2026-12-25', items: [] } }), /melebihi/);
  assert.throws(() => s.saveDay({ day: { tanggal: '2026-12-01', items: [{ produk_id: pid(s, 'CC'), pcs: -1 }] } }), /negatif|kurang/);
  assert.throws(() => s.saveDay({ day: { tanggal: '2026-12-01', items: [{ produk_id: pid(s, 'CC'), pcs: 1.5 }] } }), /bulat/);
  assert.throws(() => s.saveDay({ day: { tanggal: '2026-12-01', status: 'TUTUP', items: [{ produk_id: pid(s, 'CC'), pcs: 1 }] } }), /TUTUP/);
  assert.throws(() => s.saveExpense({ expense: { tanggal: '2026-12-01', kategori: 'HPP', nominal: 1 } }), /Kategori/);
  assert.throws(() => s.saveExpense({ expense: { tanggal: '2026-12-01', kategori: 'Operasional', nominal: 50000, catatan: 'beli bahan baku' } }), /HPP/);
  assert.throws(() => s.saveExpense({ expense: { tanggal: '2026-12-01', kategori: 'Operasional', nominal: 800000, catatan: 'bayar sewa' } }), /sewa/i);
});
t('toko tutup tetap bisa catat pengeluaran; banyak pengeluaran per tanggal; hapus lunak', () => {
  const s = svc();
  s.saveDay({ day: { tanggal: '2026-12-04', status: 'TUTUP', items: [], payments: {} } });
  const a = s.saveExpense({ expense: { tanggal: '2026-12-04', kategori: 'Operasional', nominal: 25000, catatan: 'Gas' } });
  s.saveExpense({ expense: { tanggal: '2026-12-04', kategori: 'Lain-lain', nominal: 10000, catatan: 'Parkir' } });
  assert.strictEqual(s.listExpenses({ from: '2026-12-04', to: '2026-12-04' }).length, 2);
  s.deleteExpense({ id: a.id });
  assert.strictEqual(s.listExpenses({ from: '2026-12-01', to: '2026-12-31' }).length, 1);
  assert.ok(s.listLog({}).some(l => l.aksi === 'HAPUS'));
});
t('gaji: beban per kehadiran, status bayar, kehadiran terkunci setelah dibayar', () => {
  const s = svc();
  const w = s.workers()[0];
  ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05'].forEach(d => s.setAttendance({ pekerja_id: w.id, tanggal: d, status: 'MASUK' }));
  s.setAttendance({ pekerja_id: w.id, tanggal: '2026-12-04', status: 'TIDAK' });
  s.setAttendance({ pekerja_id: w.id, tanggal: '2026-12-15', status: 'MASUK' });
  let m = s.payrollMonth({ bulan: '2026-12' });
  const p1 = m.periods.find(p => p.periode === 'P1');
  assert.strictEqual(p1.hari_kerja, 4); assert.strictEqual(p1.total_upah, 340000);
  assert.strictEqual(p1.status, 'BELUM DIBAYAR'); assert.strictEqual(p1.terlambat, true);
  s.payPayroll({ id: p1.id, tgl_bayar: '2026-12-15' });
  assert.throws(() => s.setAttendance({ pekerja_id: w.id, tanggal: '2026-12-06', status: 'MASUK' }), /sudah dibayar/);
  m = s.payrollMonth({ bulan: '2026-12' });
  assert.strictEqual(m.periods.find(p => p.periode === 'P1').status, 'DIBAYAR');
  // laba-rugi vs arus kas
  const data = s.reportData({ from: '2026-12-01', to: '2026-12-14' });
  const sum = CC.summarize(data, '2026-12-01', '2026-12-14');
  assert.strictEqual(sum.bebanUpah, 340000); assert.strictEqual(sum.kas.keluarUpah, 0); // dibayar 15 Des
  const sum2 = CC.summarize(s.reportData({ from: '2026-12-15', to: '2026-12-31' }), '2026-12-15', '2026-12-31');
  assert.strictEqual(sum2.bebanUpah, 85000); assert.strictEqual(sum2.kas.keluarUpah, 340000);
});
t('sewa tidak bisa dicatat lunas dua kali; satu kali per bulan', () => {
  const s = svc();
  s.payRent({ bulan: '2026-12', tgl_bayar: '2026-12-09' });
  assert.throws(() => s.payRent({ bulan: '2026-12', tgl_bayar: '2026-12-10' }), /sudah tercatat LUNAS/);
  assert.strictEqual(s.store.all('Pembayaran_Sewa').length, 1);
  const r = s.rents({ from: '2026-11', to: '2026-12' });
  assert.strictEqual(r[0].status, 'LUNAS'); assert.strictEqual(r[1].pengingat, 'TERLAMBAT');
  const sum = CC.summarize(s.reportData({ from: '2026-12-01', to: '2026-12-31' }), '2026-12-01', '2026-12-31');
  assert.strictEqual(sum.bebanSewa, 800000); assert.strictEqual(sum.kas.keluarSewa, 800000);
});

// ---------- impor historis ----------
const rekap = process.argv[2];
if (rekap) {
  t('impor Excel historis: total cocok dengan audit', () => {
    const s = svc();
    const parsed = Importer.parseRekapHarian(require(path.resolve(rekap)), { abaikanTanggalSetelah: '2026-12-20' });
    const res = s.importHistory({ payload: parsed.payload });
    assert.strictEqual(res.hari, 84);
    const exp = { '2026-08': [17, 722, 7796000, 2832444], '2026-09': [23, 728, 9098000, 3333369],
      '2026-10': [24, 737, 9325000, 3440823], '2026-11': [18, 496, 6171000, 2264342] };
    Object.keys(exp).forEach(ym => {
      const r = CC.monthRange(ym);
      const sm = CC.summarize(s.reportData(r), r.from, r.to);
      const e = exp[ym];
      assert.strictEqual(sm.hariBuka, e[0], ym + ' hari buka');
      assert.strictEqual(sm.items, e[1], ym + ' item');
      assert.strictEqual(sm.omzet, e[2], ym + ' omzet');
      // margin dari HPP yang dibulatkan ke rupiah: selisih kecil dari Excel diperbolehkan (< Rp1 per item)
      assert.ok(Math.abs(sm.margin - e[3]) < e[1], ym + ' margin ' + sm.margin);
      assert.strictEqual(sm.bebanSewa, 800000, ym + ' sewa');
      console.log('     ', ym, 'buka', sm.hariBuka, 'item', sm.items, 'omzet', CC.rupiah(sm.omzet), 'margin', CC.rupiah(sm.margin),
        'upah', CC.rupiah(sm.bebanUpah), 'laba', CC.rupiah(sm.labaOperasional), 'terima', CC.rupiah(sm.penerimaan));
    });
    // impor ulang tidak menggandakan
    const again = s.importHistory({ payload: parsed.payload });
    assert.strictEqual(again.hari, 0); assert.strictEqual(again.pengeluaran, 0);
    assert.strictEqual(s.store.all('Transaksi_Harian').length, 84);
  });
}
t('perkiraan laba harian: margin − upah − sewa ÷ hari kerja terjadwal', () => {
  assert.strictEqual(CC.hariJadwalBuka('2026-12', ['Jumat', 'Minggu']), 23);
  assert.strictEqual(CC.hariJadwalBuka('2026-02', ['Jumat', 'Minggu']), 20);
  const st = { sewa_bulanan: 800000, upah_harian: 85000, hari_libur: 'Jumat,Minggu', sewa_mulai: '2026-08' };
  const e = CC.estimasiLaba({ tanggal: '2026-12-19', items: [{ pcs: 30, harga_jual: 16000, hpp: 9000 }] }, { settings: st });
  assert.strictEqual(e.margin, 210000); assert.strictEqual(e.sewa, 34783); assert.strictEqual(e.laba, 210000 - 85000 - 34783);
  const p = CC.estimasiLabaPeriode({ settings: st, days: [
    { tanggal: '2026-12-18', status: 'TUTUP', items: [] },
    { tanggal: '2026-12-19', status: 'BUKA', items: [{ pcs: 10, harga_jual: 10000, hpp: 5000 }] }] }, '2026-12-01', '2026-12-31', { upah: 85000 });
  assert.strictEqual(p.total.hari, 1); assert.strictEqual(p.list[0].laba, 50000 - 85000 - 34783);
});
console.log(pass + ' uji lulus');
