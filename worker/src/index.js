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

async function listAll(kv, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    for (const k of page.keys) {
      const v = await kv.get(k.name, 'json');
      if (v) out.push(v);
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

const byNewest = (a, b) => (b.at || 0) - (a.at || 0);

const publicSelfie = (s) => ({
  id: s.id, name: s.name, username: s.username, age: s.age, city: s.city,
  gesture: s.gesture, status: s.status, reason: s.reason || null, at: s.at, photo: s.photo || null,
});

const publicReport = (r) => ({
  id: r.id, from: { id: r.fromId, username: r.fromUsername }, to: { id: r.toId, username: r.toUsername },
  reason: r.reason, status: r.status, action: r.action || null, at: r.at,
  transcript: Array.isArray(r.transcript) ? r.transcript : [],
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    const path = url.pathname;
    const kv = env.KV;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (path === '/api/health') return json({ ok: true, service: 'ktebe-api', ts: Date.now() }, 200, cors);

    if (path === '/api/auth' && request.method === 'POST') {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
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

    if (path === '/api/me' && request.method === 'GET') {
      const who = await authUser(request, env, null);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!kv) return json({ ok: true, verifyStatus: 'none' }, 200, cors);
      const mine = (await listAll(kv, 'selfie:')).filter(s => s.userId === who.user.id).sort(byNewest);
      const last = mine[0];
      return json({ ok: true, verifyStatus: last ? last.status : 'none', reason: last ? last.reason || null : null }, 200, cors);
    }

    if (path === '/api/selfie' && request.method === 'POST') {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!kv) return json({ ok: false, error: 'no_storage' }, 500, cors);
      const photo = typeof body.photo === 'string' && body.photo.startsWith('data:image/') ? body.photo : null;
      if (photo && photo.length > 400000) return json({ ok: false, error: 'photo_too_large' }, 413, cors);
      const id = 's_' + who.user.id + '_' + Date.now();
      const item = {
        id, userId: who.user.id, name: body.name || who.user.first_name || '',
        username: who.user.username || '', age: Number(body.age) || null,
        city: body.city || 'Минск', gesture: body.gesture || 'два пальца',
        photo, status: 'pending', at: Date.now(),
      };
      await kv.put('selfie:' + id, JSON.stringify(item));
      return json({ ok: true, id }, 200, cors);
    }

    if (path === '/api/report' && request.method === 'POST') {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!kv) return json({ ok: false, error: 'no_storage' }, 500, cors);
      const id = 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const item = {
        id, fromId: who.user.id, fromUsername: who.user.username || '',
        toId: Number(body.toId) || null, toUsername: body.toUsername || '',
        reason: body.reason || 'Другое', transcript: Array.isArray(body.transcript) ? body.transcript : [],
        status: 'new', action: null, at: Date.now(),
      };
      await kv.put('report:' + id, JSON.stringify(item));
      return json({ ok: true, id }, 200, cors);
    }

    if (path.startsWith('/api/admin/')) {
      const body = await readJson(request);
      const who = await authUser(request, env, body);
      if (!who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);
      if (!who.admin) return json({ ok: false, error: 'forbidden' }, 403, cors);
      if (!kv) return json({ ok: false, error: 'no_storage' }, 500, cors);

      if (path === '/api/admin/selfies' && request.method === 'GET') {
        const status = url.searchParams.get('status') || 'pending';
        const items = (await listAll(kv, 'selfie:'))
          .filter(s => s.status === status).sort(byNewest).map(publicSelfie);
        return json({ ok: true, items }, 200, cors);
      }

      if (path === '/api/admin/selfie' && request.method === 'POST' && body) {
        const item = await kv.get('selfie:' + body.id, 'json');
        if (!item) return json({ ok: false, error: 'not_found' }, 404, cors);
        item.status = body.decision === 'approved' ? 'approved' : 'rejected';
        item.reason = body.reason || null;
        item.decidedAt = Date.now();
        await kv.put('selfie:' + item.id, JSON.stringify(item));
        return json({ ok: true, status: item.status }, 200, cors);
      }

      if (path === '/api/admin/reports' && request.method === 'GET') {
        const items = (await listAll(kv, 'report:')).sort(byNewest).map(publicReport);
        return json({ ok: true, items }, 200, cors);
      }

      if (path === '/api/admin/report' && request.method === 'POST' && body) {
        const item = await kv.get('report:' + body.id, 'json');
        if (!item) return json({ ok: false, error: 'not_found' }, 404, cors);
        if (body.action === 'block' && item.toId) {
          await kv.put('block:' + item.toId, JSON.stringify({
            userId: item.toId, username: item.toUsername, reason: item.reason, at: Date.now(),
          }));
        }
        item.status = body.action === 'dismiss' ? 'dismissed' : 'resolved';
        item.action = body.action || null;
        item.decidedAt = Date.now();
        await kv.put('report:' + item.id, JSON.stringify(item));
        return json({ ok: true, status: item.status }, 200, cors);
      }

      return json({ ok: false, error: 'not_found' }, 404, cors);
    }

    return json({ ok: false, error: 'not_found' }, 404, cors);
  },
};
