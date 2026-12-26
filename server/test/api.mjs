// 对着正在运行的服务测一遍：node test/api.mjs [地址] [网站来源]
const API=process.argv[2]||'http://127.0.0.1:8794',FROM=process.argv[3]||'http://127.0.0.1:8795';
let bad=0,n=0;const eq=(what,a,b)=>{n++;if(JSON.stringify(a)!==JSON.stringify(b)){bad++;console.log('FAIL',what,'\n  got ',JSON.stringify(a),'\n  want',JSON.stringify(b))}};
const call=async(method,path,body,token,from=FROM)=>{const r=await fetch(API+path,{method,headers:{Origin:from,...token?{Authorization:'Bearer '+token}:{}},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)});const t=await r.text();let j;try{j=JSON.parse(t)}catch{j=t}return[r.status,j,r.headers]};
const key=c=>c.repeat(43),tag=Math.random().toString(36).slice(2,8),W=ms=>new Promise(r=>setTimeout(r,ms));
const code=()=>Array.from({length:6},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random()*32|0]).join('');

async function accounts(){
  const A='Li'+tag;
  let[s,a]=await call('POST','/signup',{name:A,key:key('a')});eq('signup',[s,a.name,/^[0-9a-f]{64}\.[\w-]{43}$/.test(a.token),a.token?.startsWith(a.id)],[200,A,true,true]);
  eq('taken, other case',(await call('POST','/signup',{name:A.toUpperCase(),key:key('b')})).slice(0,2),[409,{error:'taken'}]);
  let[s2,b]=await call('POST','/login',{name:A.toUpperCase(),key:key('a')});eq('login other device',[s2,b.id===a.id,b.name,b.token!==a.token],[200,true,A,true]);
  eq('wrong',(await call('POST','/login',{name:A,key:key('x')})).slice(0,2),[401,{error:'wrong'}]);
  eq('nobody',(await call('POST','/login',{name:'no'+tag,key:key('x')})).slice(0,2),[401,{error:'wrong'}]);
  for(const x of['a','','a b','abcdefghijklm','<b>x','a@b',null,5])eq('name '+x,(await call('POST','/signup',{name:x,key:key('a')})).slice(0,2),[400,{error:'name'}]);
  eq('short key',(await call('POST','/signup',{name:'zz'+tag,key:'123456'})).slice(0,2),[400,{error:'bad'}]);
  eq('empty',(await call('GET','/progress',undefined,a.token)).slice(0,2),[200,{data:null,v:0}]);
  eq('save',(await call('PUT','/progress',{data:{x:1},v:0},a.token)).slice(0,2),[200,{v:1}]);
  eq('seen by other device',(await call('GET','/progress',undefined,b.token)).slice(0,2),[200,{data:{x:1},v:1}]);
  eq('stale save',(await call('PUT','/progress',{data:{x:9},v:0},b.token)).slice(0,2),[409,{error:'old',data:{x:1},v:1}]);
  eq('two at once',(await Promise.all([1,2,3,4].map(i=>call('PUT','/progress',{data:{i},v:1},a.token)))).map(r=>r[0]).sort(),[200,409,409,409]);
  for(const[w,p,d]of[['array','/progress',{data:[1],v:1}],['no v','/progress',{data:{}}],['huge','/progress',{data:{x:'y'.repeat(17000)},v:1}],['elsewhere','/other',{data:{},v:0}],['not json','/progress','{'],['null','/progress','null']])eq(w,(await call('PUT',p,d,a.token)).slice(0,2),[400,{error:'bad'}]);
  eq('no ticket',(await call('GET','/progress')).slice(0,2),[401,{error:'out'}]);
  eq('forged',(await call('GET','/progress',undefined,a.id+'.'+key('z'))).slice(0,2),[401,{error:'out'}]);
  eq('strange id',(await call('GET','/progress',undefined,'0'.repeat(64)+'.'+key('z'))).slice(0,2),[401,{error:'out'}]);
  eq('logout',(await call('POST','/logout',{},a.token)).slice(0,2),[200,{ok:true}]);
  eq('ticket gone',(await call('GET','/progress',undefined,a.token))[0],401);eq('other stays',(await call('GET','/progress',undefined,b.token))[0],200);
  eq('foreign site',(await call('GET','/progress',undefined,b.token,'https://evil.example'))[0],403);
  const o=await call('OPTIONS','/progress');eq('preflight',[o[0],o[2].get('access-control-allow-origin'),/PUT/.test(o[2].get('access-control-allow-methods'))],[204,FROM,true]);
}
// 无尽模式的排行榜：长度跟着进度一起存，变长了才更新
async function board(){
  const top=async t=>(await call('GET','/board',undefined,t))[1],put=async(p,len,v)=>(await call('PUT','/progress',{data:{open:1,times:{},best:{endless:len}},v},p.token))[0];
  const[a,b,c]=await Promise.all(['a','b','c'].map(async x=>(await call('POST','/signup',{name:x+'_'+tag,key:key(x)}))[1])),base=7000+Math.floor(Math.random()*2000);
  eq('nobody logged in',[(await call('GET','/board'))[0],Array.isArray((await top()).top),(await top()).me],[200,true,null]);eq('not played yet',(await top(a.token)).me,null);
  await put(a,base,0);await put(b,base+1,0);const n=(await top(b.token)).me.rank;
  eq('in order',[(await top(b.token)).me,(await top(a.token)).me],[{len:base+1,rank:n},{len:base,rank:n+1}]);
  if(n<20)eq('name and length, no id',(await top()).top[n-1],[b.name,base+1]);
  await put(c,base,0);eq('same length, first come first',(await top(c.token)).me.rank,n+2);
  await put(a,base-5,1);eq('shorter changes nothing',(await top(a.token)).me,{len:base,rank:n+1});
  await put(a,base+2,2);eq('longer moves up',[(await top(a.token)).me,(await top(b.token)).me.rank],[{len:base+2,rank:n},n+1]);
  let v=1;for(const x of[1e6,-3,99999,base+50.5,'9000',null,5])eq('odd length '+x,[await put(c,x,v++),(await top(c.token)).me.len],[200,base]);
  eq('at most 20',(await top()).top.length<=20,true);eq('forged ticket still sees the board',(await call('GET','/board',undefined,'x.y'))[0],200);eq('foreign site',(await call('GET','/board',undefined,'','https://evil.example'))[0],403);
}
const r=await Promise.allSettled([accounts(),board()]);for(const x of r)if(x.status==='rejected'){bad++;console.log('CRASH',x.reason)}
console.log(bad?bad+' of '+n+' failed':n+' checks ok');process.exit(bad?1:0);
