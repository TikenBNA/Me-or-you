import { validateInitData } from './validate.js';

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allow = env.ALLOWED_ORIGIN || '*';
  const allowOrigin = allow === '*' ? '*' : (origin === allow ? origin : allow);
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Init-Data',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

async function readJson(request) {
  try { return await request.json(); } catch (e) { return null; }
}

async function authUser(request, env, body) {
  const initData = (body && body.initData) || request.headers.get('X-Init-Data') || '';
  const result = await validateInitData(initData, env.BOT_TOKEN, Number(env.MAX_AGE_SEC || 86400));
  if (!result.ok) return null;
  const adminName = String(env.ADMIN_USERNAME || '').toLowerCase();
  const admin = !!adminName && String(result.user.username || '').toLowerCase() === adminName;
  return { user: result.user, admin };
}

async function rememberUser(env, user) {
  if (!env.DB) return;
  await env.DB.prepare(
    'INSERT INTO users (id, username, first_name, created_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name'
  ).bind(user.id, user.username || '', user.first_name || '', Date.now()).run();
}

const selfieRow = (r) => ({
  id: r.id, name: r.name, username: r.username, age: r.age, city: r.city,
  gesture: r.gesture, status: r.status, reason: r.reason, at: r.created_at,
  photo: r.photo || null,
});

const reportRow = (r) => ({
  id: r.id, from: { id: r.from_id, username: r.from_username }, to: { id: r.to_id, username: r.to_username },
  reason: r.reason, status: r.status, action: r.action, at: r.created_at,
  transcript: JSON.parse(r.transcript || '[]'),
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (path === '/api/health') return json({ ok: true, service: 'ktebe-api', ts: Date.now() }, 200, cors);

    // --- вход ---
    if (path === '/api/auth' && request.method === 'POST') {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (env.DB) await rememberUser(env, who.user).catch(() => {});
      return json({
        ok: true,
        admin: who.admin,
        user: {
          id: who.user.id,
          first_name: who.user.first_name || '',
          username: who.user.username || '',
          photo_url: who.user.photo_url || '',
          language_code: who.user.language_code || '',
        },
      }, 200, cors);
    }

    // --- мой статус проверки ---
    if (path === '/api/me' && request.method === 'GET') {
      const who = await authUser(request, env, null);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!env.DB) return json({ ok: true, verifyStatus: 'none' }, 200, cors);
      const row = await env.DB.prepare(
        'SELECT status, reason FROM selfies WHERE user_id = ? ORDER BY created_at DESC LIMIT 1'
      ).bind(who.user.id).first();
      return json({ ok: true, verifyStatus: row ? row.status : 'none', reason: row ? row.reason : null }, 200, cors);
    }

    // --- селфи на проверку ---
    if (path === '/api/selfie' && request.method === 'POST') {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!env.DB) return json({ ok: false, error: 'no_db' }, 500, cors);
      const photo = typeof body.photo === 'string' && body.photo.startsWith('data:image/') ? body.photo : null;
      if (photo && photo.length > 400000) return json({ ok: false, error: 'photo_too_large' }, 413, cors);
      const id = 's_' + who.user.id + '_' + Date.now();
      await env.DB.prepare(
        'INSERT INTO selfies (id, user_id, name, username, age, city, gesture, photo, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(
        id, who.user.id, body.name || who.user.first_name || '', who.user.username || '',
        Number(body.age) || null, body.city || 'Минск', body.gesture || 'два пальца', photo, 'pending', Date.now()
      ).run();
      return json({ ok: true, id }, 200, cors);
    }

    // --- жалоба ---
    if (path === '/api/report' && request.method === 'POST') {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!env.DB) return json({ ok: false, error: 'no_db' }, 500, cors);
      const id = 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      await env.DB.prepare(
        'INSERT INTO reports (id, from_id, from_username, to_id, to_username, reason, transcript, status, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(
        id, who.user.id, who.user.username || '', Number(body.toId) || null, body.toUsername || '',
        body.reason || 'Другое', JSON.stringify(body.transcript || []), 'new', Date.now()
      ).run();
      return json({ ok: true, id }, 200, cors);
    }

    // --- админка ---
    if (path.startsWith('/api/admin/')) {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!who.admin) return json({ ok: false, error: 'forbidden' }, 403, cors);
      if (!env.DB) return json({ ok: false, error: 'no_db' }, 500, cors);

      if (path === '/api/admin/selfies' && request.method === 'GET') {
        const status = url.searchParams.get('status') || 'pending';
        const res = await env.DB.prepare(
          'SELECT * FROM selfies WHERE status = ? ORDER BY created_at DESC LIMIT 100'
        ).bind(status).all();
        return json({ ok: true, items: (res.results || []).map(selfieRow) }, 200, cors);
      }

      if (path === '/api/admin/selfie' && request.method === 'POST' && body) {
        const decision = body.decision === 'approved' ? 'approved' : 'rejected';
        await env.DB.prepare('UPDATE selfies SET status = ?, reason = ?, decided_at = ? WHERE id = ?')
          .bind(decision, body.reason || null, Date.now(), body.id).run();
        return json({ ok: true, status: decision }, 200, cors);
      }

      if (path === '/api/admin/reports' && request.method === 'GET') {
        const res = await env.DB.prepare('SELECT * FROM reports ORDER BY created_at DESC LIMIT 100').all();
        return json({ ok: true, items: (res.results || []).map(reportRow) }, 200, cors);
      }

      if (path === '/api/admin/report' && request.method === 'POST' && body) {
        if (body.action === 'block') {
          await env.DB.prepare('INSERT OR REPLACE INTO blocks (user_id, username, reason, created_at) VALUES (?, ?, ?, ?)')
            .bind(Number(body.toId) || 0, body.toUsername || '', body.reason || null, Date.now()).run();
        }
        const status = body.action === 'dismiss' ? 'dismissed' : 'resolved';
        await env.DB.prepare('UPDATE reports SET status = ?, action = ?, decided_at = ? WHERE id = ?')
          .bind(status, body.action || null, Date.now(), body.id).run();
        return json({ ok: true, status }, 200, cors);
      }

      return json({ ok: false, error: 'not_found' }, 404, cors);
    }

    return json({ ok: false, error: 'not_found' }, 404, cors);
  },
};
