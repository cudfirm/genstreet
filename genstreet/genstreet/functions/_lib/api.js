/* GenStreet API: content, uploads (R2), accounts, roles, collections. Runs as Cloudflare Pages Functions
   (functions/api/[[path]].js and functions/s/*) with D1 (DB) and R2 (MEDIA) bindings. */

const SESSION_DAYS = 30;
const COOKIE = 'gs_session';
const PBKDF2_ITER = 100000; // Workers' maximum

const enc = new TextEncoder();
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}
export const fail = (status, error) => json({ ok: false, error }, status);

async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: PBKDF2_ITER }, key, 256);
  return toHex(bits);
}
async function sha256(text) { return toHex(await crypto.subtle.digest('SHA-256', enc.encode(text))); }
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function cookieHeader(value, maxAge, secure) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
function readCookie(request) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|; )' + COOKIE + '=([a-f0-9]+)'));
  return m ? m[1] : null;
}

async function startSession(env, userId, secure) {
  const raw = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)')
    .bind(await sha256(raw), userId, exp).run();
  return cookieHeader(raw, SESSION_DAYS * 86400, secure);
}

async function currentUser(env, request) {
  const raw = readCookie(request);
  if (!raw) return null;
  const now = Math.floor(Date.now() / 1000);
  return await env.DB.prepare(
    `SELECT u.id, u.username, u.role FROM sessions s
     JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`)
    .bind(await sha256(raw), now).first();
}

const publicUser = (u) => ({ username: u.username, role: u.role });

async function tooManyFailures(env, key) {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT failures, window_start FROM login_attempts WHERE key = ?').bind(key).first();
  return !!(row && now - row.window_start < 900 && row.failures >= 5);
}
async function recordFailure(env, key) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, failures, window_start) VALUES (?1,1,?2)
     ON CONFLICT(key) DO UPDATE SET
       failures = CASE WHEN ?2 - window_start >= 900 THEN 1 ELSE failures + 1 END,
       window_start = CASE WHEN ?2 - window_start >= 900 THEN ?2 ELSE window_start END`)
    .bind(key, now).run();
}

const USERNAME_RE = /^(?![0-9])[a-zA-Z0-9_]{3,20}$/;

const TYPES = ['music', 'drama', 'podcast', 'reel', 'voice', 'chant'];
const STAFF = ['admin', 'editor', 'publisher'];
const MAX_UPLOAD = 50 * 1024 * 1024;
const KEY_RE = /^[a-f0-9-]{36}\.[a-z0-9]{2,4}$/;
const ALLOWED = {
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac', 'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/ogg': 'ogg',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
const COLS = 'id,type,title,creator,description,body,media_key,thumb_key,tags,featured,downloadable,plays,created_at,category';
const TCOLS = COLS.split(',').map((c) => 't.' + c).join(',');
const CATS = ['', 'sounds'];
const KINDS = ['mixtape', 'radio', 'mic', 'collection'];
const now = () => Math.floor(Date.now() / 1000);
const LIVE = "status='published' AND publish_at<=?";

async function list(env, url, staff) {
  const p = url.searchParams, w = [], b = [];
  if (!staff) { w.push(LIVE); b.push(now()); }
  else if (staff.role === 'publisher') { w.push('created_by=?'); b.push(staff.id); }
  const t = p.get('type');
  if (TYPES.includes(t)) { w.push('type=?'); b.push(t); }
  if (p.get('featured') === '1') w.push('featured=1');
  if (p.get('category') === 'sounds') w.push("category='sounds'");
  if (p.get('audio') === '1') w.push("media_key != '' AND type NOT IN ('drama','reel')");
  const month = p.get('month');
  if (/^\d{4}-\d{2}$/.test(month || '')) { w.push("strftime('%Y-%m', publish_at, 'unixepoch')=?"); b.push(month); }
  const by = clean(p.get('creator'), 80);
  if (by) { w.push('creator=?'); b.push(by); }
  const q = clean(p.get('q'), 60).replace(/[%_]/g, '');
  if (q) { w.push('(title LIKE ? OR creator LIKE ? OR tags LIKE ? OR body LIKE ?)'); b.push(...Array(4).fill('%' + q + '%')); }
  const order = { popular: 'plays DESC, created_at DESC', certified: 'featured DESC, publish_at DESC, id DESC' }[p.get('sort')] || 'publish_at DESC, id DESC';
  const limit = Math.min(+p.get('limit') || 24, 48), off = Math.max(+p.get('offset') || 0, 0);
  const sql = `SELECT ${COLS}${staff ? ',status,publish_at' : ''} FROM content ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY ${order} LIMIT ? OFFSET ?`;
  return (await env.DB.prepare(sql).bind(...b, limit, off).all()).results;
}

function fields(b) {
  if (!TYPES.includes(b.type)) return ['Choose a content type.'];
  const title = clean(b.title, 120);
  if (!title) return ['Add a title.'];
  const body = String(b.body || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 1000);
  const media_key = clean(b.media_key, 60), thumb_key = clean(b.thumb_key, 60);
  if ((media_key && !KEY_RE.test(media_key)) || (thumb_key && !KEY_RE.test(thumb_key))) return ['Invalid media reference. Upload the file again.'];
  if (b.type === 'chant' ? !(body || media_key) : !media_key) return [b.type === 'chant' ? 'Add chant text or an audio file.' : 'Upload the media file first.'];
  return [null, {
    type: b.type, title, creator: clean(b.creator, 80), description: clean(b.description, 1000), body, media_key, thumb_key,
    category: CATS.includes(b.category) ? b.category : '', tags: clean(b.tags, 200), featured: b.featured ? 1 : 0, downloadable: b.downloadable ? 1 : 0,
    status: b.status === 'published' ? 'published' : 'draft', publish_at: Math.max(0, Math.floor(+b.publish_at) || 0),
  }];
}

async function mediaResponse(request, env, url, key) {
  if (!KEY_RE.test(key)) return fail(404, 'Not found.');
  const dl = url.searchParams.get('dl');
  if (dl && !(await env.DB.prepare(`SELECT 1 FROM content WHERE media_key=? AND downloadable=1 AND ${LIVE}`).bind(key, now()).first()))
    return fail(403, 'Downloads are not enabled for this item.');
  const o = await env.MEDIA.get(key, { range: request.headers });
  if (!o) return fail(404, 'Not found.');
  const h = new Headers();
  o.writeHttpMetadata(h);
  h.set('Accept-Ranges', 'bytes'); h.set('X-Content-Type-Options', 'nosniff');
  h.set('Cache-Control', 'public, max-age=86400'); h.set('ETag', o.httpEtag);
  let status = 200;
  if (o.range && request.headers.get('Range')) {
    const { offset = 0, length = o.size - offset } = o.range;
    status = 206; h.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${o.size}`); h.set('Content-Length', String(length));
  } else h.set('Content-Length', String(o.size));
  if (dl) h.set('Content-Disposition', 'attachment');
  return new Response(request.method === 'HEAD' ? null : o.body, { status, headers: h });
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const secure = url.protocol === 'https:';
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const upload = path === '/api/upload';
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return fail(403, 'Cross-site request blocked.');
    if (!upload && !(request.headers.get('Content-Type') || '').includes('application/json')) return fail(415, 'JSON required.');
  }
  const body = method === 'GET' || method === 'HEAD' || upload ? {} : await request.json().catch(() => null);
  if (body === null) return fail(400, 'Invalid request.');
  let m;

  // ---- public ----
  if (path.startsWith('/api/media/')) return mediaResponse(request, env, url, path.slice(11));
  if (path === '/api/content' && method === 'GET')
    return json({ ok: true, items: await list(env, url, null) }, 200, { 'Cache-Control': 'public, max-age=30' });
  if ((m = path.match(/^\/api\/content\/(\d+)$/)) && method === 'GET') {
    const item = await env.DB.prepare(`SELECT ${COLS} FROM content WHERE id=? AND ${LIVE}`).bind(+m[1], now()).first();
    return item ? json({ ok: true, item }) : fail(404, 'The streets have no record of that one.');
  }
  if (path === '/api/random' && method === 'GET') {
    const t = url.searchParams.get('type');
    const typed = TYPES.includes(t);
    const item = await env.DB.prepare(`SELECT ${COLS} FROM content WHERE ${LIVE}${typed ? ' AND type=?' : ''} ORDER BY RANDOM() LIMIT 1`)
      .bind(...(typed ? [now(), t] : [now()])).first();
    return item ? json({ ok: true, item }) : fail(404, 'The streets haven’t recorded anything here yet.');
  }
  if ((m = path.match(/^\/api\/play\/(\d+)$/)) && method === 'POST') {
    await env.DB.prepare(`UPDATE content SET plays=plays+1 WHERE id=? AND ${LIVE}`).bind(+m[1], now()).run();
    return json({ ok: true });
  }
  if (path === '/api/report' && method === 'POST') {
    const key = 'r:' + (request.headers.get('CF-Connecting-IP') || 'x');
    if (await tooManyFailures(env, key)) return fail(429, 'Too many reports from this connection. Try again later.');
    const id = +body.id, reason = clean(body.reason, 300);
    if (!id || reason.length < 3) return fail(400, 'Tell us what is wrong with this item.');
    if (!(await env.DB.prepare('SELECT 1 FROM content WHERE id=?').bind(id).first())) return fail(404, 'Item not found.');
    await env.DB.prepare('INSERT INTO reports (content_id, reason, created_at) VALUES (?,?,?)').bind(id, reason, now()).run();
    await recordFailure(env, key);
    return json({ ok: true });
  }

  if (path === '/api/archive' && method === 'GET') {
    const months = (await env.DB.prepare(`SELECT strftime('%Y-%m', publish_at, 'unixepoch') AS month, COUNT(*) AS n FROM content WHERE ${LIVE} GROUP BY month ORDER BY month DESC LIMIT 60`).bind(now()).all()).results;
    const creators = (await env.DB.prepare(`SELECT creator, COUNT(*) AS n FROM content WHERE ${LIVE} AND creator != '' GROUP BY creator ORDER BY n DESC, creator LIMIT 40`).bind(now()).all()).results;
    return json({ ok: true, months, creators }, 200, { 'Cache-Control': 'public, max-age=60' });
  }
  if (path === '/api/phrase' && method === 'GET') {
    const day = Math.floor(Date.now() / 86400000);
    let row = null, pinned = false;
    const pin = await env.DB.prepare("SELECT value FROM settings WHERE key='phrase'").first();
    if (pin) {
      const [pid, pday] = pin.value.split(':');
      if (+pday === day) row = await env.DB.prepare(`SELECT ${COLS} FROM content WHERE id=? AND type='chant' AND ${LIVE}`).bind(+pid, now()).first();
      pinned = !!row;
    }
    if (!row) {
      const c = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM content WHERE type='chant' AND ${LIVE}`).bind(now()).first()).n;
      if (c) row = await env.DB.prepare(`SELECT ${COLS} FROM content WHERE type='chant' AND ${LIVE} ORDER BY id LIMIT 1 OFFSET ?`).bind(now(), day % c).first();
    }
    return row ? json({ ok: true, item: row, pinned }) : fail(404, 'No chants yet. The streets are thinking.');
  }
  if (path === '/api/collections' && method === 'GET') {
    const k = url.searchParams.get('kind'), typed = KINDS.includes(k);
    const rows = (await env.DB.prepare(
      `SELECT c.id,c.kind,c.title,c.description,c.curator,c.cover_key,c.publish_at,
        (SELECT COUNT(*) FROM collection_items i JOIN content t ON t.id=i.content_id WHERE i.collection_id=c.id AND t.status='published' AND t.publish_at<=?) AS n
       FROM collections c WHERE c.status='published' AND c.publish_at<=?${typed ? ' AND c.kind=?' : ''} ORDER BY c.publish_at DESC, c.id DESC LIMIT 48`)
      .bind(...(typed ? [now(), now(), k] : [now(), now()])).all()).results;
    return json({ ok: true, collections: rows }, 200, { 'Cache-Control': 'public, max-age=30' });
  }
  if ((m = path.match(/^\/api\/collections\/(\d+)$/)) && method === 'GET') {
    const c = await env.DB.prepare("SELECT id,kind,title,description,curator,cover_key,publish_at FROM collections WHERE id=? AND status='published' AND publish_at<=?").bind(+m[1], now()).first();
    if (!c) return fail(404, 'That collection is not on the air.');
    const items = (await env.DB.prepare(`SELECT ${TCOLS} FROM collection_items i JOIN content t ON t.id=i.content_id WHERE i.collection_id=? AND t.status='published' AND t.publish_at<=? ORDER BY i.position`).bind(c.id, now()).all()).results;
    return json({ ok: true, collection: c, items });
  }

  // ---- accounts ----
  if (path === '/api/register' && method === 'POST') {
    const username = clean(body.username, 20), password = String(body.password || '');
    if (!USERNAME_RE.test(username)) return fail(400, 'Username must be 3–20 letters, numbers or underscores and cannot start with a number.');
    if (password.length < 8 || password.length > 64) return fail(400, 'Password must be 8–64 characters.');
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await hashPassword(password, salt);
    try {
      const r = await env.DB.prepare("INSERT INTO users (username, pw_hash, pw_salt, role, created_at) VALUES (?,?,?,'user',?)")
        .bind(username, hash, salt, now()).run();
      const cookie = await startSession(env, r.meta.last_row_id, secure);
      return json({ ok: true, user: { username, role: 'user' } }, 201, { 'Set-Cookie': cookie });
    } catch (e) {
      if (String(e).includes('UNIQUE')) return fail(409, 'That username is already taken.');
      throw e;
    }
  }
  if (path === '/api/login' && method === 'POST') {
    const username = clean(body.username, 20), password = String(body.password || '');
    const key = 'u:' + username.toLowerCase();
    if (await tooManyFailures(env, key)) return fail(429, 'Too many attempts. Please wait 15 minutes and try again.');
    const u = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first();
    const hash = await hashPassword(password, u ? u.pw_salt : '00'.repeat(16));
    if (!u || !safeEqual(hash, u.pw_hash)) { await recordFailure(env, key); return fail(401, 'Incorrect username or password.'); }
    await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key).run();
    return json({ ok: true, user: publicUser(u) }, 200, { 'Set-Cookie': await startSession(env, u.id, secure) });
  }
  if (path === '/api/logout' && method === 'POST') {
    const raw = readCookie(request);
    if (raw) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(raw)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader('', 0, secure) });
  }
  const user = await currentUser(env, request);
  if (path === '/api/me' && method === 'GET') return json({ ok: true, user: user ? publicUser(user) : null });

  // ---- staff only (checked here on the server, not by hiding buttons) ----
  if (!user) return fail(401, 'Please sign in.');
  if (!STAFF.includes(user.role)) return fail(403, 'Your account cannot publish. Ask an administrator for access.');

  if (upload && method === 'POST') {
    const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    const ext = ALLOWED[type], len = +request.headers.get('Content-Length');
    if (!ext) return fail(415, 'That file type is not accepted. Use MP3, WAV, AAC, M4A, FLAC, OGG, MP4, WebM, JPEG, PNG or WebP.');
    if (!len) return fail(411, 'Empty or unsized upload.');
    if (len > MAX_UPLOAD) return fail(413, 'File is too large. The limit is 50 MB.');
    const key = crypto.randomUUID() + '.' + ext;
    await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: type } });
    return json({ ok: true, key }, 201);
  }
  if (path === '/api/admin/content' && method === 'GET') return json({ ok: true, items: await list(env, url, user) });
  if (path === '/api/admin/reports' && method === 'GET') {
    if (user.role !== 'admin' && user.role !== 'editor') return fail(403, 'Editors and admins only.');
    const rows = (await env.DB.prepare('SELECT r.id, r.content_id, r.reason, r.created_at, c.title FROM reports r JOIN content c ON c.id=r.content_id ORDER BY r.id DESC LIMIT 50').all()).results;
    return json({ ok: true, reports: rows });
  }

  const editor = user.role === 'admin' || user.role === 'editor';
  if (path === '/api/admin/phrase' && method === 'POST') {
    if (!editor) return fail(403, 'Editors and admins only.');
    const id = +body.id;
    if (!id) { await env.DB.prepare("DELETE FROM settings WHERE key='phrase'").run(); return json({ ok: true }); }
    if (!(await env.DB.prepare(`SELECT 1 FROM content WHERE id=? AND type='chant' AND ${LIVE}`).bind(id, now()).first())) return fail(400, 'Pick a published chant.');
    await env.DB.prepare("INSERT INTO settings (key,value) VALUES ('phrase',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(id + ':' + Math.floor(Date.now() / 86400000)).run();
    return json({ ok: true });
  }
  if (path === '/api/admin/collections' && method === 'GET') {
    if (!editor) return fail(403, 'Editors and admins only.');
    const rows = (await env.DB.prepare('SELECT c.id,c.kind,c.title,c.status,c.curator,c.description,c.cover_key,c.publish_at,(SELECT COUNT(*) FROM collection_items i WHERE i.collection_id=c.id) AS n FROM collections c ORDER BY c.id DESC LIMIT 100').all()).results;
    return json({ ok: true, collections: rows });
  }
  const collFields = (b) => {
    if (!KINDS.includes(b.kind)) return ['Choose a collection type.'];
    const title = clean(b.title, 120);
    if (!title) return ['Add a title.'];
    const cover_key = clean(b.cover_key, 60);
    if (cover_key && !KEY_RE.test(cover_key)) return ['Invalid cover reference. Upload it again.'];
    const ids = Array.isArray(b.items) ? [...new Set(b.items.map(Number).filter((n) => n > 0))].slice(0, 100) : [];
    return [null, { kind: b.kind, title, description: clean(b.description, 1000), curator: clean(b.curator, 80), cover_key,
      status: b.status === 'published' ? 'published' : 'draft', publish_at: Math.max(0, Math.floor(+b.publish_at) || 0) }, ids];
  };
  const setItems = (id, ids) => [
    env.DB.prepare('DELETE FROM collection_items WHERE collection_id=?').bind(id),
    ...ids.map((cid, n) => env.DB.prepare('INSERT OR IGNORE INTO collection_items (collection_id,content_id,position) SELECT ?,id,? FROM content WHERE id=?').bind(id, n, cid)),
  ];
  if (path === '/api/collections' && method === 'POST') {
    if (!editor) return fail(403, 'Editors and admins only.');
    const [err, f, ids] = collFields(body);
    if (err) return fail(400, err);
    const r = await env.DB.prepare('INSERT INTO collections (kind,title,description,curator,cover_key,status,publish_at,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(f.kind, f.title, f.description, f.curator, f.cover_key, f.status, f.publish_at || now(), user.id, now()).run();
    await env.DB.batch(setItems(r.meta.last_row_id, ids));
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }
  if ((m = path.match(/^\/api\/collections\/(\d+)$/)) && (method === 'PUT' || method === 'DELETE')) {
    if (!editor) return fail(403, 'Editors and admins only.');
    const row = await env.DB.prepare('SELECT * FROM collections WHERE id=?').bind(+m[1]).first();
    if (!row) return fail(404, 'Collection not found.');
    if (method === 'DELETE') {
      if (row.cover_key) await env.MEDIA.delete(row.cover_key);
      await env.DB.prepare('DELETE FROM collections WHERE id=?').bind(row.id).run();
      return json({ ok: true });
    }
    const [err, f, ids] = collFields(body);
    if (err) return fail(400, err);
    await env.DB.prepare('UPDATE collections SET kind=?,title=?,description=?,curator=?,cover_key=?,status=?,publish_at=? WHERE id=?')
      .bind(f.kind, f.title, f.description, f.curator, f.cover_key, f.status, f.publish_at || row.publish_at || now(), row.id).run();
    if (Array.isArray(body.items)) await env.DB.batch(setItems(row.id, ids));
    return json({ ok: true });
  }

  const own = (row) => user.role !== 'publisher' || row.created_by === user.id;

  if (path === '/api/content' && method === 'POST') {
    const [err, f] = fields(body);
    if (err) return fail(400, err);
    if (user.role === 'publisher') f.featured = 0;
    const r = await env.DB.prepare(
      `INSERT INTO content (type,title,creator,description,body,media_key,thumb_key,tags,status,featured,downloadable,publish_at,created_by,created_at,category)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(f.type, f.title, f.creator, f.description, f.body, f.media_key, f.thumb_key, f.tags, f.status, f.featured, f.downloadable, f.publish_at || now(), user.id, now(), f.category).run();
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }
  if ((m = path.match(/^\/api\/content\/(\d+)$/)) && (method === 'PUT' || method === 'DELETE')) {
    const row = await env.DB.prepare('SELECT * FROM content WHERE id=?').bind(+m[1]).first();
    if (!row) return fail(404, 'Item not found.');
    if (!own(row)) return fail(403, 'Publishers can only change their own items.');
    if (method === 'DELETE') {
      const keys = [row.media_key, row.thumb_key].filter(Boolean);
      if (keys.length) await env.MEDIA.delete(keys);
      await env.DB.prepare('DELETE FROM content WHERE id=?').bind(row.id).run();
      return json({ ok: true });
    }
    const [err, f] = fields(body);
    if (err) return fail(400, err);
    if (user.role === 'publisher') f.featured = row.featured;
    await env.DB.prepare(
      `UPDATE content SET type=?,title=?,creator=?,description=?,body=?,media_key=?,thumb_key=?,tags=?,status=?,featured=?,downloadable=?,publish_at=?,category=? WHERE id=?`)
      .bind(f.type, f.title, f.creator, f.description, f.body, f.media_key, f.thumb_key, f.tags, f.status, f.featured, f.downloadable, f.publish_at || row.publish_at || now(), f.category, row.id).run();
    return json({ ok: true });
  }
  return fail(404, 'Not found.');
}

// Share links (/s/ID and /s/c/ID) carry per-item link-preview tags, then send people to the in-app view.
export async function share(env, url, id, kind) {
  const n = +id || 0, col = kind === 'collection';
  const r = col
    ? await env.DB.prepare(`SELECT title,curator AS creator,kind AS type,cover_key AS thumb_key FROM collections WHERE id=? AND status='published' AND publish_at<=?`).bind(n, now()).first()
    : await env.DB.prepare(`SELECT title,creator,type,thumb_key FROM content WHERE id=? AND ${LIVE}`).bind(n, now()).first();
  const esc = (v) => String(v || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const t = r ? esc(r.title) + ' | GenStreet' : 'GenStreet | Generation Street';
  const img = url.origin + (r && r.thumb_key ? '/api/media/' + r.thumb_key : '/img/icon-512.png');
  const d = r ? esc(r.creator || r.type) : 'The streets aren’t scripted. They’re recorded.';
  const dest = (col ? '/#/c/' : '/#/i/') + n;
  return new Response(`<!doctype html><meta charset=utf-8><title>${t}</title><meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:image" content="${img}"><meta name="twitter:card" content="summary_large_image"><meta http-equiv=refresh content="0;url=${dest}"><a href="${dest}">Open on GenStreet</a>`,
    { headers: { 'Content-Type': 'text/html;charset=utf-8' } });
}
