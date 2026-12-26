// 贪吃蛇和朋友一起玩的房间，一个邀请码一份，最多 8 人。
// 每个人的设备管自己的蛇，房主的设备（boss）再管那些没人玩的蛇；这里记住谁坐哪个位子、玩到第几关，并把大家的消息转给其他人。
import{DurableObject}from'cloudflare:workers';
import{nameOf}from'./ticket.js';

const KEY=/^[A-Za-z0-9_-]{22}$/,SEATS=8,HOLD=45e3,HOUR=36e5,LASTS=45e3;
const BITE=/^([xy])([-\w]{1,24}) (-?\d{1,9})$/,FALL=/^d([-\w]{1,24}) -?\d{1,9} -?\d{1,9} -?\d{1,9} [-\d,]{0,600}$/;
export class Party extends DurableObject{
  // d：{n,boss,go,won,seats:{s0:{key,name,on,gone}}}。go 是正在玩的这一局 {k,n,seed,size,at}
  // r：这一局到现在发生了什么，给中途进来的人看。只放在内存里，丢了也不影响已经在玩的人
  constructor(ctx,env){
    super(ctx,env);this.r=this.blank();this.pace=new Map;
    ctx.blockConcurrencyWhile(async()=>{
      this.d=await ctx.storage.get('d')||null;
      if(!this.d)return;
      // 服务重启过：连接已经不在的人先算断线
      const here=new Set(ctx.getWebSockets().map(w=>w.deserializeAttachment()?.seat));
      for(const[s,x]of Object.entries(this.d.seats))if(!here.has(s)&&!x.gone){x.on=false;x.gone=Date.now()}
    });
  }
  blank(){return{p:{},b:'',x:{},y:{},d:{}}}
  fetch(){
    const[theirs,ours]=Object.values(new WebSocketPair);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
    this.ctx.acceptWebSocket(ours);
    return new Response(null,{status:101,webSocket:theirs});
  }
  view(){
    const{n,boss,go,won,seats}=this.d;
    return{t:'room',n,boss,go,won,who:Object.fromEntries(Object.entries(seats).map(([s,{name,on}])=>[s,{name,on}]))};
  }
  others(ws,text){for(const w of this.ctx.getWebSockets())if(w!==ws&&w.deserializeAttachment()?.seat)try{w.send(text)}catch{}}
  // 位子空出来、房主换人，都在这里算，再告诉所有人
  async settle(){
    const d=this.d,now=Date.now();
    for(const[s,x]of Object.entries(d.seats))if(x.gone&&now-x.gone>=HOLD){delete d.seats[s];delete this.r.p[s]}
    const all=Object.keys(d.seats).sort(),boss=d.seats[d.boss],live=d.go&&!d.won;
    // 房主走了，或者玩到一半切到后台：交给还在的第一个人
    if(!boss||live&&!boss.on)d.boss=all.find(s=>d.seats[s].on)||(boss?d.boss:all[0]||'');
    const gone=Object.values(d.seats).filter(x=>x.gone).map(x=>x.gone+HOLD);
    await this.ctx.storage.put('d',d);
    await this.ctx.storage.setAlarm(gone.length?Math.min(...gone):now+(all.length?24:1)*HOUR);
    this.others(null,JSON.stringify(this.view()));
  }
  async webSocketMessage(ws,text){
    if(typeof text!=='string'||text.length>12000)return;
    const now=Date.now(),p=this.pace.get(ws)||{at:now,n:0};if(now-p.at>1000){p.at=now;p.n=0}p.n++;this.pace.set(ws,p);if(p.n>60)return;
    if(text[0]==='c'){try{ws.send(/^c\d{1,16}$/.test(text)?text+' '+now:'c')}catch{}return}
    const seat=ws.deserializeAttachment()?.seat;
    if(text[0]!=='{'){if(seat&&this.d?.seats[seat])await this.frame(ws,seat,text);return}
    let m;try{m=JSON.parse(text)}catch{return}
    if(m.t==='hi')return this.hi(ws,m);
    const d=this.d,me=d?.seats[seat];if(!me)return;
    const boss=d.boss===seat;
    if(m.t==='on'&&typeof m.v==='boolean')me.on=m.v;
    else if(m.t==='n'&&boss&&Number.isInteger(m.n)&&m.n>0&&m.n<1e4)d.n=m.n;
    else if(m.t==='go'&&boss&&Number.isInteger(m.n)&&m.n>0&&m.n<1e4){
      // 同一关再来一次只等 3 秒，新的一关多留点时间看说明
      const again=d.go?.n===m.n;
      this.r=this.blank();d.n=m.n;d.won='';d.go={k:'r'+now.toString(36),n:m.n,seed:Math.floor(Math.random()*1e6),size:Object.keys(d.seats).length,at:now+(again?3000:6000)};
    }else if(m.t==='room'&&boss){this.r=this.blank();d.go=null;d.won=''}
    else if(m.t==='bye'){delete d.seats[seat];delete this.r.p[seat];ws.serializeAttachment(null);try{ws.close(1000,'bye')}catch{}}
    else return;
    return this.settle();
  }
  // 游戏里的消息，每行一件事。第一行是哪一局，过期的不要
  //   p 自己的蛇　b 没人玩的蛇（只有房主能发）　x 果子被吃了　y 桃子被看见了　d 有蛇撞死了　w 我完成了全部任务
  async frame(ws,seat,text){
    const d=this.d,r=this.r,[k,...lines]=text.split('\n'),now=Date.now(),pass=[];
    if(!d.go||d.won||k!==d.go.k)return;
    let won=false;
    for(const l of lines.slice(0,80)){
      const m=BITE.exec(l);
      if(m){if(Object.keys(r[m[1]]).length<6000)r[m[1]][m[2]]=+m[3];pass.push(l)}
      else if(l[0]==='p'&&l.length<1200){r.p[seat]=l;pass.push(l)}
      else if(l[0]==='b'&&d.boss===seat){r.b=l;pass.push(l)}
      else if(FALL.test(l)){for(const[id,x]of Object.entries(r.d))if(now-x.at>LASTS)delete r.d[id];r.d[FALL.exec(l)[1]]={at:now,l};pass.push(l)}
      else if(l==='w')won=true;
    }
    if(pass.length)this.others(ws,seat+' '+k+'\n'+pass.join('\n'));
    if(won){d.won=seat;await this.settle()}
  }
  async hi(ws,m){
    const no=why=>{try{ws.send(JSON.stringify({t:'no',why}));ws.close(1000,why)}catch{}};
    if(typeof m.key!=='string'||!KEY.test(m.key))return no('gone');
    // 名字从账号里查，不听客户端自己说，免得有人冒充
    const name=await nameOf(this.env,m.token).catch(()=>'');
    let d=this.d;
    const old=d&&Object.keys(d.seats).find(s=>d.seats[s].key===m.key);
    if(m.make&&d&&!old)return no('used');
    if(m.make&&!d)d=this.d={n:Number.isInteger(m.n)&&m.n>0&&m.n<1e4?m.n:1,boss:'s0',go:null,won:'',seats:{}};
    if(!d)return no('gone');
    const seat=old||Array.from({length:SEATS},(_,i)=>'s'+i).find(s=>!d.seats[s]||d.seats[s].gone&&Date.now()-d.seats[s].gone>=HOLD);
    if(!seat)return no('full');
    // 同一个人重连：旧的连接作废，位子还是他的
    for(const w of this.ctx.getWebSockets())if(w!==ws&&w.deserializeAttachment()?.seat===seat){w.serializeAttachment(null);try{w.close(1000,'again')}catch{}}
    d.seats[seat]={key:m.key,name:name||(old?d.seats[seat].name:''),on:m.on!==false};
    ws.serializeAttachment({seat});
    await this.settle();
    const r=d.go&&!d.won?{x:this.r.x,y:this.r.y,p:this.r.p,b:this.r.b,d:Object.values(this.r.d).map(x=>x.l)}:null;
    try{ws.send(JSON.stringify({...this.view(),you:seat,now:Date.now(),r}))}catch{}
  }
  async webSocketClose(ws,code){                             // 断线先留着位子 45 秒，回来还是原来的人
    const seat=ws.deserializeAttachment()?.seat,x=this.d?.seats[seat];this.pace.delete(ws);
    try{ws.close(code===1005||code===1006?1000:code)}catch{}
    if(!x)return;
    ws.serializeAttachment(null);x.on=false;x.gone=Date.now();delete this.r.p[seat];
    return this.settle();
  }
  webSocketError(ws){return this.webSocketClose(ws,1006)}
  async alarm(){
    if(this.d&&Object.keys(this.d.seats).length&&Object.values(this.d.seats).some(x=>x.gone))return this.settle();
    if(this.d&&this.ctx.getWebSockets().length)return this.settle();
    this.d=null;await this.ctx.storage.deleteAll();           // 没有人了
  }
}
