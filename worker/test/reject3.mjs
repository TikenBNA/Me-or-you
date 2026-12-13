import { signData, dataCheckString } from '../src/validate.js';
import fs from 'node:fs';
const BASE='https://ktebe-api.tikenbna.workers.dev';
const env={}; for(const line of fs.readFileSync('.env','utf8').split(/\r?\n/)){const t=line.trim();if(!t||t.startsWith('#'))continue;const i=t.indexOf('=');if(i<1)continue;env[t.slice(0,i).trim()]=t.slice(i+1).trim();}
const now=Math.floor(Date.now()/1000);
const p=new URLSearchParams({auth_date:String(now),query_id:'AAH',user:JSON.stringify({id:333333,first_name:'Проверка',username:'check_user'})});
p.set('hash', await signData(dataCheckString(p.toString()), env.TELEGRAM_BOT_TOKEN));
const A=p.toString();
for (let i=0;i<5;i++){
  await new Promise(r=>setTimeout(r,12000));
  const me = await fetch(BASE+'/api/me',{headers:{'X-Init-Data':A}}).then(r=>r.json());
  console.log(`через ${(i+1)*12}с:`, me.verifyStatus, '|', me.reason);
  if(me.verifyStatus !== 'none') break;
}
const d = await fetch(BASE+'/api/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData:A})});
console.log('уборка:', d.status);
