// scripts/add-pwa-links.cjs
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const files = fs.readdirSync(PUBLIC_DIR).filter(f => f.endsWith('.html'));

const MANIFEST_TAG = '<link rel="manifest" href="/manifest.json" />';
const PWA_SCRIPT_TAG = '<script src="/assets/js/pwa.js" defer></script>';

let modified = 0;
const log = [];

for (const file of files) {
  const filePath = path.join(PUBLIC_DIR, file);
  let content = fs.readFileSync(filePath, 'utf8');
  let touched = false;

  if (!/rel=["']manifest["']/i.test(content)) {
    if (/<\/head>/i.test(content)) {
      content = content.replace(/<\/head>/i, '  ' + MANIFEST_TAG + '\n</head>');
      touched = true;
    }
  }

  if (!/assets\/js\/pwa\.js/i.test(content)) {
    if (/<\/body>/i.test(content)) {
      content = content.replace(/<\/body>/i, '  ' + PWA_SCRIPT_TAG + '\n</body>');
      touched = true;
    }
  }

  if (touched) {
    fs.writeFileSync(filePath, content, 'utf8');
    log.push('  ✅ ' + file);
    modified++;
  }
}

console.log('\n📊 الملفات المعدّلة (' + modified + '):');
log.forEach(l => console.log(l));
console.log('\n');