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
async function post(path, body){
  const r=await fetch(BASE+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {status:r.status, json: await r.json().catch(()=>null)};
}
const s = await post('/api/selfie', {initData:A, name:'Проверка бота', age:30, city:'Минск', photo:PNG});
console.log('селфи:', s.status, JSON.stringify(s.json));
// уборка
const d = await post('/api/delete', {initData:A});
console.log('удаление тестового:', d.status);

