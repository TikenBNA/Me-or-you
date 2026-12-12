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
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (url.pathname === '/api/health') {
      return json({ ok: true, service: 'ktebe-api', ts: Date.now() }, 200, cors);
    }

    if (url.pathname === '/api/auth') {
      if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, cors);

      let body = null;
      try { body = await request.json(); } catch (e) { body = null; }
      if (!body || typeof body.initData !== 'string') {
        return json({ ok: false, error: 'bad_request' }, 400, cors);
      }

      const maxAge = Number(env.MAX_AGE_SEC || 86400);
      const result = await validateInitData(body.initData, env.BOT_TOKEN, maxAge);
      if (!result.ok) return json({ ok: false, error: result.error }, 401, cors);

      const adminName = String(env.ADMIN_USERNAME || '').toLowerCase();
      const isAdmin = !!adminName && String(result.user.username || '').toLowerCase() === adminName;

      return json({
        ok: true,
        admin: isAdmin,
        user: {
          id: result.user.id,
          first_name: result.user.first_name || '',
          last_name: result.user.last_name || '',
          username: result.user.username || '',
          photo_url: result.user.photo_url || '',
          language_code: result.user.language_code || '',
        },
        authDate: result.authDate,
      }, 200, cors);
    }

    return json({ ok: false, error: 'not_found' }, 404, cors);
  },
};
