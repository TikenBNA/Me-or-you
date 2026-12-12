import { signData, dataCheckString } from '../src/validate.js';
import fs from 'node:fs';
const BASE='https://ktebe-api.tikenbna.workers.dev';
const env={}; for(const line of fs.readFileSync('.env','utf8').split(/\r?\n/)){const t=line.trim();if(!t||t.startsWith('#'))continue;const i=t.indexOf('=');if(i<1)continue;env[t.slice(0,i).trim()]=t.slice(i+1).trim();}
const now=Math.floor(Date.now()/1000);
const p=new URLSearchParams({auth_date:String(now),query_id:'AAH',user:JSON.stringify({id:111111,first_name:'Тест',username:'test_a'})});
p.set('hash', await signData(dataCheckString(p.toString()), env.TELEGRAM_BOT_TOKEN));
const initData=p.toString();
for (const path of ['/api/ws-ticket','/api/auth']) {
  const r = await fetch(BASE+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData})});
  console.log(path, r.status, (await r.text()).slice(0,300));
}
