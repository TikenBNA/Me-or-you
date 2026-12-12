import { validateInitData, signData, dataCheckString } from '../src/validate.js';
import assert from 'node:assert/strict';

const TOKEN = '123456789:AAHtest_token_for_hmac';
const now = Math.floor(Date.now() / 1000);

const user = { id: 42, first_name: 'Артём', username: 'artem', language_code: 'ru' };

async function makeInitData(fields) {
  const params = new URLSearchParams(fields);
  const hash = await signData(dataCheckString(params.toString()), TOKEN);
  params.set('hash', hash);
  return params.toString();
}

const valid = await makeInitData({ auth_date: now, query_id: 'AAH', user: JSON.stringify(user) });
const ok = await validateInitData(valid, TOKEN, 86400);
assert.equal(ok.ok, true, 'валидная подпись должна проходить');
assert.equal(ok.user.id, 42);
assert.equal(ok.user.username, 'artem');

const tampered = valid.replace('%22id%22%3A42', '%22id%22%3A43');
const bad = await validateInitData(tampered, TOKEN, 86400);
assert.equal(bad.ok, false, 'подмена user должна ломать подпись');
assert.equal(bad.error, 'bad_signature');

const old = await makeInitData({ auth_date: now - 90000, user: JSON.stringify(user) });
const expired = await validateInitData(old, TOKEN, 86400);
assert.equal(expired.ok, false, 'старый auth_date должен истекать');
assert.equal(expired.error, 'expired');

assert.equal((await validateInitData('', TOKEN)).error, 'empty');
assert.equal((await validateInitData(valid, '')).error, 'no_token');
assert.equal((await validateInitData('auth_date=1', TOKEN)).error, 'no_hash');

const otherToken = await validateInitData(valid, TOKEN + 'x', 86400);
assert.equal(otherToken.ok, false, 'чужой токен не должен проходить');

console.log('ok: 7 проверок пройдено');
console.log('пример initData:', valid.slice(0, 80) + '…');
