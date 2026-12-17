// scripts/strip-transactions.cjs
// D1 rejects SQL BEGIN TRANSACTION / COMMIT — strip them from seed files.
const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, '..', 'migration-out');
const files = fs.readdirSync(OUT_DIR).filter(f =>
  f.endsWith('.sql') && f !== '00-cleanup.sql'
);

let fixed = 0;
for (const file of files) {
  const p = path.join(OUT_DIR, file);
  let content = fs.readFileSync(p, 'utf8');
  const before = content.length;

  // Remove standalone BEGIN TRANSACTION; / COMMIT; lines (any casing)
  content = content.replace(/^[ \t]*BEGIN[ \t]+TRANSACTION[ \t]*;[ \t]*\r?\n?/gim, '');
  content = content.replace(/^[ \t]*COMMIT[ \t]*;[ \t]*\r?\n?/gim, '');

  if (content.length !== before) {
    fs.writeFileSync(p, content, 'utf8');
    console.log('  ✅ ' + file + '  (−' + (before - content.length) + ' chars)');
    fixed++;
  } else {
    console.log('  ⏭  ' + file + '  (unchanged)');
  }
}
console.log('\n✅ Done. Modified: ' + fixed + ' file(s)\n');