// Orchard Snake 的服务：账号、关卡进度、和朋友一起玩的房间（房间在 party.js）。
// 账号只有用户名和密码。密码在玩家的浏览器里就先打乱了，这里收不到原文，存的是再打乱一次的结果。
import{DurableObject}from'cloudflare:workers';
import{openTicket}from'./ticket.js';
export{Party}from'./party.js';

const NAME=/^[\p{L}\p{M}\p{N}_-]{2,12}$/u,KEY=/^[A-Za-z0-9_-]{43}$/,CODE=/^[A-HJ-NP-Z2-9]{6}$/;
const DAY=864e5,MOST=16000;          // MOST：一份记录最多这么多字
const fold=n=>n.normalize('NFKC').toLowerCase();             // Linda 和 LINDA 是同一个人
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
const chance=n=>b64(crypto.getRandomValues(new Uint8Array(n)));
const mash=async s=>b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const same=(a,b)=>{let x=a.length^b.length;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return!x};

// ---------- 一个用户名一份：账号和他的游戏记录 ----------
export class Account extends DurableObject{
  async signup(name,key){
    const salt=chance(16),hash=await mash(salt+key);          // 先算好，查和存之间就不会被别人插队
    if(await this.ctx.storage.get('who'))return{error:'taken'};
    const who={name,salt,hash,made:Date.now()};
    await this.ctx.storage.put('who',who);
    return this.ticket(who);
  }
  async login(key){
    const s=this.ctx.storage,who=await s.get('who'),now=Date.now();
    if(!who)return{error:'wrong'};
    let t=await s.get('tries');if(!t||t.until<now)t={n:0,until:now+6e5};
    if(t.n>=10)return{error:'many'};                          // 十分钟里错了十次，先歇一会儿
    t.n++;await s.put('tries',t);                             // 先记一次，对了再抹掉
    if(!same(await mash(who.salt+key),who.hash))return{error:'wrong'};
    await s.delete('tries');
    return this.ticket(who);
  }
  async ticket(who){                                          // 登录凭证：每台设备一张，最多 10 张
    const secret=chance(32),h=await mash(secret),old=await this.ctx.storage.get('tickets')||{};
    const keep=Object.entries(old).sort((a,b)=>b[1]-a[1]).slice(0,9);
    await this.ctx.storage.put('tickets',Object.fromEntries([[h,Date.now()],...keep]));
    const id=this.ctx.id.toString();
    return{id,name:who.name,token:id+'.'+secret};
  }
  async holds(secret){                                        // 半年没用的凭证作废
    const h=await mash(secret),all=await this.ctx.storage.get('tickets'),last=all?.[h],now=Date.now();
    if(!last||now-last>180*DAY)return false;
    if(now-last>DAY){all[h]=now;await this.ctx.storage.put('tickets',all)}
    return true;
  }
  async whois(secret){return await this.holds(secret)?(await this.ctx.storage.get('who')).name:''}
  async logout(secret){
    const h=await mash(secret),all=await this.ctx.storage.get('tickets');
    if(all?.[h]){delete all[h];await this.ctx.storage.put('tickets',all)}
    return{ok:true};
  }
  async load(secret){
    if(!await this.holds(secret))return{error:'out'};
    return await this.ctx.storage.get('progress')||{data:null,v:0};
  }
  async save(secret,data,v){                                  // v 对不上，说明别的设备刚存过：把最新的给回去，合并好再来
    if(!await this.holds(secret))return{error:'out'};
    const now=await this.ctx.storage.get('progress')||{data:null,v:0};
    if(now.v!==v)return{error:'old',...now};
    await this.ctx.storage.put('progress',{data,v:v+1});
    return{v:v+1};
  }
}

// ---------- 门口：看是谁、要什么 ----------
const CODES={taken:409,old:409,wrong:401,out:401,many:429,name:400,bad:400};
export default{
  async fetch(req,env){
    const url=new URL(req.url),path=url.pathname.split('/').slice(1),from=req.headers.get('Origin')||'';
    if(!env.ORIGINS.split(' ').includes(from))return new Response(url.pathname==='/'?'ok':'not here',{status:url.pathname==='/'?200:403});
    const head={'Access-Control-Allow-Origin':from,'Vary':'Origin','Cache-Control':'no-store'};
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...head,'Access-Control-Allow-Methods':'GET, POST, PUT','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'86400'}});
    const say=o=>Response.json(o,{status:o.error?CODES[o.error]||400:200,headers:head});
    const ip=req.headers.get('CF-Connecting-IP')||'-',slow=async l=>!(await l.limit({key:ip})).success;
    try{
      if(path[0]==='party'){
        if(!CODE.test(path[1]||'')||req.headers.get('Upgrade')!=='websocket')return say({error:'bad'});
        if(await slow(env.ROOMS))return say({error:'many'});
        return env.PARTY.get(env.PARTY.idFromName(path[1])).fetch(req);
      }
      let body={};
      if(req.method!=='GET'){const t=await req.text();if(t.length>MOST+500)return say({error:'bad'});body=JSON.parse(t||'{}');if(!body||typeof body!=='object')return say({error:'bad'})}
      if(req.method==='POST'&&(path[0]==='signup'||path[0]==='login')){
        const{name,key}=body;
        if(typeof name!=='string'||!NAME.test(name.normalize('NFKC')))return say({error:'name'});
        if(typeof key!=='string'||!KEY.test(key))return say({error:'bad'});
        if(await slow(env.LOGINS))return say({error:'many'});
        const who=env.ACCOUNT.get(env.ACCOUNT.idFromName(fold(name)));
        return say(await(path[0]==='signup'?who.signup(name,key):who.login(key)));
      }
      const ticket=openTicket(env,(req.headers.get('Authorization')||'').replace(/^Bearer /,''));
      if(!ticket)return say({error:'out'});
      const{who,secret}=ticket;
      if(req.method==='POST'&&path[0]==='logout')return say(await who.logout(secret));
      if(path[0]==='progress'){
        if(req.method==='GET')return say(await who.load(secret));
        const{data,v}=body;
        if(req.method==='PUT'&&data&&typeof data==='object'&&!Array.isArray(data)&&Number.isInteger(v)&&JSON.stringify(data).length<=MOST)return say(await who.save(secret,data,v));
      }
      return say({error:'bad'});
    }catch(e){
      if(e instanceof SyntaxError)return say({error:'bad'});
      console.error(e?.message||e);
      return Response.json({error:'oops'},{status:500,headers:head});
    }
  }
};
