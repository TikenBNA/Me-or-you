import { signData, dataCheckString } from '../src/validate.js';
import fs from 'node:fs';
const BASE='https://ktebe-api.tikenbna.workers.dev';
const env={}; for(const line of fs.readFileSync('.env','utf8').split(/\r?\n/)){const t=line.trim();if(!t||t.startsWith('#'))continue;const i=t.indexOf('=');if(i<1)continue;env[t.slice(0,i).trim()]=t.slice(i+1).trim();}
const now=Math.floor(Date.now()/1000);
async function init(user){
  const p=new URLSearchParams({auth_date:String(now),query_id:'AAH',user:JSON.stringify(user)});
  p.set('hash', await signData(dataCheckString(p.toString()), env.TELEGRAM_BOT_TOKEN));
  return p.toString();
}
const A = await init({id:333333, first_name:'Проверка', username:'check_user'});
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
async function post(path, body, headers={}){
  const r=await fetch(BASE+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  return {status:r.status, json: await r.json().catch(()=>null)};
}
const s = await post('/api/selfie', {initData:A, name:'Кнопки', age:30, city:'Минск', photo:PNG});
console.log('заявка:', s.status, s.json && s.json.id);
const me1 = await fetch(BASE+'/api/me',{headers:{'X-Init-Data':A}}).then(r=>r.json());
console.log('статус до:', me1.verifyStatus);
const secret = fs.readFileSync(process.env.TEMP + '\\verify_secret.txt','utf8').trim();
const cb = await post('/api/tg-verify', { callback_query: { id:'1', data:'s:approve:'+s.json.id, message:{ chat:{id:869958967}, message_id:1 } } }, { 'X-Telegram-Bot-Api-Secret-Token': secret });
console.log('callback approve:', cb.status);
await new Promise(r=>setTimeout(r,800));
const me2 = await fetch(BASE+'/api/me',{headers:{'X-Init-Data':A}}).then(r=>r.json());
console.log('статус после:', me2.verifyStatus);
const bad = await post('/api/tg-verify', { callback_query: { id:'2', data:'s:reject:x' } }, { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' });
console.log('без секрета:', bad.status);
await post('/api/delete', {initData:A});
console.log('уборка: ок');
