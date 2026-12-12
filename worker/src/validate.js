// Проверка Telegram initData по алгоритму из документации:
// secret = HMAC_SHA256(key="WebAppData", msg=bot_token)
// hash   = hex(HMAC_SHA256(key=secret, msg=data_check_string))

const enc = new TextEncoder();

export const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return new Uint8Array(sig);
}

export async function signData(dataCheckString, botToken) {
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  return toHex(await hmac(secret, dataCheckString));
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function dataCheckString(initData) {
  const params = new URLSearchParams(initData);
  params.delete('hash');
  return [...params.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export async function validateInitData(initData, botToken, maxAgeSec = 86400) {
  if (typeof initData !== 'string' || !initData) return { ok: false, error: 'empty' };
  if (!botToken) return { ok: false, error: 'no_token' };

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return { ok: false, error: 'no_hash' };

  const checkString = dataCheckString(initData);
  const expected = await signData(checkString, botToken);
  if (!safeEqual(expected, hash)) return { ok: false, error: 'bad_signature' };

  const authDate = Number(params.get('auth_date') || 0);
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (maxAgeSec > 0 && (!authDate || age > maxAgeSec)) return { ok: false, error: 'expired' };

  let user = null;
  try { user = JSON.parse(params.get('user') || 'null'); } catch (e) { user = null; }
  if (!user || !user.id) return { ok: false, error: 'no_user' };

  return { ok: true, user, authDate, age };
}
