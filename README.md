# Chicken Celup – Business Dashboard

Aplikasi pencatatan penjualan harian, pengeluaran, penggajian, sewa, dan laporan untuk usaha Chicken Celup.

- **Frontend:** PWA statis (HTML/CSS/JavaScript + Chart.js), di-host di GitHub Pages.
- **Backend:** Google Apps Script Web App (folder `apps-script/`, menyusul).
- **Database:** Google Sheets privat milik owner.

Repository ini **tidak berisi data usaha, password, atau kunci API**. Semua data hanya ada di Google Sheets owner dan
hanya bisa dibaca setelah login.

## Mode demo
Selama `js/config.js` → `apiUrl` masih kosong, aplikasi berjalan dalam mode demo: logika yang sama berjalan di browser
dan data disimpan di perangkat itu saja (localStorage). Cocok untuk mencoba tampilan dan impor Excel.

## Struktur
| File | Isi |
| --- | --- |
| `js/calc.js` | Semua rumus keuangan (omzet, HPP, margin, laba, sewa proporsional, periode gaji, arus kas) |
| `js/service.js` | Validasi & penyimpanan (dipakai juga oleh Apps Script) |
| `js/importer.js` | Impor sheet "Rekap Harian" dari Catatan keuangan.xlsx + master produk awal |
| `js/views-*.js` | Halaman aplikasi |
| `tests/run.js` | Uji perhitungan: `node tests/run.js [rekap.json]` |

## Pustaka pihak ketiga
`js/vendor/`: Chart.js 4.4.6 (MIT) dan SheetJS xlsx 0.18.5 (Apache-2.0), disimpan lokal agar aplikasi tetap jalan offline.
