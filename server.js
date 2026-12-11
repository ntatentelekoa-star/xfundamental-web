const express = require('express'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, ADMIN = process.env.ADMIN_PASSWORD || '';
const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
if (!ADMIN) { console.error('Set the ADMIN_PASSWORD environment variable first.'); process.exit(1); }

let db = { keys: {}, events: [] };
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db, null, 1)); fs.renameSync(FILE + '.tmp', FILE); };

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const hits = {};
const limit = max => (req, res, next) => {
  const k = req.ip + req.path, n = Date.now();
  hits[k] = (hits[k] || []).filter(t => n - t < 60000);
  if (hits[k].length >= max) return res.status(429).json({ error: 'Too many requests, slow down.' });
  hits[k].push(n); next();
};
const admin = (req, res, next) =>
  safeEq(req.get('x-admin-password') || '', ADMIN) ? next() : res.status(401).json({ error: 'Wrong admin password.' });
const part = () => crypto.randomBytes(2).toString('hex').toUpperCase();
const newKey = () => `XFE-${part()}-${part()}-${part()}-${part()}`;

// ---------- admin: license keys (unlimited) ----------
app.post('/api/admin/check', limit(10), admin, (req, res) => res.json({ ok: true }));
app.get('/api/admin/keys', admin, (req, res) =>
  res.json(Object.entries(db.keys).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.created - a.created)));
app.post('/api/admin/keys', admin, (req, res) => {
  const count = Math.min(Math.max(parseInt(req.body.count) || 1, 1), 500);
  const days = parseFloat(req.body.days);
  const label = String(req.body.label || '').slice(0, 80);
  const made = [];
  for (let i = 0; i < count; i++) {
    let k; do { k = newKey(); } while (db.keys[k]);
    db.keys[k] = { label, created: Date.now(), expires: days > 0 ? Date.now() + days * 864e5 : null, revoked: false, uses: 0, lastUsed: null };
    made.push(k);
  }
  save(); res.json({ made });
});
app.patch('/api/admin/keys/:key', admin, (req, res) => {
  const r = db.keys[req.params.key]; if (!r) return res.status(404).json({ error: 'Not found' });
  r.revoked = !!req.body.revoked; save(); res.json({ ok: true });
});
app.delete('/api/admin/keys/:key', admin, (req, res) => { delete db.keys[req.params.key]; save(); res.json({ ok: true }); });

// ---------- admin: events (same data the EA reads from the MT5 calendar) ----------
const TAGS = ['NFP', 'CPI', 'PPI', 'FOMC'];
app.get('/api/admin/events', admin, (req, res) => res.json(db.events.sort((a, b) => a.time - b.time)));
app.post('/api/admin/events', admin, (req, res) => {
  const { tag, time, forecast, previous, name, unit } = req.body;
  if (!TAGS.includes(tag)) return res.status(400).json({ error: 'Event must be NFP, CPI, PPI or FOMC.' });
  if (!Number.isFinite(+time)) return res.status(400).json({ error: 'Invalid time.' });
  const num = v => (v === '' || v === null || v === undefined || !Number.isFinite(+v)) ? null : +v;
  db.events.push({ id: crypto.randomUUID(), tag, name: String(name || tag).slice(0, 80), time: +time,
    forecast: num(forecast), previous: num(previous), unit: String(unit || '').slice(0, 4) });
  save(); res.json({ ok: true });
});
app.delete('/api/admin/events/:id', admin, (req, res) => { db.events = db.events.filter(e => e.id !== req.params.id); save(); res.json({ ok: true }); });

// ---------- public: analyse (license required) ----------
// Same logic as XFundamentalEA: forecast > previous = USD bullish (+1), lower = USD bearish (-1).
// Events sharing the nearest release time are summed. GOLD is quoted in USD, so GOLD bias = opposite of USD.
const word = v => v > 0 ? 'BULLISH' : v < 0 ? 'BEARISH' : 'NEUTRAL';
app.post('/api/analyse', limit(30), (req, res) => {
  const k = String(req.body.key || '').trim().toUpperCase(), r = db.keys[k];
  if (!r) return res.status(403).json({ error: 'Invalid license key.' });
  if (r.revoked) return res.status(403).json({ error: 'This license has been revoked.' });
  if (r.expires && Date.now() > r.expires) return res.status(403).json({ error: 'This license has expired.' });
  if (req.body.check) return res.json({ ok: true, expires: r.expires });
  r.uses = (r.uses || 0) + 1; r.lastUsed = Date.now(); save();

  const upcoming = db.events.filter(e => e.time >= Date.now() - 10 * 60000).sort((a, b) => a.time - b.time);
  if (!upcoming.length) return res.json({ next: null });
  const t = upcoming[0].time, group = upcoming.filter(e => e.time === t);
  const events = group.map(e => {
    const usd = (e.forecast !== null && e.previous !== null) ? Math.sign(e.forecast - e.previous) : 0;
    return { tag: e.tag, name: e.name, unit: e.unit, forecast: e.forecast, previous: e.previous, usd: word(usd), gold: word(-usd) };
  });
  const total = group.reduce((s, e) => s + ((e.forecast !== null && e.previous !== null) ? Math.sign(e.forecast - e.previous) : 0), 0);
  res.json({ next: { time: t, events, usd: word(Math.sign(total)), gold: word(-Math.sign(total)),
    action: total > 0 ? 'SELL' : total < 0 ? 'BUY' : 'NO TRADE' },
    later: upcoming.slice(group.length).map(e => ({ tag: e.tag, time: e.time })) });
});

app.listen(PORT, () => console.log('X Fundamental web running on port ' + PORT));
