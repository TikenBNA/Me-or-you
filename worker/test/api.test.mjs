import worker from '../src/index.js';
import { signData, dataCheckString } from '../src/validate.js';
import assert from 'node:assert/strict';

// уведомления в тестах не нужны
globalThis.fetch = async () => { throw new Error('offline'); };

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
const anna = await initDataFor({ id: 2, first_name: 'Анна', username: 'anna' });
const boris = await initDataFor({ id: 3, first_name: 'Борис', username: 'boris' });

async function call(path, { body, initData, method = 'POST' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (initData) headers['X-Init-Data'] = initData;
  const res = await worker.fetch(new Request('https://api.test' + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined
  }), env);
  return { status: res.status, json: await res.json() };
}

// --- профили и лента ---
await call('/api/profile', { body: { initData: anna, name: 'Анна', age: 27, gender: 'f', seeking: 'm', city: 'Минск', tags: ['флирт', 'нежность'] } });
await call('/api/profile', { body: { initData: boris, name: 'Борис', age: 30, gender: 'm', seeking: 'f', city: 'Минск', tags: ['флирт', 'юмор'] } });

const feed = await call('/api/feed', { initData: anna, method: 'GET' });
assert.equal(feed.status, 200);
assert.equal(feed.json.items.length, 1, 'в ленте только чужие профили');
assert.equal(feed.json.items[0].name, 'Борис');
assert.deepEqual(feed.json.items[0].tags, ['флирт', 'юмор']);

// --- модерация фото профиля ---
const PHOTO_B = 'data:image/jpeg;base64,' + 'B'.repeat(120);
await call('/api/profile', { body: { initData: boris, name: 'Борис', age: 30, gender: 'm', seeking: 'f', city: 'Минск', tags: ['флирт', 'юмор'], photo: PHOTO_B } });
const feedHidden = await call('/api/feed', { initData: anna, method: 'GET' });
assert.equal(feedHidden.json.items[0].photo, null, 'неодобренное фото скрыто');
const photoQueue = await call('/api/admin/photos', { initData: adminInit, method: 'GET' });
assert.equal(photoQueue.json.items.length, 1);
await call('/api/admin/photo', { body: { initData: adminInit, id: 3, decision: 'approved' } });
const feedShown = await call('/api/feed', { initData: anna, method: 'GET' });
assert.equal(feedShown.json.items[0].photo, PHOTO_B, 'одобренное фото видно');
// инкогнито: имя и фото скрыты, профиль в ленте остаётся
await call('/api/profile', { body: { initData: boris, name: 'Борис', age: 30, gender: 'm', seeking: 'f', city: 'Минск', tags: ['флирт'], incognito: true } });
const feedInc = await call('/api/feed', { initData: anna, method: 'GET' });
const incCard = feedInc.json.items.find(x => x.id === 3);
assert.ok(incCard, 'профиль остаётся в ленте');
assert.equal(incCard.name, 'Инкогнито', 'имя скрыто');
assert.equal(incCard.photo, null, 'фото скрыто');

// раскрытие имени в чате
const rev = await call('/api/reveal', { body: { initData: boris, toId: 2 } });
assert.equal(rev.status, 200);
const feedRev = await call('/api/feed', { initData: anna, method: 'GET' });
const revCard = feedRev.json.items.find(x => x.id === 3);
assert.equal(revCard.name, 'Борис', 'после раскрытия имя видно');
await call('/api/profile', { body: { initData: boris, name: 'Борис', age: 30, gender: 'm', seeking: 'f', city: 'Минск', tags: ['флирт'], incognito: false } });

// --- фильтр по городу ---
const feedMinsk = await call('/api/feed?city=Минск', { initData: anna, method: 'GET' });
assert.equal(feedMinsk.json.items.length, 1, 'Минск видит Минск');
const feedBrest = await call('/api/feed?city=Брест', { initData: anna, method: 'GET' });
assert.equal(feedBrest.json.items.length, 0, 'в Бресте пусто');

// --- взаимный лайк ---
const like1 = await call('/api/like', { body: { initData: anna, toId: 3 } });
assert.equal(like1.json.matched, false, 'первый лайк без ответа');
const like2 = await call('/api/like', { body: { initData: boris, toId: 2 } });
assert.equal(like2.json.matched, true, 'второй лайк создаёт мэтч');

const matchesAnna = await call('/api/matches', { initData: anna, method: 'GET' });
assert.equal(matchesAnna.json.items.length, 1);
assert.equal(matchesAnna.json.items[0].name, 'Борис');

// --- чаты только после проверки ---
const blockedMsg = await call('/api/message', { body: { initData: anna, toId: 3, text: 'до проверки' } });
assert.equal(blockedMsg.status, 403, 'без проверки писать нельзя');
assert.equal(blockedMsg.json.error, 'verify_required');

const selfiePhoto = 'data:image/jpeg;base64,' + 'A'.repeat(100);
await call('/api/selfie', { body: { initData: anna, name: 'Анна', age: 27, city: 'Минск', photo: selfiePhoto } });
const adminQueue = await call('/api/admin/selfies', { initData: adminInit, method: 'GET' });
assert.equal(adminQueue.status, 200);
await call('/api/admin/selfie', { body: { initData: adminInit, id: adminQueue.json.items[0].id, decision: 'approved' } });

// Борис тоже проходит проверку
await call('/api/selfie', { body: { initData: boris, name: 'Борис', age: 30, city: 'Минск', photo: selfiePhoto } });
const q2 = await call('/api/admin/selfies', { initData: adminInit, method: 'GET' });
for (const item of q2.json.items) {
  await call('/api/admin/selfie', { body: { initData: adminInit, id: item.id, decision: 'approved' } });
}

// --- сообщения ---
const sent = await call('/api/message', { body: { initData: anna, toId: 3, text: 'Привет! Как вечер?' } });
assert.equal(sent.status, 200);
await call('/api/message', { body: { initData: boris, toId: 2, text: 'Привет, свободен' } });

const inbox = await call('/api/messages?peer=3&since=0', { initData: anna, method: 'GET' });
assert.equal(inbox.json.items.length, 2);
assert.equal(inbox.json.items[0].text, 'Привет! Как вечер?');
assert.equal(inbox.json.items[1].from, 3);

const onlyNew = await call('/api/messages?peer=3&since=' + inbox.json.items[1].at, { initData: anna, method: 'GET' });
assert.equal(onlyNew.json.items.length, 0, 'since отсекает старое');

// --- лимит сообщений ---
let limited = false;
for (let i = 0; i < 25; i++) {
  const r = await call('/api/message', { body: { initData: anna, toId: 3, text: 'спам ' + i } });
  if (r.status === 429) { limited = true; break; }
}
assert.equal(limited, true, 'флуд должен упираться в лимит');

// --- статус после одобрения ---
const me = await call('/api/me', { initData: anna, method: 'GET' });
assert.equal(me.json.verifyStatus, 'approved');
assert.equal(me.json.profile.name, 'Анна');

// --- жалоба и блокировка ---
const rep = await call('/api/report', { body: { initData: anna, toId: 3, toUsername: 'boris', reason: 'Оскорбления', transcript: [{ who: 'them', text: '...' }] } });
assert.equal(rep.status, 200);
const reports = await call('/api/admin/reports', { initData: adminInit, method: 'GET' });
assert.equal(reports.json.items.length, 1);
await call('/api/admin/report', { body: { initData: adminInit, id: reports.json.items[0].id, action: 'block' } });
assert.ok(await store.get('block:3', 'json'));

const feedAfterBlock = await call('/api/feed', { initData: anna, method: 'GET' });
assert.equal(feedAfterBlock.json.items.length, 0, 'заблокированный пропадает из ленты');

// --- удаление аккаунта ---
await call('/api/delete', { body: { initData: boris } });
const feedAfterDelete = await call('/api/feed', { initData: anna, method: 'GET' });
assert.equal(feedAfterDelete.json.items.length, 0);

// --- люди и журнал ---
const users = await call('/api/admin/users', { initData: adminInit, method: 'GET' });
assert.equal(users.status, 200);
assert.ok(users.json.items.some(u => u.id === 2), 'Анна в списке');

const searchU = await call('/api/admin/users?q=анна', { initData: adminInit, method: 'GET' });
assert.equal(searchU.json.items.length, 1, 'поиск по имени');

const blockU = await call('/api/admin/user', { body: { initData: adminInit, id: 2, action: 'block' } });
assert.equal(blockU.status, 200);
assert.ok(await store.get('block:2', 'json'), 'блокировка записана');

const unblockU = await call('/api/admin/user', { body: { initData: adminInit, id: 2, action: 'unblock' } });
assert.equal(unblockU.status, 200);
assert.equal(await store.get('block:2', 'json'), null, 'блокировка снята');

const log = await call('/api/admin/log', { initData: adminInit, method: 'GET' });
assert.equal(log.status, 200);
assert.ok(log.json.items.some(e => e.action === 'user.block'), 'блокировка в журнале');
assert.ok(log.json.items.some(e => e.action === 'user.unblock'), 'разблокировка в журнале');
assert.ok(log.json.items.some(e => e.action === 'selfie.approve'), 'селфи в журнале');

// --- сводка ---
const stats = await call('/api/admin/stats', { initData: adminInit, method: 'GET' });
assert.equal(stats.status, 200);
assert.equal(stats.json.days.length, 7, 'семь дней в сводке');
assert.ok(stats.json.totals.profiles >= 1, 'профиль учтён');
assert.ok(stats.json.days.some(d => d.messages > 0), 'сообщения учтены');

// --- доступ ---
assert.equal((await call('/api/feed', { method: 'GET' })).status, 401);
assert.equal((await call('/api/admin/selfies', { initData: anna, method: 'GET' })).status, 403);

console.log('ok: 22 проверки API пройдено');








