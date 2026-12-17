// scripts/migrate-mysql-to-d1.cjs
// Parses MySQL dump → generates D1-compatible SQL seed files.
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'if0_40804955_ticocoda.sql');
const OUT_DIR = path.join(__dirname, '..', 'migration-out');
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

console.log('📖 Reading MySQL dump...');
let sql = fs.readFileSync(SRC, 'utf8');
console.log('   Size:', sql.length, 'chars');

// ---------- Utilities ----------
function parseValue(v) {
  v = v.trim();
  if (v === '' || v === 'NULL') return null;
  if (/^-?\d+$/.test(v)) return parseInt(v, 10);
  if (/^-?\d*\.\d+$/.test(v)) return parseFloat(v);
  return v;
}

function extractRows(sql, tableName) {
  const headerMarker = `INSERT INTO \`${tableName}\``;
  const rows = [];
  const columns = [];
  let searchFrom = 0;

  while (true) {
    const insIdx = sql.indexOf(headerMarker, searchFrom);
    if (insIdx === -1) break;

    const valuesIdx = sql.indexOf(' VALUES', insIdx);
    if (valuesIdx === -1) break;

    // Extract column list
    const colsOpen = sql.indexOf('(', insIdx);
    const colsClose = sql.indexOf(')', colsOpen);
    const colsStr = sql.substring(colsOpen + 1, colsClose);
    const theseCols = colsStr.split(',').map(c => c.trim().replace(/`/g, ''));
    if (columns.length === 0) columns.push(...theseCols);

    // Walk through VALUES parsing rows at depth 0
    let i = valuesIdx + 7; // skip " VALUES"
    let inString = false;
    let depth = 0;
    let rowStart = -1;

    while (i < sql.length) {
      const ch = sql[i];
      if (inString) {
        if (ch === '\\') { i += 2; continue; }
        if (ch === "'") { inString = false; }
        i++;
        continue;
      }
      if (ch === "'") { inString = true; i++; continue; }
      if (ch === '(') {
        depth++;
        if (depth === 1) rowStart = i + 1;
      } else if (ch === ')') {
        depth--;
        if (depth === 0 && rowStart !== -1) {
          const rowStr = sql.substring(rowStart, i);
          rows.push(parseRowValues(rowStr));
          rowStart = -1;
        }
      } else if (ch === ';' && depth === 0) {
        break;
      }
      i++;
    }

    searchFrom = i + 1;
  }

  return { columns, rows };
}

function parseRowValues(str) {
  const values = [];
  let i = 0;
  let inString = false;
  let current = '';

  while (i < str.length) {
    const ch = str[i];
    if (inString) {
      if (ch === '\\') {
        const next = str[i + 1];
        if (next === 'n') current += '\n';
        else if (next === 'r') current += '\r';
        else if (next === 't') current += '\t';
        else if (next === '0') current += '\0';
        else if (next === 'Z') current += '\x1a';
        else if (next === '\\') current += '\\';
        else if (next === "'") current += "'";
        else if (next === '"') current += '"';
        else current += next;
        i += 2;
        continue;
      }
      if (ch === "'" && str[i + 1] === "'") {
        current += "'";
        i += 2;
        continue;
      }
      if (ch === "'") { inString = false; i++; continue; }
      current += ch;
      i++;
      continue;
    }
    if (ch === "'") { inString = true; i++; continue; }
    if (ch === ',') {
      values.push(parseValue(current));
      current = '';
      i++;
      continue;
    }
    current += ch;
    i++;
  }
  if (current.trim() !== '') values.push(parseValue(current));
  return values;
}

function esc(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  // SQLite: escape single quotes by doubling, keep real newlines as-is
  return "'" + String(v).replace(/'/g, "''") + "'";
}

function rowToInsert(table, cols, vals) {
  return `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${vals.join(', ')});`;
}

function writeFileSafe(name, content) {
  const p = path.join(OUT_DIR, name);
  fs.writeFileSync(p, content, 'utf8');
  console.log('   ✅', name, '-', (content.length / 1024).toFixed(1), 'KB');
}

// ============================================================
// 1) USERS
// ============================================================
console.log('\n👥 Extracting users...');
const users = extractRows(sql, 'users');
console.log('   Found:', users.rows.length, 'users');

const userIdx = {};
users.columns.forEach((c, i) => { userIdx[c] = i; });

const userOut = [];
userOut.push('-- Auto-generated users seed');
userOut.push('BEGIN TRANSACTION;');
userOut.push('DELETE FROM users;');

for (const row of users.rows) {
  const g = (name) => (userIdx[name] !== undefined ? row[userIdx[name]] : null);
  const cols = [
    'id', 'username', 'email', 'password_hash', 'is_admin',
    'oauth_provider', 'oauth_id',
    'last_login_at', 'last_login_ip', 'last_user_agent',
    'last_activity', 'last_activity_at',
    'last_ip', 'last_country', 'last_device', 'last_browser', 'last_os',
    'login_count', 'email_verified', 'created_at', 'updated_at'
  ];
  const vals = [
    g('id'),
    g('username'),
    (g('email') || '').toLowerCase(),
    g('password'),
    g('is_admin') || 0,
    g('oauth_provider'),
    g('oauth_id'),
    g('last_login_at'),
    g('last_login_ip'),
    g('last_user_agent'),
    g('last_activity'),
    g('last_activity_at'),
    g('last_ip'),
    g('last_country'),
    g('last_device'),
    g('last_browser'),
    g('last_os'),
    g('login_count') || 0,
    g('email_verified') || 0,
    g('created_at'),
    g('last_activity') || g('created_at')
  ];
  userOut.push(rowToInsert('users', cols, vals.map(esc)));
}

userOut.push('COMMIT;');
writeFileSafe('seed-01-users.sql', userOut.join('\n'));

// ============================================================
// 2) SUBSCRIPTIONS
// ============================================================
console.log('\n💳 Extracting subscriptions...');
const subs = extractRows(sql, 'subscriptions');
console.log('   Found:', subs.rows.length, 'subscriptions');
const subIdx = {};
subs.columns.forEach((c, i) => { subIdx[c] = i; });

const subOut = [];
subOut.push('-- Auto-generated subscriptions seed');
subOut.push('BEGIN TRANSACTION;');
subOut.push('DELETE FROM subscriptions;');
for (const row of subs.rows) {
  const g = (n) => (subIdx[n] !== undefined ? row[subIdx[n]] : null);
  const cols = ['id', 'user_id', 'plan', 'billing', 'status', 'started_at',
    'last_payment_at', 'next_payment_at', 'cancelled_at', 'created_at', 'updated_at'];
  const vals = [
    g('id'), g('user_id'), g('plan') || 'free', g('billing'),
    g('status') || 'active', g('started_at'),
    g('last_payment_at'), g('next_payment_at'), g('cancelled_at'),
    g('created_at'), g('updated_at')
  ];
  subOut.push(rowToInsert('subscriptions', cols, vals.map(esc)));
}
subOut.push('COMMIT;');
writeFileSafe('seed-02-subscriptions.sql', subOut.join('\n'));

// ============================================================
// 3) PROJECTS
// ============================================================
console.log('\n📁 Extracting projects...');
const projs = extractRows(sql, 'projects');
console.log('   Found:', projs.rows.length, 'projects');
const prjIdx = {};
projs.columns.forEach((c, i) => { prjIdx[c] = i; });

const prjOut = [];
prjOut.push('-- Auto-generated projects seed');
prjOut.push('BEGIN TRANSACTION;');
prjOut.push('DELETE FROM project_files;');
prjOut.push('DELETE FROM project_stats;');
prjOut.push('DELETE FROM projects;');
for (const row of projs.rows) {
  const g = (n) => (prjIdx[n] !== undefined ? row[prjIdx[n]] : null);
  const cols = ['id', 'project_name', 'project_description', 'project_identifier',
    'owner', 'created_at', 'updated_at', 'last_opened_at', 'last_saved_at',
    'last_exported_at', 'last_export_type'];
  const vals = [
    g('id'), g('project_name'), g('project_description'), g('project_identifier'),
    g('owner'), g('created_at'), g('updated_at'), g('last_opened_at'),
    g('last_saved_at'), g('last_exported_at'), g('last_export_type')
  ];
  prjOut.push(rowToInsert('projects', cols, vals.map(esc)));
}
prjOut.push('COMMIT;');
writeFileSafe('seed-03-projects.sql', prjOut.join('\n'));

// ============================================================
// 4) PROJECT FILES (largest table)
// ============================================================
console.log('\n📄 Extracting project_files (this may take a moment)...');
const files = extractRows(sql, 'project_files');
console.log('   Found:', files.rows.length, 'files');
const fIdx = {};
files.columns.forEach((c, i) => { fIdx[c] = i; });

const fOut = [];
fOut.push('-- Auto-generated project_files seed');
fOut.push('BEGIN TRANSACTION;');
fOut.push('DELETE FROM project_files;');
for (const row of files.rows) {
  const g = (n) => (fIdx[n] !== undefined ? row[fIdx[n]] : null);
  const cols = ['id', 'project_id', 'file_name', 'file_content', 'created_at', 'updated_at'];
  const vals = [
    g('id'), g('project_id'), g('file_name'), g('file_content') || '',
    g('updated_at'), g('updated_at')
  ];
  fOut.push(rowToInsert('project_files', cols, vals.map(esc)));
}
fOut.push('COMMIT;');
writeFileSafe('seed-04-project-files.sql', fOut.join('\n'));

// ============================================================
// 5) PREFERENCES
// ============================================================
console.log('\n⚙️ Extracting preferences...');
const prefs = extractRows(sql, 'preferences');
console.log('   Found:', prefs.rows.length, 'preferences');
const prefIdx = {};
prefs.columns.forEach((c, i) => { prefIdx[c] = i; });

const prefOut = [];
prefOut.push('-- Auto-generated preferences seed');
prefOut.push('BEGIN TRANSACTION;');
prefOut.push('DELETE FROM preferences;');
for (const row of prefs.rows) {
  const g = (n) => (prefIdx[n] !== undefined ? row[prefIdx[n]] : null);
  const cols = ['id', 'username', 'preferences', 'created_at', 'updated_at'];
  const vals = [g('id'), g('username'), g('preferences'), g('created_at'), g('updated_at')];
  prefOut.push(rowToInsert('preferences', cols, vals.map(esc)));
}
prefOut.push('COMMIT;');
writeFileSafe('seed-05-preferences.sql', prefOut.join('\n'));

// ============================================================
// 6) CONTACT MESSAGES
// ============================================================
console.log('\n📬 Extracting contact_messages...');
const cm = extractRows(sql, 'contact_messages');
console.log('   Found:', cm.rows.length, 'messages');
const cmIdx = {};
cm.columns.forEach((c, i) => { cmIdx[c] = i; });

const cmOut = [];
cmOut.push('-- Auto-generated contact_messages seed');
cmOut.push('BEGIN TRANSACTION;');
cmOut.push('DELETE FROM contact_messages;');
for (const row of cm.rows) {
  const g = (n) => (cmIdx[n] !== undefined ? row[cmIdx[n]] : null);
  const cols = ['id', 'source', 'full_name', 'email', 'phone', 'subject',
    'message', 'ip_address', 'user_agent', 'status', 'email_sent',
    'resend_id', 'error_message', 'created_at'];
  const vals = [
    g('id'), g('source') || 'platform', g('full_name'), g('email'),
    g('phone'), g('subject'), g('message'), g('ip_address'),
    g('user_agent'), g('status') || 'new', g('email_sent') || 0,
    g('resend_id'), g('error_message'), g('created_at')
  ];
  cmOut.push(rowToInsert('contact_messages', cols, vals.map(esc)));
}
cmOut.push('COMMIT;');
writeFileSafe('seed-06-contact-messages.sql', cmOut.join('\n'));

console.log('\n🎉 All migration files generated in:', OUT_DIR);
console.log('\n📋 Next steps:');
console.log('   1. Run each on D1 (see instructions in chat)');
console.log('   2. Verify counts');