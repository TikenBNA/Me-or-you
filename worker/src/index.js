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
  const adminIds = String(env.ADMIN_ID || '').split(',').map(s => s.trim()).filter(Boolean);
  const admin = adminIds.includes(String(result.user.id)) ||
    (!!adminName && String(result.user.username || '').toLowerCase() === adminName);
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

const byNewest = (a, b) => (b.at || b.updatedAt || 0) - (a.at || a.updatedAt || 0);
const pairKey = (a, b) => (a < b ? a + '_' + b : b + '_' + a);

async function sendWith(token, chatId, text) {
  if (!token || !chatId) return;
  try {
    await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(6000),
    });
  } catch (e) { /* уведомление не критично */ }
}

// пользователю — всегда от основного бота
async function notify(env, userId, text) {
  await sendWith(env.BOT_TOKEN, userId, text);
}

// админу — от бота поддержки, чтобы не мусорить в основном
async function notifyAdmin(env, kv, text) {
  let chatId = Number(env.ADMIN_CHAT_ID || 0);
  if (!chatId && kv) {
    const saved = await kv.get('admin:chat');
    if (saved) chatId = Number(saved);
  }
  await sendWith(env.SUPPORT_BOT_TOKEN || env.BOT_TOKEN, chatId, text);
}

// фото для верификации — отдельным ботом, только админу
async function sendPhotoToAdmin(env, kv, dataUrl, caption, kind, id) {
  let chatId = Number(env.ADMIN_CHAT_ID || 0);
  if (!chatId && kv) {
    const saved = await kv.get('admin:chat');
    if (saved) chatId = Number(saved);
  }
  const token = env.VERIFY_BOT_TOKEN || env.SUPPORT_BOT_TOKEN || env.BOT_TOKEN;
  if (!token || !chatId || typeof dataUrl !== 'string') return;
  const markup = (kind && id) ? JSON.stringify({
    inline_keyboard: [[
      { text: '✅ Одобрить', callback_data: kind + ':approve:' + id },
      { text: '✕ Отклонить', callback_data: kind + ':reject:' + id },
    ]],
  }) : null;
  const m = /^data:image\/([a-zA-Z]+);base64,(.+)$/.exec(dataUrl);
  if (!m) {
    if (markup) {
      await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: caption, reply_markup: JSON.parse(markup) }),
      }).catch(() => {});
    } else {
      await sendWith(token, chatId, caption);
    }
    return;
  }
  try {
    const bytes = Uint8Array.from(atob(m[2]), ch => ch.charCodeAt(0));
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', caption);
    form.append('photo', new Blob([bytes], { type: 'image/' + m[1] }), 'photo.' + m[1]);
    if (markup) form.append('reply_markup', markup);
    await fetch('https://api.telegram.org/bot' + token + '/sendPhoto', { method: 'POST', body: form, signal: AbortSignal.timeout(8000) });
  } catch (e) {
    await sendWith(token, chatId, caption);
  }
}


async function rateLimit(kv, userId, limit = 30, scope = 'all') {
  const minute = Math.floor(Date.now() / 60000);
  const key = 'rate:' + scope + ':' + userId + ':' + minute;
  const n = Number(await kv.get(key) || 0);
  if (n >= limit) return false;
  await kv.put(key, String(n + 1), { expirationTtl: 120 });
  return true;
}

async function logAction(kv, adminId, action, target, name) {
  try {
    const key = 'log:' + Date.now() + ':' + Math.random().toString(36).slice(2, 6);
    await kv.put(key, JSON.stringify({ at: Date.now(), admin: adminId, action, target, name: name || '' }));
  } catch (e) { /* журнал не критичен */ }
}

const ACTION_LABELS = {
  'selfie.approve': 'Селфи одобрено',
  'selfie.reject': 'Селфи отклонено',
  'photo.approve': 'Фото одобрено',
  'photo.reject': 'Фото отклонено',
  'report.block': 'Блокировка по жалобе',
  'report.warn': 'Предупреждение по жалобе',
  'report.dismiss': 'Жалоба отклонена',
  'user.block': 'Пользователь заблокирован',
  'user.unblock': 'Блокировка снята',
  'user.warn': 'Предупреждение пользователю',
  'user.unverify': 'Снята проверка',
  'user.delete': 'Аккаунт удалён',
};

const REJECT_REASONS = {
  '1': 'лицо не видно',
  '2': 'жест не тот',
  '3': 'не похоже на профиль',
  '4': 'на фото несколько человек',
  '5': 'другое',
};

async function verifyStatusFor(kv, userId) {
  const fast = await kv.get('verify:' + userId);
  if (fast) return fast;
  const mine = (await listAll(kv, 'selfie:')).filter(s => s.userId === userId).sort(byNewest);
  return mine[0] ? mine[0].status : 'none';
}

async function bump(kv, event) {
  try {
    const day = new Date().toISOString().slice(0, 10);
    const key = 'stats:' + day + ':' + event;
    const n = Number(await kv.get(key) || 0);
    await kv.put(key, String(n + 1), { expirationTtl: 7776000 });
  } catch (e) { /* статистика не критична */ }
}

async function addMatch(kv, me, other) {
  const list = (await kv.get('matches:' + me, 'json')) || [];
  if (!list.some(m => m.id === other)) list.push({ id: other, at: Date.now() });
  await kv.put('matches:' + me, JSON.stringify(list.slice(-200)));
}

const publicSelfie = (s) => ({
  id: s.id, name: s.name, username: s.username, age: s.age, city: s.city,
  gesture: s.gesture, status: s.status, reason: s.reason || null, at: s.at, photo: s.photo || null,
});

const publicReport = (r) => ({
  id: r.id, from: { id: r.fromId, username: r.fromUsername }, to: { id: r.toId, username: r.toUsername },
  reason: r.reason, status: r.status, action: r.action || null, at: r.at,
  transcript: Array.isArray(r.transcript) ? r.transcript : [],
});

const publicProfile = (p, revealed) => {
  const hidden = !!p.incognito && !revealed;
  return {
    id: p.id,
    name: hidden ? 'Инкогнито' : p.name,
    age: p.age, gender: p.gender, seeking: p.seeking,
    city: p.city, tags: p.tags || [],
    photo: p.photoStatus === 'approved' && !hidden ? (p.photo || null) : null,
    photoStatus: p.photoStatus || null,
    username: hidden ? '' : (p.username || ''),
    incognito: !!p.incognito,
    revealed: !!revealed,
    updatedAt: p.updatedAt || 0,
  };
};

const ownProfile = (p) => Object.assign(publicProfile(p), { photo: p.photo || null });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    const path = url.pathname;
    const kv = env.KV;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (path === '/api/health') return json({ ok: true, service: 'ktebe-api', ts: Date.now() }, 200, cors);

    // ---------- вход ----------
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

    // ---------- вебхук Telegram ----------
    if (path === '/api/tg' && request.method === 'POST') {
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
      if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) {
        return json({ ok: false, error: 'forbidden' }, 401, cors);
      }
      const update = await readJson(request);
      const msg = update && (update.message || update.edited_message);
      if (msg && msg.chat && msg.chat.id && !(msg.from && msg.from.is_bot)) {
        const raw = String(msg.text || '').trim().toLowerCase();
        let text = 'Привет! Это «К тебе или ко мне» — знакомства на один вечер в Минске.\n\n18+. Вход через Telegram, без номера и анкет. Нажмите кнопку ниже, чтобы открыть приложение.';
        if (raw.startsWith('/help')) {
          text = 'Как это работает:\n\n1. Входите через Telegram — номер не нужен.\n2. Указываете, кто вы и кого ищете, выбираете вечер и теги.\n3. Видите только тех, кто ищет то же самое.\n4. Взаимный лайк открывает чат и фото.\n5. Место встречи выбираете сразу: к тебе или ко мне.\n\n18+. Селфи и фото профиля проверяет модератор.';
        } else if (raw.startsWith('/rules')) {
          text = 'Правила коротко:\n\n• Только 18+.\n• Фото профиля видны после мэтча и проходят проверку.\n• Оскорбления, угрозы и обман — блокировка.\n• Жалоба — кнопка «Пожаловаться» в чате.\n• Удалить аккаунт можно в профиле.\n\nНомер телефона мы не запрашиваем.';
        }
        try {
          await fetch('https://api.telegram.org/bot' + env.BOT_TOKEN + '/sendMessage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: msg.chat.id,
              text,
              reply_markup: {
                inline_keyboard: [[{ text: 'Открыть приложение', web_app: { url: env.APP_URL || 'https://tikenbna.github.io/Me-or-you/' } }]]
              }
            })
          });
        } catch (e) { /* ответ не критичен */ }
      }
      return json({ ok: true }, 200, cors);
    }

    if (path === '/api/ws' && request.method === 'GET') {
      const ticket = url.searchParams.get('ticket') || '';
      const peer = Number(url.searchParams.get('peer'));
      const uid = Number(await kv.get('ticket:' + ticket));
      if (!uid || !peer || !env.CHAT) return new Response('forbidden', { status: 403 });
      const stub = env.CHAT.get(env.CHAT.idFromName(pairKey(uid, peer)));
      const doUrl = new URL('https://do/ws');
      doUrl.searchParams.set('uid', String(uid));
      return stub.fetch(new Request(doUrl, request));
    }
    // ---------- бот верификации: кнопки Одобрить/Отклонить ----------
    if (path === '/api/tg-verify' && request.method === 'POST') {
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
      if (!env.VERIFY_SECRET || secret !== env.VERIFY_SECRET) {
        return json({ ok: false, error: 'forbidden' }, 401, cors);
      }
      const update = await readJson(request);
      const cq = update && update.callback_query;
      if (cq && cq.data) {
        const parts = String(cq.data).split(':');
        const kind = parts[0], action = parts[1], id = parts[2], code = parts[3];

        // «Отклонить» → показать причины
        if (action === 'reject') {
          const rows = Object.entries(REJECT_REASONS).map(([k, v]) => ([
            { text: v, callback_data: kind + ':rej:' + id + ':' + k },
          ]));
          try {
            await fetch('https://api.telegram.org/bot' + env.VERIFY_BOT_TOKEN + '/editMessageReplyMarkup', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: cq.message.chat.id, message_id: cq.message.message_id,
                reply_markup: { inline_keyboard: rows },
              }),
            });
            await fetch('https://api.telegram.org/bot' + env.VERIFY_BOT_TOKEN + '/answerCallbackQuery', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ callback_query_id: cq.id, text: 'Выберите причину отказа' }),
              signal: AbortSignal.timeout(5000),
            });
          } catch (e) { /* не критично */ }
          return json({ ok: true, menu: true }, 200, cors);
        }

        // отвечаем сразу, чтобы кнопка не «висела», пока идёт запись
        try {
          await fetch('https://api.telegram.org/bot' + env.VERIFY_BOT_TOKEN + '/answerCallbackQuery', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ callback_query_id: cq.id, text: 'Принято' }),
            signal: AbortSignal.timeout(5000),
          });
        } catch (e) { /* ответ не критичен */ }

        const ok = action === 'approve';
        const reason = !ok ? (REJECT_REASONS[code] || 'по решению модератора') : null;
        let label = 'Готово';
        if (kind === 's') {
          const item = await kv.get('selfie:' + id, 'json');
          if (item) {
            item.status = ok ? 'approved' : 'rejected';
            item.reason = ok ? null : reason;
            item.decidedAt = Date.now();
            await kv.put('selfie:' + id, JSON.stringify(item));
            await kv.put('verify:' + item.userId, item.status);
            await logAction(kv, 0, ok ? 'selfie.approve' : 'selfie.reject', item.id, item.name);
            await notify(env, item.userId, ok
              ? 'Селфи проверено — бейдж «Проверен» в профиле.'
              : 'Селфи не прошло проверку: ' + reason + '. Можно загрузить новое.');
            label = ok ? 'Селфи одобрено' : 'Отклонено: ' + reason;
          }
        } else if (kind === 'p') {
          const prof = await kv.get('profile:' + id, 'json');
          if (prof) {
            prof.photoStatus = ok ? 'approved' : 'rejected';
            await kv.put('profile:' + id, JSON.stringify(prof));
            await logAction(kv, 0, ok ? 'photo.approve' : 'photo.reject', prof.id, prof.name);
            await notify(env, prof.id, ok
              ? 'Фото профиля одобрено — его увидят после мэтча.'
              : 'Фото профиля отклонено: ' + reason + '. Загрузите другое.');
            label = ok ? 'Фото одобрено' : 'Отклонено: ' + reason;
          }
        }
        try {
          if (cq.message) {
            await fetch('https://api.telegram.org/bot' + env.VERIFY_BOT_TOKEN + '/editMessageReplyMarkup', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } }),
            });
          }
        } catch (e) { /* ответ не критичен */ }
      }
      return json({ ok: true }, 200, cors);
    }

    // ---------- бот поддержки: идеи, баги, партнёрство ----------
    if (path === '/api/tg-support' && request.method === 'POST') {
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
      if (!env.SUPPORT_SECRET || secret !== env.SUPPORT_SECRET) {
        return json({ ok: false, error: 'forbidden' }, 401, cors);
      }
      const update = await readJson(request);
      const msg = update && update.message;
      if (msg && msg.chat && msg.chat.id) {
        const adminId = env.ADMIN_CHAT_ID || await env.KV.get('admin:chat');
        if (msg.from && String(msg.from.id) === String(adminId)) return json({ ok: true, skipped: 'admin' }, 200, cors);
        const from = msg.from || {};
        const who = from.username ? '@' + from.username : 'id ' + (from.id || '?');
        const text = String(msg.text || msg.caption || '(без текста)').slice(0, 3000);
        await notifyAdmin(env, env.KV, 'Обратная связь от ' + who + ':\n' + text);
        try {
          await fetch('https://api.telegram.org/bot' + env.SUPPORT_BOT_TOKEN + '/sendMessage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: msg.chat.id, text: 'Спасибо! Сообщение ушло команде проекта. Ответим здесь же, если понадобится.' })
          });
        } catch (e) { /* ответ не критичен */ }
      }
      return json({ ok: true }, 200, cors);
    }

    // публичные профили, лента, лайки, мэтчи, сообщения — только с подписью
    const needsAuth = path.startsWith('/api/me') || path.startsWith('/api/profile') ||
      path.startsWith('/api/feed') || path.startsWith('/api/like') || path.startsWith('/api/matches') ||
      path.startsWith('/api/message') || path.startsWith('/api/selfie') || path.startsWith('/api/report') ||
      path.startsWith('/api/delete') || path.startsWith('/api/ws-ticket') || path.startsWith('/api/reveal') || path.startsWith('/api/admin/');

    let body = null;
    if (needsAuth) body = await readJson(request);
    const who = needsAuth ? await authUser(request, env, body) : null;
    if (needsAuth && !who) return json({ ok: false, error: 'bad_initdata' }, 401, cors);

    if (path.startsWith('/api/admin/')) {
      if (!who.admin) return json({ ok: false, error: 'forbidden' }, 403, cors);
      if (!kv) return json({ ok: false, error: 'no_storage' }, 500, cors);
      await kv.put('admin:chat', String(who.user.id)).catch(() => {});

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
        await kv.put('verify:' + item.userId, item.status);
        await logAction(kv, who.user.id, item.status === 'approved' ? 'selfie.approve' : 'selfie.reject', item.id, item.name);
        await notify(env, item.userId, item.status === 'approved'
          ? 'Селфи проверено — бейдж «Проверен» в профиле.'
          : 'Селфи не прошло проверку: ' + (body.reason || 'попробуйте ещё раз с хорошим светом.'));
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
        await logAction(kv, who.user.id, 'report.' + (body.action === 'block' ? 'block' : body.action === 'warn' ? 'warn' : 'dismiss'), item.toId, item.toUsername);
        if (item.fromId) await notify(env, item.fromId, 'Жалоба рассмотрена: ' +
          (body.action === 'block' ? 'пользователь заблокирован.' : body.action === 'warn' ? 'пользователь предупреждён.' : 'нарушений не найдено.'));
        return json({ ok: true, status: item.status }, 200, cors);
      }

      if (path === '/api/admin/users' && request.method === 'GET') {
        const q = String(url.searchParams.get('q') || '').toLowerCase();
        const profiles = await listAll(kv, 'profile:');
        const blocks = new Set((await listAll(kv, 'block:')).map(b => b.userId));
        const items = [];
        for (const p of profiles) {
          const vs = (await kv.get('verify:' + p.id)) || 'none';
          items.push({
            id: p.id, name: p.name || 'Без имени', age: p.age || null, city: p.city || '',
            username: p.username || '', photo: p.photo || null, photoStatus: p.photoStatus || null,
            verifyStatus: vs, verified: vs === 'approved', blocked: blocks.has(p.id),
            updatedAt: p.updatedAt || 0,
          });
        }
        const filtered = q
          ? items.filter(u => (u.name || '').toLowerCase().includes(q) || (u.username || '').toLowerCase().includes(q))
          : items;
        return json({ ok: true, items: filtered.sort((a, b) => b.updatedAt - a.updatedAt) }, 200, cors);
      }

      if (path === '/api/admin/user' && request.method === 'POST' && body) {
        const id = Number(body.id);
        const action = String(body.action || '');
        const prof = await kv.get('profile:' + id, 'json');
        const name = prof ? (prof.name || '') : String(id);
        const reason = body.reason ? String(body.reason).slice(0, 200) : '';
        if (action === 'block') {
          await kv.put('block:' + id, JSON.stringify({ userId: id, username: prof ? prof.username : '', reason: reason || 'по решению модератора', at: Date.now() }));
          await notify(env, id, 'Доступ к знакомствам ограничен модератором.');
        } else if (action === 'unblock') {
          await kv.delete('block:' + id);
          await notify(env, id, 'Ограничение снято. Снова можно пользоваться приложением.');
        } else if (action === 'warn') {
          await notify(env, id, 'Предупреждение от модератора: ' + (reason || 'пожалуйста, соблюдайте правила.'));
        } else if (action === 'unverify') {
          await kv.put('verify:' + id, 'rejected');
        } else if (action === 'delete') {
          await kv.delete('profile:' + id);
          await kv.delete('matches:' + id);
          const mine = (await listAll(kv, 'selfie:')).filter(s => s.userId === id);
          for (const s of mine) await kv.delete('selfie:' + s.id);
        } else {
          return json({ ok: false, error: 'bad_action' }, 400, cors);
        }
        await logAction(kv, who.user.id, 'user.' + action, id, name);
        return json({ ok: true }, 200, cors);
      }

      if (path === '/api/admin/log' && request.method === 'GET') {
        const items = (await listAll(kv, 'log:')).sort((a, b) => b.at - a.at).slice(0, 60);
        return json({ ok: true, items }, 200, cors);
      }

      if (path === '/api/admin/stats' && request.method === 'GET') {
        const days = [];
        const today = new Date();
        for (let i = 6; i >= 0; i--) {
          const d = new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10);
          const row = { day: d, profiles: 0, matches: 0, messages: 0, reports: 0, selfies: 0 };
          for (const ev of ['profiles', 'matches', 'messages', 'reports', 'selfies']) {
            row[ev] = Number(await kv.get('stats:' + d + ':' + ev) || 0);
          }
          days.push(row);
        }
        const profiles = (await listAll(kv, 'profile:')).length;
        const selfies = (await listAll(kv, 'selfie:')).filter(s => s.status === 'pending').length;
        const photos = (await listAll(kv, 'profile:')).filter(p => p.photoStatus === 'pending' && p.photo).length;
        const reports = (await listAll(kv, 'report:')).filter(r => r.status === 'new').length;
        const totals = { profiles, selfies, photos, reports };
        return json({ ok: true, totals, days }, 200, cors);
      }

      if (path === '/api/admin/photos' && request.method === 'GET') {
        const items = (await listAll(kv, 'profile:'))
          .filter(p => p.photoStatus === 'pending' && p.photo)
          .sort(byNewest)
          .map(p => ({ id: p.id, name: p.name, age: p.age, photo: p.photo, at: p.updatedAt, username: p.username || '' }));
        return json({ ok: true, items }, 200, cors);
      }

      if (path === '/api/admin/photo' && request.method === 'POST' && body) {
        const profile = await kv.get('profile:' + Number(body.id), 'json');
        if (!profile) return json({ ok: false, error: 'not_found' }, 404, cors);
        profile.photoStatus = body.decision === 'approved' ? 'approved' : 'rejected';
        await kv.put('profile:' + profile.id, JSON.stringify(profile));
        await logAction(kv, who.user.id, profile.photoStatus === 'approved' ? 'photo.approve' : 'photo.reject', profile.id, profile.name);
        await notify(env, profile.id, profile.photoStatus === 'approved'
          ? 'Фото профиля одобрено — его увидят после мэтча.'
          : 'Фото профиля отклонено. Загрузите другое.');
        return json({ ok: true, status: profile.photoStatus }, 200, cors);
      }

      return json({ ok: false, error: 'not_found' }, 404, cors);
    }

    if (!kv) return json({ ok: false, error: 'no_storage' }, 500, cors);

    // ---------- мой статус ----------
    if (path === '/api/me' && request.method === 'GET') {
      const fast = await kv.get('verify:' + who.user.id);
      const mine = fast ? [] : (await listAll(kv, 'selfie:')).filter(s => s.userId === who.user.id).sort(byNewest);
      const last = mine[0];
      const profile = await kv.get('profile:' + who.user.id, 'json');
      return json({
        ok: true,
        verifyStatus: fast || (last ? last.status : 'none'),
        reason: last ? last.reason || null : null,
        profile: profile ? ownProfile(profile) : null,
      }, 200, cors);
    }

    // ---------- профиль ----------
    if (path === '/api/profile' && request.method === 'POST' && body) {
      const tags = Array.isArray(body.tags) ? body.tags.filter(t => typeof t === 'string').slice(0, 8) : [];
      const existing = await kv.get('profile:' + who.user.id, 'json');
      const photo = typeof body.photo === 'string' && body.photo.startsWith('data:image/') ? body.photo : null;
      if (photo && photo.length > 400000) return json({ ok: false, error: 'photo_too_large' }, 413, cors);
      const photoChanged = !!photo && (!existing || existing.photo !== photo);
      const profile = {
        id: who.user.id,
        name: String(body.name || who.user.first_name || '').slice(0, 40),
        age: Number(body.age) || null,
        gender: body.gender === 'f' ? 'f' : 'm',
        seeking: ['m', 'f', 'all'].includes(body.seeking) ? body.seeking : 'all',
        city: String(body.city || 'Минск').slice(0, 40),
        tags: tags.map(t => t.slice(0, 24)),
        photo,
        photoStatus: photo ? (photoChanged ? 'pending' : (existing && existing.photoStatus) || 'pending') : null,
        incognito: !!body.incognito,
        username: who.user.username || '',
        updatedAt: Date.now(),
      };
      await kv.put('profile:' + who.user.id, JSON.stringify(profile));
      await bump(kv, 'profiles');
      if (photoChanged) await sendPhotoToAdmin(env, kv, photo, 'Фото профиля: ' + (profile.name || 'без имени') + ' · @' + (profile.username || 'user'), 'p', who.user.id);
      return json({ ok: true, photoStatus: profile.photoStatus }, 200, cors);
    }

    // ---------- лента ----------
    if (path === '/api/feed' && request.method === 'GET') {
      const city = url.searchParams.get('city') || '';
      const blocked = new Set((await listAll(kv, 'block:')).map(b => b.userId));
      const all = await listAll(kv, 'profile:');
      const items = all
        .filter(p => p.id !== who.user.id && !blocked.has(p.id) && (!city || p.city === city))
        .sort(byNewest)
        .slice(0, 30);
      const feedItems = [];
      for (const p of items) {
        const revealed = p.incognito ? !!(await kv.get('reveal:' + p.id + ':' + who.user.id)) : true;
        feedItems.push(publicProfile(p, revealed));
      }
      return json({ ok: true, items: feedItems }, 200, cors);
      return json({ ok: true, items }, 200, cors);
    }

    // ---------- лайк и мэтч ----------
    if (path === '/api/like' && request.method === 'POST' && body) {
      const to = Number(body.toId);
      if (!to || to === who.user.id) return json({ ok: false, error: 'bad_target' }, 400, cors);
      if (!(await rateLimit(kv, who.user.id, 60, 'like'))) return json({ ok: false, error: 'slow_down' }, 429, cors);
      await kv.put('like:' + who.user.id + ':' + to, '1');
      const mutual = await kv.get('like:' + to + ':' + who.user.id);
      let matched = false;
      if (mutual) {
        matched = true;
        const key = pairKey(who.user.id, to);
        await kv.put('match:' + key, JSON.stringify({ a: who.user.id, b: to, at: Date.now() }));
        await addMatch(kv, who.user.id, to);
        await addMatch(kv, to, who.user.id);
        const peerP = await kv.get('profile:' + to, 'json');
        await notify(env, to, peerP && peerP.incognito ? 'Новый взаимный интерес в приложении' : 'Взаимно! Откройте «К тебе или ко мне», чтобы написать.');
        await bump(kv, 'matches');
      }
      return json({ ok: true, matched }, 200, cors);
    }

    if (path === '/api/matches' && request.method === 'GET') {
      const list = (await kv.get('matches:' + who.user.id, 'json')) || [];
      const items = [];
      for (const m of list) {
        const p = await kv.get('profile:' + m.id, 'json');
        if (!p) continue;
        const revealed = p.incognito ? !!(await kv.get('reveal:' + p.id + ':' + who.user.id)) : true;
        items.push(Object.assign(publicProfile(p, revealed), { at: m.at }));
      }
      return json({ ok: true, items }, 200, cors);
    }

    // ---------- websocket ----------
    if (path === '/api/ws-ticket' && request.method === 'POST') {
      const ticket = crypto.randomUUID();
      await kv.put('ticket:' + ticket, String(who.user.id), { expirationTtl: 180 });
      return json({ ok: true, ticket }, 200, cors);
    }


    if (path === '/api/reveal' && request.method === 'POST' && body) {
      const to = Number(body.toId);
      if (!to) return json({ ok: false, error: 'bad_target' }, 400, cors);
      const mine = await kv.get('profile:' + who.user.id, 'json');
      await kv.put('reveal:' + who.user.id + ':' + to, '1');
      const shown = mine && mine.name ? mine.name : 'Собеседник';
      await notify(env, to, shown + ' раскрыл(а) имя в чате — теперь вы видите его в профиле.');
      await logAction(kv, who.user.id, 'user.reveal', to, shown);
      return json({ ok: true }, 200, cors);
    }

    // ---------- сообщения ----------
    if (path === '/api/message' && request.method === 'POST' && body) {
      if ((await verifyStatusFor(kv, who.user.id)) !== 'approved') {
        return json({ ok: false, error: 'verify_required' }, 403, cors);
      }
      const to = Number(body.toId);
      const text = String(body.text || '').slice(0, 2000).trim();
      if (!to || !text) return json({ ok: false, error: 'bad_request' }, 400, cors);
      if (!(await rateLimit(kv, who.user.id, 20, 'msg'))) return json({ ok: false, error: 'slow_down' }, 429, cors);
      const key = 'chat:' + pairKey(who.user.id, to);
      const msgs = (await kv.get(key, 'json')) || [];
      const msg = { from: who.user.id, text, at: Date.now() };
      msgs.push(msg);
      await kv.put(key, JSON.stringify(msgs.slice(-200)));
      await bump(kv, 'messages');
      const peer = await kv.get('profile:' + to, 'json');
      const quiet = peer && peer.incognito;
      await notify(env, to, quiet ? 'Новое сообщение в «К тебе или ко мне»' : (who.user.first_name || 'Собеседник') + ': ' + text.slice(0, 120));
      if (env.CHAT) {
        try {
          const stub = env.CHAT.get(env.CHAT.idFromName(key.slice(5)));
          await stub.fetch('https://do/notify', { method: 'POST', body: JSON.stringify({ to }) });
        } catch (e) { /* доставка не критична */ }
      }
      return json({ ok: true, at: msg.at }, 200, cors);
    }

    if (path === '/api/messages' && request.method === 'GET') {
      if ((await verifyStatusFor(kv, who.user.id)) !== 'approved') {
        return json({ ok: false, error: 'verify_required' }, 403, cors);
      }
      const peer = Number(url.searchParams.get('peer'));
      const since = Number(url.searchParams.get('since') || 0);
      if (!peer) return json({ ok: false, error: 'bad_peer' }, 400, cors);
      const key = 'chat:' + pairKey(who.user.id, peer);
      const msgs = ((await kv.get(key, 'json')) || []).filter(m => m.at > since);
      return json({ ok: true, items: msgs }, 200, cors);
    }

    // ---------- селфи ----------
    if (path === '/api/selfie' && request.method === 'POST' && body) {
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
      await kv.put('verify:' + who.user.id, 'pending');
      await bump(kv, 'selfies');
      await sendPhotoToAdmin(env, kv, photo, 'Заявка на селфи: ' + (item.name || 'без имени') + ', ' + (item.age || '—') + ' · @' + (item.username || 'user') + ' · ' + (item.city || ''), 's', id);
      return json({ ok: true, id }, 200, cors);
    }

    // ---------- жалоба ----------
    if (path === '/api/report' && request.method === 'POST' && body) {
      if (!(await rateLimit(kv, who.user.id, 10, 'report'))) return json({ ok: false, error: 'slow_down' }, 429, cors);
      const id = 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const item = {
        id, fromId: who.user.id, fromUsername: who.user.username || '',
        toId: Number(body.toId) || null, toUsername: body.toUsername || '',
        reason: body.reason || 'Другое', transcript: Array.isArray(body.transcript) ? body.transcript : [],
        status: 'new', action: null, at: Date.now(),
      };
      await kv.put('report:' + id, JSON.stringify(item));
      await bump(kv, 'reports');
      await notifyAdmin(env, kv, 'Новая жалоба: ' + item.reason + ' на @' + item.toUsername);
      return json({ ok: true, id }, 200, cors);
    }

    // ---------- удаление аккаунта ----------
    if (path === '/api/delete' && request.method === 'POST') {
      const id = who.user.id;
      await kv.delete('profile:' + id);
      await kv.delete('matches:' + id);
      // селфи удаляем вместе с аккаунтом
      const mySelfies = (await listAll(kv, 'selfie:')).filter(s => s.userId === id);
      for (const s of mySelfies) await kv.delete('selfie:' + s.id);
      const likes = await listAll(kv, 'like:' + id + ':');
      for (const l of likes) { /* значения не нужны, ключи чистим ниже */ }
      const keys = await kv.list({ prefix: 'like:' });
      for (const k of keys.keys) {
        if (k.name.startsWith('like:' + id + ':') || k.name.endsWith(':' + id)) await kv.delete(k.name);
      }
      return json({ ok: true }, 200, cors);
    }

    return json({ ok: false, error: 'not_found' }, 404, cors);
  },
};




// ---------- Durable Object: канал доставки ----------
export class ChatRoom {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/notify' && request.method === 'POST') {
      let body = null;
      try { body = await request.json(); } catch (e) { body = null; }
      if (body && body.to) {
        for (const ws of this.ctx.getWebSockets(String(body.to))) {
          try { ws.send(JSON.stringify({ type: 'msg' })); } catch (e) { /* сокет закрыт */ }
        }
      }
      return new Response('ok');
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const uid = url.searchParams.get('uid') || '';
    const pair = Object.values(new WebSocketPair());
    const client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server, [uid]);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) continue;
      try { other.send(typeof message === 'string' ? message : '{}'); } catch (e) {}
    }
  }

  async webSocketClose(ws) { try { ws.close(); } catch (e) {} }
}























