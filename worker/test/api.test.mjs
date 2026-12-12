import worker from '../src/index.js';
import { signData, dataCheckString } from '../src/validate.js';
import assert from 'node:assert/strict';

const TOKEN = '123456789:AAHtest_token_for_hmac';
const now = Math.floor(Date.now() / 1000);

async function initDataFor(user) {
  const params = new URLSearchParams({ auth_date: String(now), query_id: 'AAH', user: JSON.stringify(user) });
  params.set('hash', await signData(dataCheckString(params.toString()), TOKEN));
  return params.toString();
}

function makeKV() {
  const map = new Map();
  return {
    map,
    async get(k, type) {
      const v = map.get(k);
      if (v == null) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { map.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [...map.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name }));
      return { keys, list_complete: true, cursor: null };
    }
  };
}

const store = makeKV();
const env = { BOT_TOKEN: TOKEN, ADMIN_USERNAME: 'LadnoVac', ALLOWED_ORIGIN: '*', MAX_AGE_SEC: '86400', KV: store };

const adminInit = await initDataFor({ id: 1, first_name: 'Модератор', username: 'LadnoVac' });
const userInit = await initDataFor({ id: 2, first_name: 'Артём', username: 'artem' });

async function call(path, { body, initData, method = 'POST' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (initData) headers['X-Init-Data'] = initData;
  const res = await worker.fetch(new Request('https://api.test' + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined
  }), env);
  return { status: res.status, json: await res.json() };
}

// 1. без входа
assert.equal((await call('/api/selfie', { body: { name: 'X' } })).status, 401);

// 2. селфи с фото
const PHOTO = 'data:image/jpeg;base64,' + 'A'.repeat(200);
const submitted = await call('/api/selfie', { body: { initData: userInit, name: 'Артём', age: 29, city: 'Минск', photo: PHOTO } });
assert.equal(submitted.status, 200);
assert.equal(store.map.size, 1);

// 3. очередь только для админа
assert.equal((await call('/api/admin/selfies', { initData: userInit, method: 'GET' })).status, 403);
const queue = await call('/api/admin/selfies', { initData: adminInit, method: 'GET' });
assert.equal(queue.status, 200);
assert.equal(queue.json.items.length, 1);
assert.equal(queue.json.items[0].photo, PHOTO);

// 4. одобрение и статус
const approve = await call('/api/admin/selfie', { body: { initData: adminInit, id: queue.json.items[0].id, decision: 'approved' } });
assert.equal(approve.status, 200);
const me = await call('/api/me', { initData: userInit, method: 'GET' });
assert.equal(me.json.verifyStatus, 'approved');

// 5. жалоба с перепиской
const report = await call('/api/report', {
  body: { initData: userInit, toId: 9, toUsername: 'timur', reason: 'Не пришёл на встречу', transcript: [{ who: 'them', text: 'Привет' }] }
});
assert.equal(report.status, 200);

// 6. список и блокировка
const reports = await call('/api/admin/reports', { initData: adminInit, method: 'GET' });
assert.equal(reports.json.items.length, 1);
assert.equal(reports.json.items[0].transcript.length, 1);

const block = await call('/api/admin/report', { body: { initData: adminInit, id: reports.json.items[0].id, action: 'block' } });
assert.equal(block.status, 200);
assert.ok(await store.get('block:9', 'json'), 'блокировка должна записаться');

// 7. большой файл не проходит
const big = await call('/api/selfie', { body: { initData: userInit, photo: 'data:image/jpeg;base64,' + 'A'.repeat(500000) } });
assert.equal(big.status, 413);

console.log('ok: 12 проверок API на KV пройдено');
