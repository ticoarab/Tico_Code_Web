// scripts/fix-assets.cjs
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const files = fs.readdirSync(PUBLIC_DIR).filter(f => f.endsWith('.html'));

const replacements = [
  [/\/Assets\//g, '/assets/'],
  [/(src|href)=(["'])Assets\//g, '$1=$2/assets/'],
  [/\/api\/check-session\.php/g, '/api/check-session'],
  [/\/api\/get-stats\.php/g, '/api/get-stats'],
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
if (fixed === 0) console.log('  (لا شيء — الجميع سليم)');
console.log('\n');