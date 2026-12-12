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

// минимальная заглушка D1: понимает только те запросы, что использует воркер
function makeDB() {
  const selfies = [], reports = [], users = [], blocks = [];
  const api = {
    prepare(sql) {
      let p = [];
      return {
        bind(...args) { p = args; return this; },
        async run() {
          if (sql.startsWith('INSERT INTO users')) users.push({ id: p[0], username: p[1] });
          else if (sql.startsWith('INSERT INTO selfies')) selfies.push({
            id: p[0], user_id: p[1], name: p[2], username: p[3], age: p[4],
            city: p[5], gesture: p[6], photo: p[7], status: p[8], created_at: p[9], reason: null
          });
          else if (sql.startsWith('INSERT INTO reports')) reports.push({
            id: p[0], from_id: p[1], from_username: p[2], to_id: p[3], to_username: p[4],
            reason: p[5], transcript: p[6], status: p[7], created_at: p[8], action: null
          });
          else if (sql.startsWith('UPDATE selfies')) {
            const s = selfies.find(x => x.id === p[3]);
            if (s) Object.assign(s, { status: p[0], reason: p[1], decided_at: p[2] });
          } else if (sql.startsWith('UPDATE reports')) {
            const r = reports.find(x => x.id === p[3]);
            if (r) Object.assign(r, { status: p[0], action: p[1], decided_at: p[2] });
          } else if (sql.startsWith('INSERT OR REPLACE INTO blocks')) {
            blocks.push({ user_id: p[0], username: p[1], reason: p[2] });
          }
          return { success: true };
        },
        async all() {
          if (sql.includes('FROM selfies')) return { results: selfies.filter(s => s.status === p[0]) };
          if (sql.includes('FROM reports')) return { results: reports.slice().sort((a, b) => b.created_at - a.created_at) };
          return { results: [] };
        },
        async first() {
          if (sql.includes('FROM selfies')) {
            const list = selfies.filter(s => s.user_id === p[0]);
            return list.length ? list[list.length - 1] : null;
          }
          return null;
        }
      };
    }
  };
  return { db: api, selfies, reports, blocks, users };
}

const store = makeDB();
const env = { BOT_TOKEN: TOKEN, ADMIN_USERNAME: 'LadnoVac', ALLOWED_ORIGIN: '*', MAX_AGE_SEC: '86400', DB: store.db };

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

// 1. селфи без входа
assert.equal((await call('/api/selfie', { body: { name: 'X' } })).status, 401);

// 2. селфи от пользователя
const PHOTO = 'data:image/jpeg;base64,' + 'A'.repeat(200);
const submitted = await call('/api/selfie', { body: { initData: userInit, name: 'Артём', age: 29, city: 'Минск', photo: PHOTO } });
assert.equal(submitted.status, 200);
assert.equal(store.selfies.length, 1);
assert.equal(store.selfies[0].status, 'pending');

// 3. очередь только для админа
assert.equal((await call('/api/admin/selfies', { initData: userInit, method: 'GET' })).status, 403);
const queue = await call('/api/admin/selfies', { initData: adminInit, method: 'GET' });
assert.equal(queue.status, 200);
assert.equal(queue.json.items.length, 1);
assert.equal(queue.json.items[0].name, 'Артём');
assert.equal(queue.json.items[0].photo, PHOTO, 'фото должно вернуться в админку');

// 4. одобрение
const approved = await call('/api/admin/selfie', { body: { initData: adminInit, id: store.selfies[0].id, decision: 'approved' } });
assert.equal(approved.status, 200);
assert.equal(store.selfies[0].status, 'approved');

// 5. статус пользователя
const me = await call('/api/me', { initData: userInit, method: 'GET' });
assert.equal(me.json.verifyStatus, 'approved');

// 6. жалоба
const reported = await call('/api/report', {
  body: { initData: userInit, toId: 9, toUsername: 'timur', reason: 'Не пришёл на встречу', transcript: [{ who: 'them', text: 'Привет' }] }
});
assert.equal(reported.status, 200);
assert.equal(store.reports.length, 1);

// 7. список жалоб и блокировка
const reports = await call('/api/admin/reports', { initData: adminInit, method: 'GET' });
assert.equal(reports.json.items.length, 1);
assert.equal(reports.json.items[0].transcript.length, 1);

const blocked = await call('/api/admin/report', { body: { initData: adminInit, id: store.reports[0].id, action: 'block', toId: 9, toUsername: 'timur' } });
assert.equal(blocked.status, 200);
assert.equal(store.reports[0].status, 'resolved');
assert.equal(store.blocks.length, 1);

console.log('ok: 10 проверок API с базой пройдено');

