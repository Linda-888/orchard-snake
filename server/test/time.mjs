// 要等很久才发生的事，把时钟拨快来测：输错锁十分钟、凭证半年作废、断线的位子 45 秒后让出来、没人的房间清掉
import{registerHooks}from'node:module';
registerHooks({resolve:(s,c,n)=>s==='cloudflare:workers'?{url:'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}',shortCircuit:true}:n(s,c)});
const{Account,Party}=await import('../src/index.js');
let bad=0;const eq=(w,a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b)){bad++;console.log('FAIL',w,a,b)}};
let now=1e12;Date.now=()=>now;const MIN=6e4,DAY=864e5;
const box=()=>{const m=new Map;let alarm=0;return{ctx:{id:{toString:()=>'f'.repeat(64)},storage:{get:async k=>structuredClone(m.get(k)),put:async(k,v)=>{m.set(k,structuredClone(v))},delete:async k=>m.delete(k),deleteAll:async()=>m.clear(),setAlarm:async t=>{alarm=t}},blockConcurrencyWhile:f=>f(),getWebSockets:()=>[]},m,alarm:()=>alarm}};
const b=box(),a=new Account(b.ctx,{}),K='k'.repeat(43),X='x'.repeat(43);
const t=await a.signup('Linda',K),secret=t.token.split('.')[1];
eq('raw key or ticket never stored',[...b.m.values()].some(v=>JSON.stringify(v).includes(K)||JSON.stringify(v).includes(secret)),false);
eq('signup race',(await Promise.all([a.signup('Linda',X),a.signup('Linda',X)])).map(r=>r.error),['taken','taken']);
const{nameOf}=await import('../src/ticket.js'),env={ACCOUNT:{idFromString:s=>{if(s!=='f'.repeat(64))throw new TypeError('not ours');return s},get:()=>a}};
eq('name from a real ticket',await nameOf(env,t.token),'Linda');for(const x of['',null,5,t.id+'.'+X,'0'.repeat(64)+'.'+secret,t.token+'x'])eq('no name for '+x,await nameOf(env,x),'');
for(let i=0;i<10;i++)eq('wrong '+i,(await a.login(X)).error,'wrong');
eq('locked even with the right one',(await a.login(K)).error,'many');eq('logged-in device unaffected',(await a.load(secret)).v,0);
now+=11*MIN;eq('open again',!!(await a.login(K)).token,true);
for(let i=0;i<9;i++)await a.login(X);eq('right one resets',!!(await a.login(K)).token,true);eq('counter gone',b.m.has('tries'),false);
now+=170*DAY;eq('170 days',(await a.load(secret)).v,0);now+=170*DAY;eq('used, so still good',(await a.load(secret)).v,0);now+=181*DAY;eq('181 idle days',(await a.load(secret)).error,'out');
for(let i=0;i<15;i++){now+=1000;await a.login(K)}eq('at most 10 tickets',Object.keys(b.m.get('tickets')).length,10);
// 房间：掉线的人位子留 45 秒，过后别人能坐；都走了，一小时后清空
const c=box(),live=[],sock=()=>{const w={got:[],send:s=>w.got.push(JSON.parse(s)),close(){},a:null,serializeAttachment(x){w.a=x},deserializeAttachment:()=>w.a};live.push(w);return w};c.ctx.getWebSockets=()=>[...live];
const r=new Party(c.ctx,{});await new Promise(f=>setTimeout(f,5));const hi=async(w,k,o={})=>{await r.webSocketMessage(w,JSON.stringify({t:'hi',key:k.repeat(22),...o}));return w.got.at(-1)};
const h=sock(),g=sock();eq('host',(await hi(h,'h',{make:true,n:4})).you,'s0');eq('friend',(await hi(g,'g')).you,'s1');
live.splice(live.indexOf(h),1);await r.webSocketClose(h,1006);eq('seat kept',[Object.keys(r.d.seats),r.d.boss,c.alarm()-now],[['s0','s1'],'s0',45e3]);
now+=44e3;const h2=sock();eq('back in time',(await hi(h2,'h')).you,'s0');live.splice(live.indexOf(h2),1);await r.webSocketClose(h2,1006);
now+=45e3;await r.alarm();eq('seat free, friend leads',[Object.keys(r.d.seats),r.d.boss],[['s1'],'s1']);eq('someone new sits there',(await hi(sock(),'n')).you,'s0');
now+=25*36e5;await r.alarm();eq('room with people stays',Object.keys(r.d.seats).length,2);
for(const w of[...live]){live.splice(live.indexOf(w),1);await r.webSocketClose(w,1000)}now+=45e3;await r.alarm();eq('all gone: an hour more',[Object.keys(r.d.seats).length,c.alarm()-now],[0,36e5]);now+=36e5;await r.alarm();eq('room cleared',[c.m.size,r.d],[0,null]);
console.log(bad?bad+' failed':'time checks ok');process.exit(bad?1:0);
