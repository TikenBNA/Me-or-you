import { signData, dataCheckString } from '../src/validate.js';
import fs from 'node:fs';

const BASE = 'https://ktebe-api.tikenbna.workers.dev';
const env = {};
for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i < 1) continue;
  env[t.slice(0, i).trim()] = t.slice(i + 1).trim();
}
const TOKEN = env.TELEGRAM_BOT_TOKEN;
const now = Math.floor(Date.now() / 1000);

async function initDataFor(user) {
  const p = new URLSearchParams({ auth_date: String(now), query_id: 'AAH', user: JSON.stringify(user) });
  p.set('hash', await signData(dataCheckString(p.toString()), TOKEN));
  return p.toString();
}

const A = await initDataFor({ id: 111111, first_name: 'Тест', username: 'test_a' });
const B = await initDataFor({ id: 222222, first_name: 'Тестб', username: 'test_b' });
const ADMIN = await initDataFor({ id: 869958967, first_name: 'Модератор', username: 'ladnovac' });

async function call(path, { body, initData, method = 'POST' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (initData) headers['X-Init-Data'] = initData;
  const res = await fetch(BASE + path, {
    method, headers, body: body ? JSON.stringify(Object.assign({ initData }, body)) : undefined
  });
  let j = null;
  try { j = await res.json(); } catch (e) {}
  return { status: res.status, json: j };
}

const ok = [];
const fail = [];
const check = (name, cond, extra = '') => (cond ? ok : fail).push(name + (extra ? ' — ' + extra : ''));

const health = await call('/api/health', { method: 'GET' });
check('health 200', health.status === 200);

const bad = await call('/api/auth', { body: { initData: 'auth_date=1&hash=x' } });
check('подделка отклонена 401', bad.status === 401);

const authA = await call('/api/auth', { body: { initData: A } });
check('вход тестового A', authA.status === 200 && authA.json.user.id === 111111);

await call('/api/profile', { body: { initData: A, name: 'Тест', age: 29, gender: 'm', seeking: 'f', city: 'Минск', tags: ['флирт', 'юмор'] } });
await call('/api/profile', { body: { initData: B, name: 'Тестб', age: 27, gender: 'f', seeking: 'm', city: 'Минск', tags: ['флирт', 'нежность'] } });

const feed = await call('/api/feed', { initData: A, method: 'GET' });
const bInFeed = (feed.json.items || []).find(x => x.id === 222222);
check('профиль B виден в ленте A', !!bInFeed);

const like1 = await call('/api/like', { body: { initData: A, toId: 222222 } });
const like2 = await call('/api/like', { body: { initData: B, toId: 111111 } });
check('первый лайк без мэтча', like1.json && like1.json.matched === false);
check('взаимный лайк даёт мэтч', like2.json && like2.json.matched === true);

const matches = await call('/api/matches', { initData: A, method: 'GET' });
check('мэтч в списке A', (matches.json.items || []).some(m => m.id === 222222));

const sent = await call('/api/message', { body: { initData: A, toId: 222222, text: 'Привет, как вечер?' } });
check('сообщение отправлено', sent.status === 200);

const inbox = await call('/api/messages?peer=111111&since=0', { initData: B, method: 'GET' });
check('сообщение дошло до B', (inbox.json.items || []).some(m => m.text === 'Привет, как вечер?' && m.from === 111111));

const adminQueue = await call('/api/admin/selfies', { initData: ADMIN, method: 'GET' });
check('админка: очередь селфи доступна', adminQueue.status === 200, 'заявок: ' + (adminQueue.json.items || []).length);

const stats = await call('/api/admin/stats', { initData: ADMIN, method: 'GET' });
check('админка: сводка', stats.status === 200 && Array.isArray(stats.json.days), 'профилей: ' + (stats.json.totals || {}).profiles);

const forbidden = await call('/api/admin/selfies', { initData: A, method: 'GET' });
check('не-админ получает 403', forbidden.status === 403);

const noauth = await call('/api/feed', { method: 'GET' });
check('без подписи 401', noauth.status === 401);

// уборка тестовых аккаунтов
await call('/api/delete', { body: { initData: A } });
await call('/api/delete', { body: { initData: B } });

console.log('=== ПРОЙДЕНО (' + ok.length + ') ===');
ok.forEach(n => console.log('  ✓ ' + n));
if (fail.length) {
  console.log('=== ПРОВАЛЕНО (' + fail.length + ') ===');
  fail.forEach(n => console.log('  ✗ ' + n));
  process.exitCode = 1;
}

