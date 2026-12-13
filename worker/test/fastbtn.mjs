import { signData, dataCheckString } from '../src/validate.js';
import fs from 'node:fs';
const BASE='https://ktebe-api.tikenbna.workers.dev';
const env={}; for(const line of fs.readFileSync('.env','utf8').split(/\r?\n/)){const t=line.trim();if(!t||t.startsWith('#'))continue;const i=t.indexOf('=');if(i<1)continue;env[t.slice(0,i).trim()]=t.slice(i+1).trim();}
const now=Math.floor(Date.now()/1000);
const p=new URLSearchParams({auth_date:String(now),query_id:'AAH',user:JSON.stringify({id:555555,first_name:'Тест',username:'test_btn'})});
p.set('hash', await signData(dataCheckString(p.toString()), env.TELEGRAM_BOT_TOKEN));
const A=p.toString();
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const post = async (path, body, headers={}) => {
  const r=await fetch(BASE+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  return {status:r.status, json: await r.json().catch(()=>null)};
};
const s = await post('/api/selfie', {initData:A, name:'Кнопка', age:30, city:'Минск', photo:PNG});
const secret = fs.readFileSync(process.env.TEMP + '\\verify_secret.txt','utf8').trim();
const H = { 'X-Telegram-Bot-Api-Secret-Token': secret };
const t0=Date.now();
const ap = await post('/api/tg-verify', { callback_query: { id:'77', data:'s:approve:'+s.json.id, message:{chat:{id:869958967},message_id:1} } }, H);
console.log('approve:', ap.status, `за ${Date.now()-t0}мс`, JSON.stringify(ap.json));
const me = await fetch(BASE+'/api/me',{headers:{'X-Init-Data':A}}).then(r=>r.json());
console.log('статус:', me.verifyStatus);
const t1=Date.now();
const rj = await post('/api/tg-verify', { callback_query: { id:'78', data:'s:reject:'+s.json.id, message:{chat:{id:869958967},message_id:1} } }, H);
console.log('меню причин:', rj.status, `за ${Date.now()-t1}мс`);
await post('/api/delete', {initData:A});
console.log('уборка: ок');
