// 登录凭证长这样：<账号 id>.<密钥>
const TICKET=/^([0-9a-f]{64})\.([A-Za-z0-9_-]{43})$/;
export function openTicket(env,token){                       // 拿到账号和密钥；凭证不像样就是 null
  const m=TICKET.exec(typeof token==='string'?token:'');if(!m)return null;
  try{return{who:env.ACCOUNT.get(env.ACCOUNT.idFromString(m[1])),secret:m[2]}}catch{return null}
}
export async function nameOf(env,token){                     // 房间用：凭证是真的才给用户名，冒充不了；没登录或无效是 ''
  const t=openTicket(env,token);return t?await t.who.whois(t.secret):'';
}
