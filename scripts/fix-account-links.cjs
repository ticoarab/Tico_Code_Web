// scripts/fix-account-links.cjs
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const files = fs.readdirSync(PUBLIC_DIR).filter(f => f.endsWith('.html'));

const replacements = [
  [/\/account\/subscription/g, '/subscription'],
];

let fixed = 0;
const log = [];

for (const file of files) {
  const filePath = path.join(PUBLIC_DIR, file);
  let content = fs.readFileSync(filePath, 'utf8');
  const original = content;
  for (const [pattern, replacement] of replacements) {
    content = content.replace(pattern, replacement);
  }
  if (content !== original) {
    fs.writeFileSync(filePath, content, 'utf8');
    log.push('  ✅ ' + file);
    fixed++;
  }
}

console.log('\n📊 الملفات المُصحَّحة (' + fixed + '):');
log.forEach(l => console.log(l));