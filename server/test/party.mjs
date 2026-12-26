// 贪吃蛇联机房间：node test/party.mjs [地址] [网站来源]
const API=process.argv[2]||'http://127.0.0.1:8794',FROM=process.argv[3]||'http://127.0.0.1:8795';
let bad=0,n=0;const eq=(what,a,b)=>{n++;if(JSON.stringify(a)!==JSON.stringify(b)){bad++;console.log('FAIL',what,'\n  got ',JSON.stringify(a),'\n  want',JSON.stringify(b))}};
const W=ms=>new Promise(r=>setTimeout(r,ms)),tag=Math.random().toString(36).slice(2,8),key=c=>c.repeat(22);
const code=()=>Array.from({length:6},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random()*32|0]).join('');
const open=[];
async function join(room,k,extra={}){
  const ws=new WebSocket(API.replace('http','ws')+'/party/'+room,{headers:{Origin:FROM}}),p={ws,all:[],text:[],say:m=>ws.send(typeof m==='string'?m:JSON.stringify(m)),get d(){return p.all.at(-1)}};open.push(ws);
  ws.onmessage=e=>{if(e.data[0]==='{')p.all.push(JSON.parse(e.data));else p.text.push(e.data)};p.closed=new Promise(r=>ws.onclose=e=>r(e.reason));
  p.next=async(f=()=>true)=>{for(let i=0;i<150;i++){const m=p.all.findLast(f);if(m)return m;await W(20)}throw new Error('timeout '+JSON.stringify(p.d))};
  p.line=async f=>{for(let i=0;i<100;i++){const m=p.text.find(f);if(m)return m;await W(20)}throw new Error('no line, got '+JSON.stringify(p.text.slice(-3)))};
  await new Promise((r,x)=>{ws.onopen=r;ws.onerror=()=>x(new Error('ws'))});p.say({t:'hi',key:key(k),...extra});p.hello=await p.next(m=>m.you||m.t==='no');return p;
}
async function seats(){
  const R=code(),a=await join(R,'a',{make:true,n:5});eq('made',[a.hello.you,a.hello.boss,a.hello.n,a.hello.go,a.hello.who,'key'in a.hello.who.s0],['s0','s0',5,null,{s0:{name:'',on:true}},false]);
  eq('code used',(await join(R,'z',{make:true})).hello,{t:'no',why:'used'});eq('no such room',(await join(code(),'b')).hello,{t:'no',why:'gone'});eq('bad key',(await join(R,'')).hello,{t:'no',why:'gone'});
  const reg=await(await fetch(API+'/signup',{method:'POST',headers:{Origin:FROM},body:JSON.stringify({name:'小'+tag,key:'k'.repeat(43)})})).json();
  const b=await join(R,'b',{token:reg.token,name:'Mallory'});eq('name comes from the account',b.hello.who.s1,{name:'小'+tag,on:true});
  const c=await join(R,'c',{token:reg.token.slice(0,-3)+'aaa',name:'小'+tag});eq('forged ticket has no name',c.hello.who.s2.name,'');
  b.say({t:'n',n:9});b.say({t:'go',n:9});await W(80);eq('only the host picks and starts',[a.d.n,a.d.go],[5,null]);
  a.say({t:'n',n:3});await c.next(m=>m.n===3);for(const x of[0,-1,1.5,'4',null,1e6])a.say({t:'n',n:x});await W(80);eq('odd levels',a.d.n,3);
  const more=await Promise.all(['d','e','f','g','h'].map(k=>join(R,k)));eq('eight seats, no two alike',new Set([a,b,c,...more].map(p=>p.hello.you)).size,8);
  eq('ninth',(await join(R,'i')).hello,{t:'no',why:'full'});
  more[0].say({t:'bye'});await a.next(m=>Object.keys(m.who).length===7);const i=await join(R,'i');eq('free seat taken again',i.hello.you,more[0].hello.you);
  // 刷新：同一个人回到自己的位子，房主也不变
  a.ws.close();await b.next(m=>m.who.s0?.on===false);eq('host keeps the room for a while',b.d.boss,'s0');const a2=await join(R,'a');eq('back in the same seat',[a2.hello.you,a2.hello.boss],['s0','s0']);
  const twice=await join(R,'a');eq('second window of one person',[twice.hello.you,await a2.closed],['s0','again']);
  twice.say({t:'bye'});await b.next(m=>!m.who.s0);eq('host left, next one leads',b.d.boss,'s1');
}
async function rounds(){
  const R=code(),a=await join(R,'a',{make:true,n:3}),b=await join(R,'b'),t0=Date.now();
  a.say('c1234567890123');eq('clock',/^c1234567890123 \d{13}$/.test(await a.line(x=>x[0]==='c')),true);
  a.say({t:'go',n:3});const go=(await b.next(m=>m.go)).go;eq('round',[go.n,go.size,Number.isInteger(go.seed),Math.abs(go.at-t0-6000)<800],[3,2,true,true]);
  const k=go.k;a.say(k+'\np120|0,0,0|aaa\nb120|bbb\nx1_2_0 500\ny3_4_1 600\nds0-1 0 -1 700 1,2,3');eq('passed on',await b.line(x=>x.startsWith('s0 ')),`s0 ${k}\np120|0,0,0|aaa\nb120|bbb\nx1_2_0 500\ny3_4_1 600\nds0-1 0 -1 700 1,2,3`);
  b.say(k+'\nbEVIL\nx<b> 1\nxok 1\nzzz\nd<x> 1 1 1 1\np9|1,1,1|c');eq('only what is allowed',await a.line(x=>x.startsWith('s1 ')),`s1 ${k}\nxok 1\np9|1,1,1|c`);
  a.text.length=0;b.say('rold\np1|');b.say('x'.repeat(20000));b.say('{');b.say('null');b.say('');await W(100);eq('old round and rubbish',a.text,[]);
  const c=await join(R,'c'),r=c.hello.r;eq('latecomer gets the state',[r.x,r.y,r.b,r.p.s0,r.p.s1,r.d],[{'1_2_0':500,ok:1},{'3_4_1':600},'b120|bbb','p120|0,0,0|aaa','p9|1,1,1|c',['ds0-1 0 -1 700 1,2,3']]);
  a.say({t:'on',v:false});await b.next(m=>m.boss==='s1');eq('host away in a round',b.d.who.s0.on,false);a.say({t:'on',v:true});await b.next(m=>m.who.s0.on);eq('lead stays where it went',b.d.boss,'s1');
  a.say(k+'\nbOLD');await W(60);eq('old host is quiet',b.text.some(x=>x.includes('OLD')),false);
  c.say(k+'\nw');await a.next(m=>m.won);b.say(k+'\nw');await W(80);eq('one winner',a.d.won,'s2');
  b.say({t:'go',n:3});const g2=(await a.next(m=>m.go&&m.go.k!==k)).go;eq('again starts sooner',[a.d.won,g2.at-Date.now()<3200],['',true]);
  b.say({t:'room'});await a.next(m=>m.go===null&&a.d===m);eq('back to the room',c.d.go??null,null);
  a.ws.close();b.ws.close();await c.next(m=>m===c.d&&m.who.s0?.on===false&&m.who.s1?.on===false);eq('last one leads',c.d.who.s0.on===false&&c.d.who.s2.on,true);
  // 太快的消息会被丢掉
  c.text.length=0;for(let i=0;i<200;i++)c.say('c1');await W(200);eq('flood',c.text.length<=60,true);
}
const r=await Promise.allSettled([seats(),rounds()]);for(const x of r)if(x.status==='rejected'){bad++;console.log('CRASH',x.reason)}
for(const w of open)w.close();
console.log(bad?bad+' of '+n+' failed':n+' checks ok');setTimeout(()=>process.exit(bad?1:0),100);
