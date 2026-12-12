import { signData, dataCheckString } from '../src/validate.js';
import fs from 'node:fs';
const BASE = 'https://ktebe-api.tikenbna.workers.dev';
const env = {};
for (const line of fs.readFileSync('.env','utf8').split(/\r?\n/)) {
  const t = line.trim(); if(!t || t.startsWith('#')) continue;
  const i = t.indexOf('='); if(i<1) continue; env[t.slice(0,i).trim()] = t.slice(i+1).trim();
}
const TOKEN = env.TELEGRAM_BOT_TOKEN;
const now = Math.floor(Date.now()/1000);
async function init(user){
  const p = new URLSearchParams({ auth_date:String(now), query_id:'AAH', user: JSON.stringify(user) });
  p.set('hash', await signData(dataCheckString(p.toString()), TOKEN));
  return p.toString();
}
const A = await init({ id: 111111, first_name:'Тест', username:'test_a' });
const B = await init({ id: 222222, first_name:'Тестб', username:'test_b' });

async function post(path, body){
  const r = await fetch(BASE+path, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(()=>null) };
}

const t = await post('/api/ws-ticket', { initData: B });
if(!t.json || !t.json.ok){ console.log('тикет не получен', t); process.exit(1); }
const wsUrl = BASE.replace('https','wss') + '/api/ws?ticket=' + encodeURIComponent(t.json.ticket) + '&peer=111111';
const ws = new WebSocket(wsUrl);
let got = false;
ws.onmessage = (ev) => { try { if(JSON.parse(ev.data).type === 'msg') got = true; } catch(e){} };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; setTimeout(()=>rej(new Error('timeout')), 8000); });
console.log('WebSocket открыт');

await post('/api/message', { initData: A, toId: 222222, text: 'пуш через DO' });
await new Promise(r => setTimeout(r, 2500));
console.log('событие доставлено:', got);
ws.close();
process.exitCode = got ? 0 : 1;

