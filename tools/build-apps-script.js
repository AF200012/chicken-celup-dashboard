/* Salin modul bersama ke folder apps-script/ agar backend memakai rumus yang sama dengan frontend.
   Jalankan: node tools/build-apps-script.js */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = [['js/calc.js', 'Calc.gs'], ['js/service.js', 'Service.gs'], ['js/importer.js', 'Importer.gs']];
for (const [src, dst] of files) {
  const body = fs.readFileSync(path.join(root, src), 'utf8');
  fs.writeFileSync(path.join(root, 'apps-script', dst),
    '// FILE INI DIBUAT OTOMATIS dari ' + src + ' (node tools/build-apps-script.js). Jangan diedit langsung.\n' + body);
  console.log(src, '->', 'apps-script/' + dst);
}
