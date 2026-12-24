import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, verifyPassword, hashPassword, upsertUser } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const SESSION_DAYS = 30;
const COOKIE = 'sid';

// ---------- First-run admin seeding ----------
if (!db.prepare('SELECT COUNT(*) AS n FROM users').get().n) {
  const username = process.env.ADMIN_USERNAME || 'admin';
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    console.log('\n==================================================');
    console.log(' Admin user dibuat (simpan password ini!)');
    console.log(`   username: ${username}`);
    console.log(`   password: ${password}`);
    console.log('==================================================\n');
  }
  upsertUser(username, password);
}

const app = express();
app.set('trust proxy', 1); // needed behind nginx/caddy/cloudflare for secure cookies
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set({
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  next();
});

// ---------- Session helpers ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function setSessionCookie(req, res, token, maxAgeSec) {
  const parts = [
    `${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`,
  ];
  if (req.secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function loadUser(req) {
  const token = getCookie(req, COOKIE);
  if (!token) return null;
  return db.prepare(`
    SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), Date.now()) || null;
}

// Clean expired sessions periodically
const cleanup = () => db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
cleanup();
setInterval(cleanup, 60 * 60 * 1000).unref();

// ---------- Simple login rate limit (per IP) ----------
const attempts = new Map(); // ip -> { count, until }
function isBlocked(ip) {
  const a = attempts.get(ip);
  return a && a.count >= 10 && a.until > Date.now();
}
function recordFail(ip) {
  const a = attempts.get(ip);
  if (!a || a.until < Date.now()) attempts.set(ip, { count: 1, until: Date.now() + 15 * 60 * 1000 });
  else a.count++;
}

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// ---------- Public routes ----------
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  if (isBlocked(ip)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });

  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || ''));
  if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
    recordFail(ip);
    return res.status(401).json({ error: 'Username atau password salah.' });
  }
  attempts.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  const maxAge = SESSION_DAYS * 86400;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), user.id, Date.now() + maxAge * 1000);
  setSessionCookie(req, res, token, maxAge);
  res.json({ ok: true, username: user.username });
});

app.post('/api/logout', (req, res) => {
  const token = getCookie(req, COOKIE);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  setSessionCookie(req, res, '', 0);
  res.json({ ok: true });
});

const PUBLIC_FILES = new Set(['/login.html', '/logo-ip.png', '/favicon.ico']);
app.get([...PUBLIC_FILES], (req, res, next) => {
  if (req.path === '/login.html' && loadUser(req)) return res.redirect('/');
  next();
}, express.static(path.join(__dirname, 'public')));

// ---------- Auth wall (everything below requires login) ----------
app.use((req, res, next) => {
  if (PUBLIC_FILES.has(req.path)) return next();
  const user = loadUser(req);
  if (user) { req.user = user; return next(); }
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Unauthorized' });
  res.redirect('/login.html');
});

app.get('/api/me', (req, res) => res.json(req.user));

app.post('/api/password', (req, res) => {
  const { current, next: newPass } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(current || ''), user.password_hash))
    return res.status(400).json({ error: 'Password lama salah.' });
  if (!newPass || String(newPass).length < 8)
    return res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPass)), user.id);
  // keep current session, drop others
  const keep = sha256(getCookie(req, COOKIE));
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(user.id, keep);
  res.json({ ok: true });
});

// ---------- Invoices ----------
function computeTotal(d) {
  const sub = (d.items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
  const tax = Math.round(sub * (Number(d.taxRate) || 0) / 100);
  return sub + tax - (Number(d.discount) || 0);
}

// Invoice issuers (penerbit) & their number prefix
const ISSUERS = { sumopod: 'INV', ipang: 'IPG' };

function validate(d) {
  if (!d || typeof d !== 'object') return 'Data invoice tidak valid.';
  if (!ISSUERS[d.issuer]) return 'Penerbit invoice tidak valid.';
  if (!String(d.invNo || '').trim()) return 'Nomor invoice wajib diisi.';
  if (!Array.isArray(d.items)) return 'Item tidak valid.';
  return null;
}

const rowFrom = (d) => [
  d.issuer, String(d.invNo).trim(), d.invDate || null, d.dueDate || null, d.status || null,
  d.toName || null, computeTotal(d), JSON.stringify(d),
];

function getNextInvoiceNo(issuer) {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prefix = `${ISSUERS[issuer] || 'INV'}-${ym}-`;
  const existing = db.prepare(`SELECT invoice_no FROM invoices WHERE invoice_no LIKE ?`).all(prefix + '%');
  const used = new Set(existing.map((r) => r.invoice_no));
  let max = 0;
  for (const r of existing) {
    const suffix = r.invoice_no.slice(prefix.length);
    if (/^\d+$/.test(suffix)) max = Math.max(max, parseInt(suffix, 10));
  }
  let n = max + 1;
  let candidate = prefix + String(n).padStart(4, '0');
  while (used.has(candidate)) {
    n++;
    candidate = prefix + String(n).padStart(4, '0');
  }
  return candidate;
}

app.get('/api/invoices/next-number', (req, res) => {
  res.json({ invoiceNo: getNextInvoiceNo(req.query.issuer) });
});

app.get('/api/invoices', (req, res) => {
  const { q, status, from, to, issuer } = req.query;
  const where = [], params = [];
  if (issuer) { where.push('issuer = ?'); params.push(issuer); }
  if (q) { where.push('(invoice_no LIKE ? OR to_name LIKE ? OR data LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (status) { where.push('status = ?'); params.push(status); }
  if (from) { where.push('invoice_date >= ?'); params.push(from); }
  if (to) { where.push('invoice_date <= ?'); params.push(to); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = db.prepare(`
    SELECT id, issuer, invoice_no, invoice_date, due_date, status, to_name, total, created_at, updated_at
    FROM invoices ${w} ORDER BY invoice_date DESC, id DESC`).all(...params);
  const summary = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total FROM invoices ${w}`).get(...params);
  res.json({ rows, summary });
});

app.get('/api/invoices/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
  res.json({ id: row.id, data: { issuer: row.issuer, ...JSON.parse(row.data) }, created_at: row.created_at, updated_at: row.updated_at });
});

function handleDbError(e, res, d) {
  const msg = String(e && e.message || e);
  if (msg.includes('UNIQUE')) {
    const invNo = String(d && d.invNo || '').trim();
    const existing = invNo ? db.prepare('SELECT id FROM invoices WHERE invoice_no = ?').get(invNo) : null;
    const nextInvoiceNo = getNextInvoiceNo(d && d.issuer);
    return res.status(409).json({
      error: `Nomor invoice "${invNo}" sudah dipakai.`,
      code: 'DUPLICATE_INVOICE_NO',
      existingId: existing ? existing.id : null,
      nextInvoiceNo,
    });
  }
  if (msg.includes('READONLY')) {
    console.error('SQLite read-only error:', e);
    return res.status(500).json({ error: 'Database read-only (tidak bisa menulis ke folder data).' });
  }
  if (msg.includes('BUSY') || msg.includes('LOCKED')) {
    console.error('SQLite busy/locked error:', e);
    return res.status(503).json({ error: 'Database sedang sibuk, silakan coba simpan lagi.' });
  }
  throw e;
}

app.post('/api/invoices', (req, res) => {
  const d = req.body;
  const err = validate(d); if (err) return res.status(400).json({ error: err });
  try {
    const r = db.prepare(`INSERT INTO invoices (issuer, invoice_no, invoice_date, due_date, status, to_name, total, data, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...rowFrom(d), req.user.id);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  } catch (e) { handleDbError(e, res, d); }
});

app.put('/api/invoices/:id', (req, res) => {
  const d = req.body;
  const err = validate(d); if (err) return res.status(400).json({ error: err });
  try {
    const r = db.prepare(`UPDATE invoices SET issuer=?, invoice_no=?, invoice_date=?, due_date=?, status=?, to_name=?, total=?, data=?,
      updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...rowFrom(d), req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
    res.json({ id: Number(req.params.id) });
  } catch (e) { handleDbError(e, res, d); }
});

app.delete('/api/invoices/:id', (req, res) => {
  db.prepare('DELETE FROM invoices WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

app.listen(PORT, () => console.log(`Ipang Invoice Generator running on http://localhost:${PORT}`));
