import worker from '../src/index.js';
import { signData, dataCheckString } from '../src/validate.js';
import assert from 'node:assert/strict';

const TOKEN = '123456789:AAHtest_token_for_hmac';
const now = Math.floor(Date.now() / 1000);

async function initDataFor(user) {
  const params = new URLSearchParams({
    auth_date: String(now),
    query_id: 'AAH',
    user: JSON.stringify(user),
  });
  params.set('hash', await signData(dataCheckString(params.toString()), TOKEN));
  return params.toString();
}

const env = { BOT_TOKEN: TOKEN, ADMIN_USERNAME: 'LadnoVac', ALLOWED_ORIGIN: '*', MAX_AGE_SEC: '86400' };

async function call(path, body, method = 'POST') {
  const req = new Request('https://api.test' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env);
  return { status: res.status, json: await res.json() };
}

const adminInit = await initDataFor({ id: 1, first_name: 'Модератор', username: 'LadnoVac' });
const userInit = await initDataFor({ id: 2, first_name: 'Артём', username: 'artem' });

const admin = await call('/api/auth', { initData: adminInit });
assert.equal(admin.status, 200);
assert.equal(admin.json.ok, true);
assert.equal(admin.json.admin, true, 'модератор должен получать admin:true');

const user = await call('/api/auth', { initData: userInit });
assert.equal(user.json.admin, false, 'обычный пользователь не админ');

const bad = await call('/api/auth', { initData: userInit.replace('%22id%22%3A2', '%22id%22%3A3') });
assert.equal(bad.status, 401);
assert.equal(bad.json.error, 'bad_signature');

const health = await call('/api/health', null, 'GET');
assert.equal(health.status, 200);
assert.equal(health.json.ok, true);

const cors = await worker.fetch(new Request('https://api.test/api/health', {
  method: 'OPTIONS',
  headers: { Origin: 'https://tikenbna.github.io' },
}), env);
assert.equal(cors.status, 204);
assert.ok(cors.headers.get('access-control-allow-origin'));

console.log('ok: 5 проверок API пройдено');
