import { adminAuthOk, adminTokenOf, adminCookieHeader, clearAdminCookie } from '../../src/adminauth.js';
import { listBans, banIp, unbanIp, normalizeRule, ipInRule } from '../../src/ipban.js';
/* ★ 2026-11-09：后台用户详情也要按 uid 认文章，否则同名账号 / 改名后文章会「消失」 */
import { ensureAuthorUidCol, ownersOfNick } from '../../src/articleowner.js';

async function sha256(s){ const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)); return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,'0')).join(''); }
/* ★ 2026-10-30：令牌校验改走共享模块（cookie 优先，Authorization 兼容），见 src/adminauth.js */
async function authOk(request,env){ return await adminAuthOk(env, request); }
function json(d,s=200){ return new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json; charset=utf-8'}}); }
const N=(v)=>'https://api.notion.com/v1/'+v;

/* ===== 用户管理共用工具（★ 2026-11-09 重做用户管理时抽出） =====
   ★ first_login 存的是**毫秒数字**（Date.now()），老数据也可能是秒级数字或 ISO 字符串。
     以前列表里用 Date.parse(1700000000000) → NaN，所以「加入时间」永远显示未知。 */
function msOf(v){
  if(v==null || v==='') return 0;
  if(typeof v==='number'){
    if(!isFinite(v) || v<=0) return 0;
    return v<1e12 ? Math.round(v*1000) : Math.round(v);
  }
  const s=String(v).trim();
  if(/^\d+$/.test(s)){
    const n=Number(s);
    if(!n) return 0;
    return n<1e12 ? n*1000 : n;
  }
  const t=Date.parse(s);
  return isNaN(t) ? 0 : t;
}
/* 经验公式：锁定值优先；否则 评论数*20 + 入驻天数*5 + 加成。
   ★ 以前列表漏了 exp_bonus，同一个用户在列表 / 详情 / 前台会显示三个不同的等级。 */
function expOfUser(u, count){
  if(!u) return 0;
  if(u.exp_override!=null && Number(u.exp_override)>=0) return Number(u.exp_override)||0;
  const c = (count!=null) ? Number(count)||0 : (Number(u.count)||0);
  return c*20 + dayExp(msOf(u.first_login)||msOf(u.created_at))*5 + (Number(u.exp_bonus)||0);
}
/* 只挑后台需要的字段回给浏览器 —— 绝不能把 pass_hash / salt / rec_hash 带出去。 */
function publicUser(u, count){
  u = u || {};
  const first = msOf(u.first_login) || msOf(u.created_at);
  const c = (count!=null) ? Number(count)||0 : (Number(u.count)||0);
  const exp = expOfUser(u, c);
  return {
    uid: String(u.uid||''),
    nick: String(u.nick||'匿名'),
    avatar: String(u.avatar||''),
    bio: String(u.bio||''),
    bg: String(u.bg||''),
    username: String(u.username||''),
    email: String(u.email||''),
    count: c,
    exp: exp,
    level: lvOfExp(exp),
    firstLogin: first,
    verified: !!Number(u.verified),
    banned: !!Number(u.banned),
    override: (u.exp_override!=null ? Number(u.exp_override) : -1),
    bonus: Number(u.exp_bonus)||0,
    isVirtual: false
  };
}

/* ===== 后台改密码用的加密小工具（★ 2026-11-09）
   和 functions/api/auth.js 的 pbkdf2 保持同一参数（PBKDF2-SHA256 · 10000 轮 · 32 字节），
   否则这里设的密码那边验不过。 */
function adminRandHex(bytes){
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
}
async function adminPbkdf2(password, saltHex){
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const pairs = String(saltHex).match(/.{2}/g) || [];
  const salt = new Uint8Array(pairs.map(function (h) { return parseInt(h, 16); }));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt, iterations: 10000, hash: 'SHA-256' }, key, 256
  );
  return Array.from(new Uint8Array(bits)).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
}
function adminRandPass(){
  /* 去掉容易看错的 I O 0 1 l o */
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < b.length; i++) s += chars[b[i] % chars.length];
  return s;
}

/* 清掉某个 uid 的所有登录会话（★ 2026-11-09，硬删除 / 改密码时用）。
   ★ session:<token> 的值里才有 uid，所以只能 list + get。上限 3000 条，
     防止账号多 / 会话多时把 subrequest 打满；没扫完会在返回值里标 truncated。 */
async function killSessions(env, uid){
  const out = { count: 0, scanned: 0, truncated: false };
  if (!env || !env.BLOG_KV || !uid) return out;
  try {
    let cursor = null;
    do {
      const r = await env.BLOG_KV.list({ prefix: 'session:', cursor: cursor || undefined });
      const keys = (r && r.keys) || [];
      for (let i = 0; i < keys.length; i++) {
        out.scanned++;
        if (out.scanned > 3000) { out.truncated = true; return out; }
        try {
          const raw = await env.BLOG_KV.get(keys[i].name);
          if (!raw) continue;
          let s = null;
          try { s = JSON.parse(raw); } catch (e) {}
          if (s && String(s.uid || '') === String(uid)) {
            await env.BLOG_KV.delete(keys[i].name);
            out.count++;
          }
        } catch (e) {}
      }
      cursor = (r && r.cursor) || null;
    } while (cursor);
  } catch (e) { /* KV 挂了也不阻断主流程，后台会看到 sessions=0 */ }
  return out;
}

/* users.bg 是懒建列：老库没有时先 PRAGMA 再 ALTER（跟 auth.js 的 ensureBgColumn 同一套）。 */
let ADMIN_BG_COL = 0;
async function ensureUserBgCol(D1){
  if (ADMIN_BG_COL) return ADMIN_BG_COL === 1;
  try {
    const r = await D1.prepare('PRAGMA table_info(users)').all();
    const has = ((r && r.results) || []).some(function (c) { return c && c.name === 'bg'; });
    if (!has) await D1.prepare('ALTER TABLE users ADD COLUMN bg TEXT').run();
    ADMIN_BG_COL = 1;
  } catch (e) {
    console.error('users-bg-column:', e);
    ADMIN_BG_COL = -1;
  }
  return ADMIN_BG_COL === 1;
}

export async function onRequest(context){
  const { env, request }=context;
  const url=new URL(request.url);
  const action=url.searchParams.get('action')||'';
  const pass=env.ADMIN_PASS;
  if(!pass) return json({error:'未配置 ADMIN_PASS'},500);

  if(action==='login'){
    let body; try{ body=await request.json(); }catch(e){}

    /* ★ 按 IP 限流：15 分钟内最多 5 次失败 */
    const ip = request.headers.get('CF-Connecting-IP') || 'x';
    const rk = 'admlock:' + ip;
    const getN = async function () {
      try { return parseInt((await env.BLOG_KV.get(rk)) || '0', 10) || 0; } catch (e) { return 0; }
    };
    const bump = async function () {
      try { await env.BLOG_KV.put(rk, String((await getN()) + 1), { expirationTtl: 900 }); } catch (e) {}
    };
    const fail = async function (msg, code) {
      await bump();
      return json({ error: msg }, code || 401);
    };

    if (await getN() >= 5) return json({ error: '尝试次数过多，请 15 分钟后再试' }, 429);

    if(!body || !body.token) return fail('请完成人机验证', 400);
    if(env.TURNSTILE_SECRET){
      const vr=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({ secret:env.TURNSTILE_SECRET, response:body.token, remoteip:ip })});
      const vd=await vr.json();
      if(!vd.success) return fail('人机验证失败');
      if(vd.hostname && vd.hostname!=='zhaosotsu.com') return fail('验证来源不匹配');
    }
    if(body && body.pass===pass){
      try { await env.BLOG_KV.delete(rk); } catch (e) {}   /* 登录成功清零 */
      const exp=Date.now()+12*3600*1000;
      const token=await sha256(pass+':'+exp+':'+(env.ADMIN_SECRET||'s'));
      await env.BLOG_KV.put('admin_token',token,{expirationTtl:12*3600});
      await env.BLOG_KV.put('admin_exp',String(exp),{expirationTtl:12*3600});
      /* ★ 2026-10-30 安全改造：令牌**不再回给前端**（以前回 {token}，前端存 localStorage，XSS 可直接读走）。
         改成 HttpOnly + SameSite=Strict 的 cookie：JS 摸不到，跨站请求也带不出去。
         前端 admin.js 现在登录成功后只 refresh，不再保存任何令牌。 */
      return new Response(JSON.stringify({ok:true}),{
        status:200,
        headers:{
          'Content-Type':'application/json; charset=utf-8',
          'Set-Cookie':adminCookieHeader(request, token, 12*3600)
        }
      });
    }
    return fail('密码错误');
  }
  /* 退出登录：清 cookie + 让 KV 里那把令牌立刻失效（所有设备一起登出，本来就只有一把） */
  if(action==='logout'){
    try { await env.BLOG_KV.delete('admin_token'); await env.BLOG_KV.delete('admin_exp'); } catch(e){}
    return new Response(JSON.stringify({ok:true}),{
      status:200,
      headers:{
        'Content-Type':'application/json; charset=utf-8',
        'Set-Cookie':clearAdminCookie(request)
      }
    });
  }
  if(action==='check') return json({ok:await authOk(request,env)});
  if(!(await authOk(request,env))) return json({error:'未授权'},401);

  const TOKEN=env.IKEMEN_NOTION_TOKEN, GDB=env.BLOG_DATABASE_ID, CDB=env.COMMENT_DATABASE_ID;
  /* ★ IP 封禁只依赖 KV，不依赖 Notion：Notion 配置出问题（token 过期 / 变量漏配）时
     也必须能看清单、能解封，否则就是「自己把自己锁死」的另一种版本。 */
  if((!TOKEN||!GDB||!CDB) && !/^ipbans?$|^ipunban$/.test(action)) return json({error:'配置缺失'},500);

  const hn={ 'Authorization':'Bearer '+TOKEN, 'Notion-Version':'2022-06-28' };
  const hnj={ ...hn, 'Content-Type':'application/json' };

  /* 文章列表 */
  if(action==='list' && request.method==='GET'){
    /* ★ 翻页拉全：Notion 单次最多 100 条，只查一次后台只会列出前 100 篇 */
    let nres=[], ncur;
    do{
      const qb={page_size:100,sorts:[{property:'No',direction:'descending'}]};
      if(ncur) qb.start_cursor=ncur;
      const q=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify(qb)});
      if(!q.ok) break;
      const d=await q.json();
      nres=nres.concat(d.results||[]);
      ncur=d.has_more?d.next_cursor:null;
    }while(ncur);
    let artMap={};
    if(env.DB){
      const ar=await env.DB.prepare('SELECT slug, top, pub FROM articles').all();
      (ar.results||[]).forEach(function(a){ artMap[a.slug]={top:a.top||0,pub:(a.pub==null?1:a.pub)}; });
    }
    const list=[];
    for(const it of nres){ const x=it.properties||{}; const slug=x.Slug?.rich_text?.[0]?.plain_text||''; const m=artMap[slug]||{}; list.push({id:it.id,no:x.No?.number||'',slug,title:x.Title?.title?.[0]?.plain_text||'(无标题)',date:(x.Date?.date?.start||it.created_time||'').slice(0,10),views:x.Views?.number||0,starred:!!x.Star?.checkbox,pub:m.pub!=null?m.pub:1,top:m.top||0}); }
    return json({list});
  }

  /* 评论列表（KV，支持按文章） */
  if(action==='clist' && request.method==='GET'){
    const slug=url.searchParams.get('slug')||'';
    const list=[];
    if(env.DB){
      const rows=await env.DB.prepare('SELECT * FROM comments WHERE slug=?').bind(slug).all();
      (rows.results||[]).forEach(c=>list.push(c));
      function fk(f){return String(f||'0').split('-').map(x=>String(parseInt(x,10)||0).padStart(4,'0')).join('.');}
      list.sort((a,b)=>fk(a.floor).localeCompare(fk(b.floor)));
    }
    return json({list});
  }
  /* 评论用户聚合（扫 cl: 聚合键） */
  if(action==='cusers' && request.method==='GET'){
    const list=[];
    if(env.DB){
      const rows=await env.DB.prepare("SELECT nickname, COUNT(*) AS cnt, MIN(date) AS first FROM comments WHERE nickname <> '匿名' GROUP BY nickname ORDER BY cnt DESC").all();
      (rows.results||[]).forEach(r=>list.push({nick:r.nickname,count:r.cnt,first:Date.parse(r.first)||0}));
    }
    return json({list});
  }
  /* 评论文章聚合（cl: 前缀即文章） */
  if(action==='cposts' && request.method==='GET'){
    const list=[];
    if(env.DB){
      const rows=await env.DB.prepare('SELECT slug, COUNT(*) AS cnt, MAX(date) AS last FROM comments GROUP BY slug ORDER BY last DESC').all();
      (rows.results||[]).forEach(r=>list.push({slug:r.slug,count:r.cnt,last:r.last||''}));
    }
    return json({list});
  }
  /* KV 置顶 */
  if(action==='cpin2' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const slug=String(body.slug||''), floor=String(body.floor||'');
    if(!slug||!floor) return json({error:'参数错误'},400);
    if(env.DB){
      await env.DB.prepare('UPDATE comments SET pinned=? WHERE slug=? AND floor=?').bind(body.pin?1:0,slug,floor).run();
    }
    return json({ok:true});
  }

  /* 获取文章（含 meta） */
  if(action==='get' && request.method==='GET'){
    const slug=url.searchParams.get('slug')||'';
    const q=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify({page_size:1,filter:{property:'Slug',rich_text:{equals:slug}}})});
    const d=await q.json(); const pg=d.results?.[0];
    if(!pg) return json({error:'未找到'},404);
    const x=pg.properties||{}; let content='',meta={};
    if(env.DB){
      const a=await env.DB.prepare('SELECT content, meta FROM articles WHERE slug=?').bind(slug).first();
      if(a){ content=a.content||''; try{ meta=JSON.parse(a.meta||'{}'); }catch(e){} }
    }
    return json({id:pg.id,slug:x.Slug?.rich_text?.[0]?.plain_text||slug,title:x.Title?.title?.[0]?.plain_text||'',date:(x.Date?.date?.start||pg.created_time||'').slice(0,10),location:x.Location?.rich_text?.[0]?.plain_text||'',author:x.Author?.rich_text?.[0]?.plain_text||'',starred:!!x.Star?.checkbox,content,meta});
  }

  /* 新建文章 */
  if(action==='new' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const title=String(body.title||'未命名文章').trim().slice(0,100);
    let no=1;
    const qa=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify({page_size:1,sorts:[{property:'No',direction:'descending'}]})});
    const da=await qa.json();
    if(da.results?.[0]?.properties?.No?.number) no=da.results[0].properties.No.number+1;
    const slug=String(body.slug||'p'+no).trim();
    const dup=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify({page_size:1,filter:{property:'Slug',rich_text:{equals:slug}}})});
    const dd=await dup.json();
    if(dd.results?.length) return json({error:'slug 已存在'},400);
    const date=String(body.date||new Date().toISOString().slice(0,10));
    const author=String(body.author||'zhaosotsu');
    const star=!!body.star;
    const props={'Title':{title:[{text:{content:title}}]},'Slug':{rich_text:[{text:{content:slug}}]},'No':{number:no},'Date':{date:{start:date}},'Author':{rich_text:[{text:{content:author}}]},'Star':{checkbox:star}};
    /* ★ 简介 / 封面 / 标签一起写进 Notion：前台卡片、详情页、分享卡片读的是 Notion 属性，
       只存 D1 的 meta 等于白填（和编辑器保存同一套逻辑）。 */
    if(body.meta){
      const nd=String(body.meta.desc||'').trim().slice(0,300);
      const nc=String(body.meta.cover||'').trim().slice(0,1000);
      const nt=String(body.meta.tags||'').split(/[,，]/).map(function(s){ return s.trim(); }).filter(Boolean).slice(0,20);
      if(nd) props['Desc']={rich_text:[{text:{content:nd}}]};
      if(nc) props['Cover']={rich_text:[{text:{content:nc}}]};
      if(nt.length) props['Tags']={multi_select:nt.map(function(n){ return {name:n}; })};
    }
    const cr=await fetch(N('pages'),{method:'POST',headers:hnj,body:JSON.stringify({parent:{database_id:GDB},properties:props})});
    if(!cr.ok) return json({error:'创建失败'},500);
    if(env.DB){
      await env.DB.prepare('INSERT INTO articles (slug, id, no, title, date, author, content, meta, top, starred, pub, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, \'{}\', 0, ?, 1, ?, ?)')
        .bind(slug, '', no, title, date, author, String(body.content||'<p></p>'), star?1:0, new Date().toISOString(), Date.now()).run();
      if(body.meta){ await env.DB.prepare('UPDATE articles SET meta=? WHERE slug=?').bind(JSON.stringify({desc:String(body.meta.desc||'').slice(0,300),cover:String(body.meta.cover||'').slice(0,1000),tags:String(body.meta.tags||'').slice(0,120),comments:body.meta.comments!==false}),slug).run(); }
    }
    if(env.BLOG_KV){ await env.BLOG_KV.put('rev:'+slug,'1'); await env.BLOG_KV.put('hist:'+slug+':1',JSON.stringify({t:Date.now(),title,content:String(body.content||'')})); }
    return json({ok:true,slug,no});
  }

  /* 站长回复（写 D1 comments.reply，前台直接可读；text 留空=删除回复） */
  if(action==='reply' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const id=String(body.id||''), text=String(body.text||'').trim().slice(0,2000);
    let slug=String(body.slug||''), floor=String(body.floor||'');
    if(env.DB && (!slug||!floor) && id){
      const r=await env.DB.prepare('SELECT slug,floor FROM comments WHERE id=?').bind(id).first();
      if(r){ slug=r.slug; floor=r.floor; }
    }
    if(!env.DB || !slug || !floor) return json({error:'找不到该评论'},404);
    await env.DB.prepare('UPDATE comments SET reply=? WHERE slug=? AND floor=?').bind(text,slug,floor).run();
    return json({ok:true});
  }

  /* 编辑历史 ★ 以前只返回 {rev,t,title}：后台只能看到一列标题，点不开、
     也恢复不了，等于半残废。现在列表带内容长度，带 &rev= 则返回该版完整正文，
     供前端「查看 / 放回编辑器」。同时把前台发帖写的数组版本（hist:<slug>）也列出来。 */
  if(action==='hist' && request.method==='GET'){
    const slug=url.searchParams.get('slug')||'';
    const wantRev=url.searchParams.get('rev')||'';
    if(!env.BLOG_KV) return json({list:[]});

    /* 单个版本（含正文） */
    if(wantRev){
      try{
        if(/^f\d+$/.test(wantRev)){                 /* 前台发帖写的数组版本 */
          const arr=JSON.parse((await env.BLOG_KV.get('hist:'+slug))||'[]');
          const rv=parseInt(wantRev.slice(1),10);
          const x=(Array.isArray(arr)?arr:[]).find(function(v){ return Number(v.r)===rv; });
          if(!x) return json({error:'该版本不存在'},404);
          return json({ok:true,rev:wantRev,title:x.title||'',content:String(x.content||''),t:x.t});
        }
        const v=JSON.parse((await env.BLOG_KV.get('hist:'+slug+':'+wantRev))||'null');
        if(!v) return json({error:'该版本不存在'},404);
        return json({ok:true,rev:wantRev,title:v.title||'',content:String(v.content||''),t:v.t});
      }catch(e){ return json({error:'读取失败：'+((e&&e.message)||e)},500); }
    }

    const list=[];
    try{
      const res=await env.BLOG_KV.list({prefix:'hist:'+slug+':'});
      for(const k of res.keys){
        const v=JSON.parse((await env.BLOG_KV.get(k.name))||'{}');
        list.push({rev:k.name.split(':').pop(),t:v.t,title:v.title,size:String(v.content||'').length,from:'admin'});
      }
    }catch(e){}
    /* 前台发帖 / 编辑写的是整个数组，以前后台完全看不到它们 */
    try{
      const arr=JSON.parse((await env.BLOG_KV.get('hist:'+slug))||'[]');
      (Array.isArray(arr)?arr:[]).forEach(function(x){
        list.push({rev:'f'+(x.r||''),t:x.t,title:x.title,size:String(x.content||'').length,from:'front'});
      });
    }catch(e){}
    list.sort(function(a,b){ return (Number(b.t)||0)-(Number(a.t)||0); });
    return json({list});
  }

  if(action==='pub' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const slug=String(body.slug||''); if(!slug) return json({error:'缺 slug'},400);
    const pub=body.pub?1:0;            /* 1 = 上架（公开），0 = 下架（隐藏） */
    if(!env.DB) return json({error:'数据库未绑定'},500);
    try{
      const up=await env.DB.prepare('UPDATE articles SET pub=? WHERE slug=?').bind(pub,slug).run();
      const changed=(up&&up.meta&&typeof up.meta.changes==='number')?up.meta.changes:0;
      /* ★ D1 里没有这行（老文章可能只存在于 Notion）→ 补一行，否则下架状态没地方存 */
      if(!changed){
        let id='',no=0,title=slug,date=new Date().toISOString().slice(0,10),author='';
        try{
          const nq=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify({page_size:1,filter:{property:'Slug',rich_text:{equals:slug}}})});
          const nd=await nq.json(); const pg=nd.results&&nd.results[0];
          if(pg){ const x=pg.properties||{}; id=pg.id||''; no=(x.No&&typeof x.No.number==='number')?x.No.number:0; title=(x.Title&&x.Title.title&&x.Title.title[0])?x.Title.title[0].plain_text:slug; date=String((x.Date&&x.Date.date&&x.Date.date.start)||pg.created_time||'').slice(0,10)||date; author=(x.Author&&x.Author.rich_text&&x.Author.rich_text[0])?x.Author.rich_text[0].plain_text:''; }
        }catch(e){}
        await env.DB.prepare("INSERT OR IGNORE INTO articles (slug, id, no, title, date, author, content, meta, top, starred, pub, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '', '{}', 0, 0, ?, ?, ?)")
          .bind(slug,id,no,title,date,author,pub,new Date().toISOString(),Date.now()).run();
      }
    }catch(e){ return json({error:'保存失败: '+((e&&e.message)||e)},500); }
    return json({ok:true,pub});
  }

  /* 删除文章 ★ 以前后台只能下架、没有删除入口。
     做法：Notion 页面【归档】（进回收站，可在 Notion 里恢复）→ 删 D1 行 → 清 KV
     正文 / 版本号 / 历史（单条 + 数组）/ 翻译缓存。评论默认保留（防误删连带丢评论）。
     前端要求输入 slug 二次确认，body.confirm 必须等于 slug。 */
  if(action==='del' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const slug=String(body.slug||'').trim();
    let id=String(body.id||'').trim();
    if(!slug) return json({error:'缺 slug'},400);
    if(String(body.confirm||'').trim()!==slug) return json({error:'确认串不匹配，已取消'},400);

    /* ① Notion：归档（可恢复） */
    try{
      if(!id){
        const q=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify({page_size:1,filter:{property:'Slug',rich_text:{equals:slug}}})});
        const qd=await q.json();
        const pg=qd.results && qd.results[0];
        if(pg) id=pg.id;
      }
      if(id){
        const pr=await fetch(N('pages/'+id),{method:'PATCH',headers:hnj,body:JSON.stringify({archived:true})});
        if(!pr.ok){ const pe=await pr.json().catch(function(){ return {}; }); return json({error:'Notion 归档失败：'+((pe&&pe.message)||pr.status)},400); }
      }
    }catch(e){ return json({error:'Notion 请求失败：'+((e&&e.message)||e)},500); }

    /* ② D1 正文行 */
    let d1='ok';
    if(env.DB){
      try{ await env.DB.prepare('DELETE FROM articles WHERE slug=?').bind(slug).run(); }
      catch(e){ d1=((e&&e.message)||String(e)); }
    }

    /* ③ KV：正文、版本号、历史、翻译缓存 */
    let kv=0, kvWarn='';
    if(env.BLOG_KV){
      try{
        await env.BLOG_KV.delete(slug);
        await env.BLOG_KV.delete('rev:'+slug);
        await env.BLOG_KV.delete('hist:'+slug);
        const hk=await env.BLOG_KV.list({prefix:'hist:'+slug+':'});
        for(const k of hk.keys){ await env.BLOG_KV.delete(k.name); kv++; }
        const tk=await env.BLOG_KV.list({prefix:'trans:'+slug+':'});
        for(const k of tk.keys){ await env.BLOG_KV.delete(k.name); kv++; }
      }catch(e){ kvWarn=(e&&e.message)||String(e); }
    }

    /* ④ 该文评论：只报数，不删（要一起删请在评论管理里操作） */
    let commentCount=0;
    if(env.DB){ try{ const cr=await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE slug=?').bind(slug).first(); commentCount=(cr&&cr.n)||0; }catch(e){} }

    return json({ok:true,d1:d1,kv:kv,kvWarn:kvWarn,commentCount:commentCount});
  }
  if(action==='backup' && request.method==='GET'){
    const articles=[];
    /* ★ 翻页拉全（Notion 单次上限 100 条），否则备份只导出前 100 篇 */
    let ares=[], acur;
    do{
      const qb={page_size:100};
      if(acur) qb.start_cursor=acur;
      const qa=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify(qb)});
      if(!qa.ok) break;
      const da=await qa.json();
      ares=ares.concat(da.results||[]);
      acur=da.has_more?da.next_cursor:null;
    }while(acur);
    for(const it of ares){ const x=it.properties||{}; const slug=x.Slug?.rich_text?.[0]?.plain_text||'', title=x.Title?.title?.[0]?.plain_text||''; let content=''; if(env.DB){ const a=await env.DB.prepare('SELECT content FROM articles WHERE slug=?').bind(slug).first(); if(a) content=a.content||''; } articles.push({slug,title,no:x.No?.number||0,date:(x.Date?.date?.start||'').slice(0,10),views:x.Views?.number||0,starred:!!x.Star?.checkbox,content}); }
    /* 评论同理：翻页拉全，不然备份里的评论也是前 100 条 */
    let cres=[], ccur;
    do{
      const qb={page_size:100};
      if(ccur) qb.start_cursor=ccur;
      const qc=await fetch(N('databases/'+CDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify(qb)});
      if(!qc.ok) break;
      const dc=await qc.json();
      cres=cres.concat(dc.results||[]);
      ccur=dc.has_more?dc.next_cursor:null;
    }while(ccur);
    const comments=[];
    for(const it of cres){ const x=it.properties||{}; comments.push({floor:x.Floor?.rich_text?.[0]?.plain_text||'',nick:x.Nickname?.rich_text?.[0]?.plain_text||'匿名',content:x.Content?.title?.[0]?.plain_text||'',location:x.Location?.rich_text?.[0]?.plain_text||'',likes:x.Likes?.number||0,date:it.created_time}); }

    /* ★ 补上 D1：评论本体 / 用户 / 每日统计 / 访问明细。
       以前只导 Notion 那两份（评论那份还是备份），D1 里的用户、访问、真评论全丢，
       导出来的「备份」其实备不回去。 */
    const d1={users:[],comments:[],visits:[],statsDaily:[]};
    let dbWarn='';
    if(env.DB){
      const grab=async function(sql,key){ try{ const r=await env.DB.prepare(sql).all(); d1[key]=(r.results||[]); }catch(e){ dbWarn+=(dbWarn?' ':'')+key+':'+((e&&e.message)||e); } };
      await grab('SELECT * FROM users','users');
      await grab('SELECT * FROM comments','comments');
      await grab('SELECT * FROM stats_daily','statsDaily');
      /* 访问明细可能很大：只导最近 2 万条，避免 JSON 撑爆内存 */
      await grab('SELECT * FROM visits ORDER BY id DESC LIMIT 20000','visits');
    }
    return json({articles,comments,d1,dbWarn:dbWarn||'',exported:new Date().toISOString()});
  }

  if(action==='feature' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const id=body.id||''; if(!id) return json({error:'无ID'},400);
    await fetch(N('pages/'+id),{method:'PATCH',headers:hnj,body:JSON.stringify({properties:{'Star':{checkbox:!!body.star}}})});
    return json({ok:true});
  }
  /* 置顶 ★ 前台列表按 Notion 的 Pin 排序（functions/api/blog.js 的 sorts），
     所以必须改 Notion 属性；只写 D1 的 top 前台根本看不见 —— 这就是
     以前「后台点了置顶、前台没反应」的原因。D1 的 top 仍同步一份，后台列
     表上的置顶小标读的是它。 */
  if(action==='top' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const slug=String(body.slug||'').trim();
    let id=String(body.id||'').trim();
    const on=!!body.top;
    if(!slug && !id) return json({error:'缺 slug'},400);
    try{
      /* 前端没带 id（旧缓存 / 别处调用）就按 slug 查一次 Notion */
      if(!id && slug){
        const q=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify({page_size:1,filter:{property:'Slug',rich_text:{equals:slug}}})});
        const qd=await q.json();
        const pg=qd.results && qd.results[0];
        if(pg) id=pg.id;
      }
      if(!id) return json({error:'Notion 里找不到这篇文章，无法置顶'},404);
      const pr=await fetch(N('pages/'+id),{method:'PATCH',headers:hnj,body:JSON.stringify({properties:{'Pin':{checkbox:on}}})});
      if(!pr.ok){ const pe=await pr.json().catch(function(){ return {}; }); return json({error:'Notion 置顶失败：'+((pe&&pe.message)||pr.status)},400); }
    }catch(e){ return json({error:'Notion 请求失败：'+((e&&e.message)||e)},500); }
    if(env.DB && slug){ try{ await env.DB.prepare('UPDATE articles SET top=? WHERE slug=?').bind(on?1:0,slug).run(); }catch(e){} }
    return json({ok:true,pin:on});
  }

  /* 保存文章（含 meta） */
  if(action==='save' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效请求'},400); }
    const slug=String(body.slug||'').trim(), content=String(body.content||''), title=String(body.title||'').trim();
    if(!slug) return json({error:'缺少 slug'},400);
    /* 历史/版本/翻译缓存：仍走 KV（低频） */
    if(env.BLOG_KV){
      const rev=Number((await env.BLOG_KV.get('rev:'+slug))||'0'); const newRev=rev+1;
      await env.BLOG_KV.put('rev:'+slug,String(newRev));
      await env.BLOG_KV.put('hist:'+slug+':'+newRev,JSON.stringify({t:Date.now(),title,content}));
      const tl=await env.BLOG_KV.list({prefix:'trans:'+slug+':'});
      for(const k of tl.keys){ await env.BLOG_KV.delete(k.name); }
    }
    /* 正文/meta：写 D1 */
    if(env.DB){
      /* ★ 先取 Notion 页面属性，用来补齐 no / title / date / author，
         否则行不存在时，INSERT 出来的记录这几个字段全是 NULL */
      let pp = {};
      if(body.id){
        try{ pp = (await (await fetch(N('pages/'+body.id),{headers:hn})).json()).properties || {}; }catch(e){}
      }
      const fNo     = (pp.No && typeof pp.No.number === 'number') ? pp.No.number : (parseInt(body.no,10) || 0);
      const fTitle  = title || (pp.Title && pp.Title.title && pp.Title.title[0] ? pp.Title.title[0].plain_text : '') || slug;
      const fDate   = String((pp.Date && pp.Date.date && pp.Date.date.start) || body.date || '').slice(0,10) || new Date().toISOString().slice(0,10);
      const fAuthor = String(body.author || (pp.Author && pp.Author.rich_text && pp.Author.rich_text[0] ? pp.Author.rich_text[0].plain_text : '') || '').trim();

      /* 先读旧值，避免 INSERT OR REPLACE 把 meta / top / starred / pub 冲掉 */
      let mTop = 0, mStar = 0, mPub = 1, mMeta = '{}';
      try{
        const old = await env.DB.prepare('SELECT meta, top, starred, pub FROM articles WHERE slug=?').bind(slug).first();
        if(old){
          if(old.meta) mMeta = old.meta;
          if(old.top != null) mTop = old.top;
          if(old.starred != null) mStar = old.starred;
          if(old.pub != null) mPub = old.pub;
        }
      }catch(e){}

      const metaJson = body.meta
        ? JSON.stringify({desc:String(body.meta.desc||'').slice(0,300),cover:String(body.meta.cover||'').slice(0,1000),tags:String(body.meta.tags||'').slice(0,120),comments:body.meta.comments!==false})
        : mMeta;

      /* ★ 用 UPSERT 而不是 INSERT OR REPLACE：REPLACE 是「先删后插」，
         created_at 会被刷成当前时间，列清单里没写的列（views）会被重置成默认值。
         UPSERT 只更新列出来的字段，created_at / views 原样保留。 */
      await env.DB.prepare(
        'INSERT INTO articles ' +
        '(slug, id, no, title, date, author, content, meta, top, starred, pub, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(slug) DO UPDATE SET id=excluded.id, no=excluded.no, title=excluded.title, date=excluded.date, ' +
        'author=excluded.author, content=excluded.content, meta=excluded.meta, top=excluded.top, ' +
        'starred=excluded.starred, pub=excluded.pub, updated_at=excluded.updated_at'
      ).bind(
        slug,
        String(body.id||''),
        fNo,
        fTitle,
        fDate,
        fAuthor,
        content,
        metaJson,
        mTop,
        mStar,
        mPub,
        new Date().toISOString(),
        Date.now()
      ).run();
    }
    /* ★ 前台卡片 / 详情页 / 分享卡片读的都是 Notion 属性，不是 D1 的 meta。
       所以「标题 / 简介 / 封面 / 标签」必须写回 Notion，否则后台改了前台不生效
       （以前只有标题写回 Notion，简介和封面、标签只进 D1，等于白改）。
       Notion 同步失败不回滚 D1，也不整单报错，只把警告带回前端。 */
    let notionWarn='';
    if(body.id){
      try{
        const cur=await (await fetch(N('pages/'+body.id),{headers:hn})).json();
        const cp=cur.properties||{};
        const ct=(cp.Title&&cp.Title.title&&cp.Title.title[0])?cp.Title.title[0].plain_text:'';
        const cdesc=(cp.Desc&&cp.Desc.rich_text&&cp.Desc.rich_text[0])?cp.Desc.rich_text[0].plain_text:'';
        const ccover=(cp.Cover&&cp.Cover.rich_text&&cp.Cover.rich_text[0])?cp.Cover.rich_text[0].plain_text:'';
        const ctags=(cp.Tags&&cp.Tags.multi_select||[]).map(function(t){ return t.name; });
        const props={};
        if(title && title!==ct) props['Title']={title:[{text:{content:title}}]};
        if(body.meta){
          const d=String(body.meta.desc||'').slice(0,300);
          const c=String(body.meta.cover||'').slice(0,1000);
          const tg=String(body.meta.tags||'').split(/[,，]/).map(function(s){ return s.trim(); }).filter(Boolean).slice(0,20);
          if(d!==cdesc) props['Desc']={rich_text:[{text:{content:d}}]};
          if(c!==ccover) props['Cover']={rich_text:[{text:{content:c}}]};
          if(tg.join('\u0001')!==ctags.join('\u0001')) props['Tags']={multi_select:tg.map(function(n){ return {name:n}; })};
        }
        if(Object.keys(props).length){
          const pr=await fetch(N('pages/'+body.id),{method:'PATCH',headers:hnj,body:JSON.stringify({properties:props})});
          if(!pr.ok){ const pe=await pr.json().catch(function(){ return {}; }); notionWarn=((pe&&pe.message)||pr.status)+''; }
        }
      }catch(e){ notionWarn=(e&&e.message)||String(e); }
    }
    return json({ok:true,notionWarn});
  }

  /* 删除评论（KV） */
  if(action==='cdel' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const slug=String(body.slug||''), floor=String(body.floor||'');
    if(!slug||!floor) return json({error:'参数错误'},400);
    if(env.DB){
      await env.DB.prepare('DELETE FROM comments WHERE slug=? AND floor=?').bind(slug,floor).run();
    }
    return json({ok:true});
  }

  /* 设置 */
  if(action==='settings' && request.method==='GET'){
    let s={}; if(env.BLOG_KV){ try{ s=JSON.parse((await env.BLOG_KV.get('site_settings'))||'{}'); }catch(e){ s={}; } }
    return json({settings:s});
  }
  if(action==='settings' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    if(env.BLOG_KV) await env.BLOG_KV.put('site_settings',JSON.stringify(body.settings||{}));
    return json({ok:true});
  }

  /* 用户列表（★ 2026-11-09 重做：搜索 / 筛选 / 排序 / 分页 / 统计）
     GET ?action=users&q=&filter=all|real|virtual|verified|banned&sort=exp|new|comments|nick&page=1&size=30
     · 真实账号来自 users；「访客昵称」来自 comments 里没注册过账号的昵称（uid = n:<昵称>）
     · 昵称下的评论如果全部来自真实账号（改名后的旧昵称快照），不再生成虚拟条目
     · 不再用 users_cache：后台要看到即时结果，60 秒缓存正是「改了像没改」的来源之一 */
  if(action==='users' && request.method==='GET'){
    if(!env.DB) return json({ok:false,error:'没有绑定 D1'},500);
    const q=String(url.searchParams.get('q')||'').trim().toLowerCase();
    const filter=String(url.searchParams.get('filter')||'all');
    const sort=String(url.searchParams.get('sort')||'exp');
    const page=Math.max(1,parseInt(url.searchParams.get('page'),10)||1);
    const size=Math.min(100,Math.max(10,parseInt(url.searchParams.get('size'),10)||30));

    let rows=[];
    try{ rows=(await env.DB.prepare('SELECT * FROM users').all()).results||[]; }
    catch(e){ return json({ok:false,error:'读取 users 失败：'+((e&&e.message)||e)},500); }

    /* 评论计数：按 uid / 按昵称各算一份。
       ★ GROUP BY uid, nickname 是为了判断「这个昵称下的评论是不是都来自真实账号」。
       ★ 真实账号的经验/评论数沿用 users.count（跟 /api/user、comment.js 同一口径），
         不要在这里改成「实时评论条数」，否则后台 / 前台又会显示两个等级。 */
    const byNick={}, nickUids={};
    try{
      const cs=(await env.DB.prepare(
        "SELECT uid, nickname, COUNT(*) AS cnt, MIN(date) AS first, MAX(date) AS last " +
        "FROM comments WHERE nickname <> '匿名' GROUP BY uid, nickname"
      ).all()).results||[];
      cs.forEach(function(r){
        const n=String(r.nickname||'');
        if(!n) return;
        const c=Number(r.cnt)||0;
        if(!byNick[n]) byNick[n]={count:0,first:0,last:''};
        byNick[n].count+=c;
        const f=msOf(r.first);
        if(f && (!byNick[n].first || f<byNick[n].first)) byNick[n].first=f;
        if(String(r.last||'')>byNick[n].last) byNick[n].last=String(r.last||'');
        if(!nickUids[n]) nickUids[n]={};
        nickUids[n][String(r.uid||'')]=1;
      });
    }catch(e){ /* comments 表还没建：只显示真实账号 */ }

    /* ★ 2026-11-11：文章作者 → 篇数 / 最早发布日期，一次查出来两处用：
       · 给 users 表里的 n:<昵称> 资料行补「加入时间」（first_login 通常是 0）
       · 列表补齐「只有署名、没评论过」的作者（D1 的 author 列历史上有缺行，只当补齐用） */
    const artCnt={}, artFirst={};
    try{
      const ar=(await env.DB.prepare(
        "SELECT author, COUNT(*) AS cnt, MIN(date) AS first FROM articles " +
        "WHERE author IS NOT NULL AND author<>'' AND COALESCE(pub,1)=1 GROUP BY author"
      ).all()).results||[];
      ar.forEach(function(r){
        const nk=String(r.author||'').trim().slice(0,20);
        if(!nk) return;
        artCnt[nk]=Number(r.cnt)||0;
        artFirst[nk]=msOf(r.first)||0;
      });
    }catch(e){ /* articles 表异常就只显示 users / 评论聚合出来的 */ }

    const list=[], realNicks={}, realUids={};
    rows.forEach(function(u){
      const uid=String(u.uid||'');
      const nk=String(u.nick||'');
      realNicks[nk]=1;
      if(uid) realUids[uid]=1;
      let cnt=Number(u.count)||0;
      if(uid.slice(0,2)==='n:') cnt=(byNick[nk]||{}).count||cnt;
      list.push(publicUser(uid.slice(0,2)==='n:'?withArticleFirst(u,artFirst[nk]):u,cnt));
    });

    Object.keys(byNick).forEach(function(nk){
      if(realNicks[nk]) return;
      const o=byNick[nk], uids=nickUids[nk]||{};
      const allFromReal=Object.keys(uids).every(function(x){ return x && realUids[x]; });
      if(allFromReal) return;   /* 只剩改名前的旧昵称快照，不算独立用户 */
      const exp=o.count*20+dayExp(o.first)*5;
      list.push({
        uid:'n:'+nk, nick:nk, avatar:'', bio:'', username:'', email:'',
        count:o.count, exp:exp, level:lvOfExp(exp), firstLogin:o.first||0,
        verified:false, banned:false, override:-1, bonus:0,
        isVirtual:true, lastComment:o.last||''
      });
    });

    /* ★ 2026-11-09：文章作者也要出现在列表里。
       以前虚拟条目只从 comments 聚合，纯署名、没评论的作者（比如转载帖的「西脇綾香」）
       在后台根本搜不到 —— 而这次给访客昵称设头像的入口就在详情页，
       搜不到等于用不了。上面已经查好 artCnt / artFirst，这里直接用；
       D1 的 author 列历史上缺行，只当「列表补齐」用，文章数仍以 Notion 为准（详情页查）。 */
    const seenNick=Object.assign({}, realNicks);
    list.forEach(function(x){ seenNick[String(x.nick||'')]=1; });
    Object.keys(artCnt).forEach(function(nk){
      if(seenNick[nk]) return;
      seenNick[nk]=1;
      const first=artFirst[nk]||0;
      const exp=dayExp(first)*5;
      list.push({
        uid:'n:'+nk, nick:nk, avatar:'', bio:'', username:'', email:'',
        count:0, exp:exp, level:lvOfExp(exp), firstLogin:first,
        verified:false, banned:false, override:-1, bonus:0,
        isVirtual:true, articleCount:artCnt[nk]
      });
    });

    const stats={
      all:list.length,
      real:list.filter(function(x){ return !x.isVirtual; }).length,
      virtual:list.filter(function(x){ return x.isVirtual; }).length,
      verified:list.filter(function(x){ return x.verified; }).length,
      banned:list.filter(function(x){ return x.banned; }).length
    };

    let out=list;
    if(filter==='real' || filter==='virtual') out=out.filter(function(x){ return filter==='real' ? !x.isVirtual : x.isVirtual; });
    else if(filter==='verified') out=out.filter(function(x){ return x.verified; });
    else if(filter==='banned') out=out.filter(function(x){ return x.banned; });

    if(q) out=out.filter(function(x){
      return String(x.nick||'').toLowerCase().indexOf(q)>-1
          || String(x.uid||'').toLowerCase().indexOf(q)>-1
          || String(x.username||'').toLowerCase().indexOf(q)>-1
          || String(x.email||'').toLowerCase().indexOf(q)>-1;
    });

    if(sort==='new') out.sort(function(a,b){ return (b.firstLogin||0)-(a.firstLogin||0); });
    else if(sort==='comments') out.sort(function(a,b){ return (b.count||0)-(a.count||0); });
    else if(sort==='nick') out.sort(function(a,b){ return String(a.nick).localeCompare(String(b.nick)); });
    else out.sort(function(a,b){ return (b.exp||0)-(a.exp||0) || String(a.nick).localeCompare(String(b.nick)); });

    const total=out.length;
    const pages=Math.max(1,Math.ceil(total/size));
    const pg=Math.min(page,pages);
    return json({
      ok:true,
      list:out.slice((pg-1)*size,pg*size),
      total:total, page:pg, pages:pages, size:size,
      stats:stats, filter:filter, sort:sort, q:q
    });
  }

  /* （原 action=setexp 已删除：后台前端从未调用过它，改经验统一走
     action=setuser 的 lock / bonus 模式；评论区作者自助改经验走的是
     functions/api/comment.js 里的同名 action，不受影响。） */

  /* 完整编辑用户（真实账号）
     POST {uid,nick?,username?,email?,bio?,avatar?,bg?,verified?,banned?,mode?:auto|bonus|lock,exp?}
     ★ 2026-11-09 重做：
       · 可改用户名 / 邮箱 / 头像 / 主页背景（以前只能改昵称 / 简介 / 经验）；
       · 改昵称 / 用户名 / 邮箱都查重（用户名 / 邮箱是登录凭据，撞了会锁死账号）；
       · 评论数沿用 users.count（跟 /api/user、comment.js 同一口径）；
       · 只接受真实 uid —— 访客昵称（n:xxx）没有账号资料可改，封禁走 action=ban；
       · 返回更新后的用户对象，前端不用再猜保存结果。 */
  if(action==='setuser' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const uid=String(body.uid||'').slice(0,64);
    if(!uid) return json({error:'参数错误'},400);
    if(!env.DB) return json({error:'no db'},500);

    /* ★ 2026-11-09：访客昵称（n:<昵称>）也能设展示资料。
       以前这里一律 400（「没有账号资料可改」），于是文章作者 / 匿名评论者这种
       只有署名、没有账号的主页永远只能用 DiceBear 默认头像。
       现在只放开 avatar / bio / bg 三项：
         · 昵称就是身份键（uid = n:<昵称>），改它会把同一个人的评论 / 文章拆成两半，禁止；
         · 用户名 / 邮箱 / 密码 / 认证 / 经验属于登录账号，这里一律忽略。
       首次保存会建一行（跟 ban 建封禁标记同一个套路）；count / first_login
       从评论表统计出来，保证经验算法跟纯聚合时一致，主页等级不会突然掉到 Lv.0。 */
    if(uid.slice(0,2)==='n:'){
      const nick=uid.slice(2).slice(0,20)||'匿名';
      try{
        const old=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first()||{};
        /* 昵称是身份键：表里已经有同名账号时不要再建第二个 —— 重名会让
           /api/user 的「昵称 → 账号」映射串号，文章 / 评论会归错人。 */
        const dup=await env.DB.prepare('SELECT uid FROM users WHERE nick=? AND uid<>?').bind(nick,uid).first();
        if(dup) return json({error:'已经有昵称「'+nick+'」的账号（'+String(dup.uid)+'），请直接编辑那个账号'},409);
        const newBio=body.bio!==undefined?String(body.bio).slice(0,200):(old.bio||'');
        const newAva=body.avatar!==undefined?String(body.avatar).slice(0,1000):(old.avatar||'');
        const hasBg=await ensureUserBgCol(env.DB);
        const newBg=(hasBg && body.bg!==undefined)?String(body.bg).slice(0,1000):(old.bg||'');
        if(!old.uid){
          let cnt=0, first=0;
          try{
            const c=await env.DB.prepare('SELECT COUNT(*) AS n, MIN(date) AS first FROM comments WHERE nickname=?').bind(nick).first();
            cnt=(c&&c.n)||0;
            first=msOf(c&&c.first)||0;
          }catch(e){}
          const cols=['uid','nick','bio','avatar','count','exp_override','exp_bonus','verified','banned','first_login'];
          const vals=[uid,nick,newBio,newAva,cnt,-1,0,0,0,first];
          if(hasBg){ cols.push('bg'); vals.push(newBg); }
          await env.DB.prepare(
            'INSERT INTO users ('+cols.join(',')+') VALUES ('+cols.map(function(){ return '?'; }).join(',')+')'
          ).bind(...vals).run();
        }else{
          /* 已存在（例如先封禁建过行）：只动展示资料，banned / count / 认证都不碰 */
          const sets=['bio=?','avatar=?']; const args=[newBio,newAva];
          if(hasBg){ sets.push('bg=?'); args.push(newBg); }
          args.push(uid);
          await env.DB.prepare('UPDATE users SET '+sets.join(',')+' WHERE uid=?').bind(...args).run();
        }
        let row=null;
        try{ row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first(); }catch(e){}
        return json({ok:true,user:row?publicUser(row):null,bg:hasBg,virtual:true});
      }catch(e){
        return json({error:'保存失败：'+((e&&e.message)||e)},500);
      }
    }

    try{
      const old=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first()||{};
      if(!old.uid) return json({error:'没有这个用户（uid 不存在）'},404);
      const oldNick=String(old.nick||'匿名');
      const newNick=body.nick!==undefined?(String(body.nick).trim().slice(0,20)||oldNick):oldNick;
      if(newNick!==oldNick){
        const dup=await env.DB.prepare('SELECT uid FROM users WHERE nick=? AND uid<>?').bind(newNick,uid).first();
        if(dup) return json({error:'这个昵称已经被「'+String(dup.uid)+'」用了'},409);
      }

      /* 用户名 / 邮箱：登录凭据，改动要校验格式 + 查重（登录是 lower(username) OR lower(email)） */
      const oldUser=String(old.username||'');
      const oldMail=String(old.email||'');
      const userGiven=(body.username!==undefined);
      const mailGiven=(body.email!==undefined);
      const newUser=userGiven?(String(body.username||'').trim().slice(0,100)):oldUser;
      const newMail=mailGiven?(String(body.email||'').trim().toLowerCase().slice(0,100)):oldMail;
      if(newUser && !/^[A-Za-z0-9_.@\-\u4e00-\u9fa5]{2,100}$/.test(newUser)){
        return json({error:'用户名只能含中英文 / 数字 / _ . @ -（2-100 位）'},400);
      }
      if(newMail && !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(newMail)){
        return json({error:'邮箱格式不对'},400);
      }
      if((userGiven||mailGiven) && !newUser && !newMail){
        return json({error:'用户名和邮箱至少留一个，否则这个账号将无法登录'},400);
      }
      if(newUser!==oldUser || newMail!==oldMail){
        const ors=[], args=[uid];
        if(newUser){ ors.push('lower(username)=?'); args.push(newUser.toLowerCase()); }
        if(newMail){ ors.push('lower(email)=?'); args.push(newMail.toLowerCase()); }
        if(ors.length){
          const dup2=await env.DB.prepare(
            'SELECT uid FROM users WHERE uid<>? AND ('+ors.join(' OR ')+')'
          ).bind(...args).first();
          if(dup2) return json({error:'用户名或邮箱已经被「'+String(dup2.uid)+'」用了'},409);
        }
      }

      const newBio=body.bio!==undefined?String(body.bio).slice(0,200):(old.bio||'');
      const newAva=body.avatar!==undefined?String(body.avatar).slice(0,1000):(old.avatar||'');
      const hasBg=await ensureUserBgCol(env.DB);
      const newBg=(hasBg && body.bg!==undefined)?String(body.bg).slice(0,1000):(old.bg||'');
      const newVer=body.verified!==undefined?(body.verified?1:0):(Number(old.verified)?1:0);
      const newBan=body.banned!==undefined?(body.banned?1:0):(Number(old.banned)?1:0);
      /* 经验模式：auto=纯公式 / bonus=公式+加成 / lock=固定值
         ★ auto 模式下前端不传 exp（传了也会被静默丢掉，看着像「保存没生效」） */
      const mode=String(body.mode||'auto');
      let newOverride=-1,newBonus=0;
      if(mode==='lock'){ newOverride=(body.exp!==undefined?parseInt(body.exp,10):-1); newBonus=0; }
      else if(mode==='bonus'){ newOverride=-1; newBonus=(body.exp!==undefined?parseInt(body.exp,10):0); }
      if(isNaN(newOverride)||newOverride<-1) newOverride=-1;
      if(isNaN(newBonus)||newBonus<0) newBonus=0;
      /* count 是派生值（评论条数）：保存资料时不要重算 —— 老数据的 count 可能包含
         已删除/匿名评论，重算会让用户的经验在「只是改个简介」时突然掉下来。
         只有旧行没有 count 时才补一次。 */
      let newCount=(old.count!=null)?(Number(old.count)||0):0;
      if(old.count==null){
        try{
          const cr=await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE uid=?').bind(uid).first();
          if(cr && cr.n!=null) newCount=Number(cr.n)||0;
        }catch(e){}
      }
      const first=msOf(old.first_login)||msOf(old.created_at)||Date.now();
      /* 动态列：bg 是老库懒建列，没有就不写；username / email 一起更新（登录凭据） */
      const cols=['uid','nick','bio','avatar'];
      const vals=[uid,newNick,newBio,newAva];
      if(hasBg){ cols.push('bg'); vals.push(newBg); }
      cols.push('username','email','exp_override','exp_bonus','verified','banned','first_login','count');
      vals.push(newUser,newMail,newOverride,newBonus,newVer,newBan,first,newCount);
      const marks=cols.map(function(){ return '?'; }).join(',');
      const sets=cols.filter(function(c){ return c!=='uid'; }).map(function(c){ return c+'=excluded.'+c; }).join(', ');
      await env.DB.prepare(
        'INSERT INTO users ('+cols.join(',')+') VALUES ('+marks+') ON CONFLICT(uid) DO UPDATE SET '+sets
      ).bind(...vals).run();
      /* ★ 2026-11-09：用户列表已改为实时查 D1，不再写 users_cache —— 也就没必要删它，
         少一次 KV 写操作（KV 每天只有 1000 次写，见坑 21）。 */
      let row=null;
      try{ row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first(); }catch(e){}
      return json({ok:true,user:row?publicUser(row,newCount):null,bg:hasBg});
    }catch(e){
      return json({error:'保存失败：'+((e&&e.message)||e)},500);
    }
  }

  /* 用户详情（★ 2026-11-09 重做）
     GET ?action=udetail&uid=<uid>&nick=<昵称兜底>
     · 真实账号：只回安全字段（绝不 SELECT * 把 pass_hash / salt 发给浏览器）
     · 访客昵称（n:xxx 或 users 里没有行）：按昵称聚合评论，profile.isVirtual=true
     · 评论倒序（最新在前）、带总数；文章按 author_uid 收窄后返回
     · 另回 commentCount / articleCount / msgCount，前端不用自己数 */
  if(action==='udetail' && request.method==='GET'){
    if(!env.DB) return json({error:'没有绑定 D1'},500);
    const nickQ=String(url.searchParams.get('nick')||'').trim().slice(0,40);
    let uid=String(url.searchParams.get('uid')||'').slice(0,64);
    if(!uid && nickQ) uid='n:'+nickQ;
    if(!uid) return json({error:'缺少参数'},400);

    let row=null;
    try{ row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first(); }
    catch(e){ return json({error:'读取用户失败：'+((e&&e.message)||e)},500); }
    const isVirtual=!row;
    /* ★ uid 形如 n:<昵称> 的是「昵称身份」：即使后来因为封禁建了 users 行，
       评论也要按昵称聚合（匿名评论的 uid 可能是设备 id，不是 n:<昵称>）。 */
    const byNickId=uid.slice(0,2)==='n:';
    let nick=String((row&&row.nick)||nickQ||(byNickId?uid.slice(2):'')||'匿名').slice(0,20);

    /* 评论：真实账号按 uid（不再按昵称兜底，避免同名 / 改名串号）；访客昵称按昵称 */
    const comments=[];
    let commentCount=0;
    try{
      const q=(isVirtual||byNickId)
        ? await env.DB.prepare('SELECT * FROM comments WHERE nickname=? ORDER BY date DESC LIMIT 200').bind(nick).all()
        : await env.DB.prepare('SELECT * FROM comments WHERE uid=? ORDER BY date DESC LIMIT 200').bind(uid).all();
      (q&&q.results||[]).forEach(function(c){ comments.push(c); });
      const q2=(isVirtual||byNickId)
        ? await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE nickname=?').bind(nick).first()
        : await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE uid=?').bind(uid).first();
      if(q2 && q2.n!=null) commentCount=Number(q2.n)||0;
      else commentCount=comments.length;
    }catch(e){ commentCount=comments.length; }

    /* 文章：Notion 按昵称拉，再用 articles.author_uid 收窄（同名账号不串） */
    const articles=[];
    if(TOKEN&&GDB){
      let ures=[], ucur;
      try{
        do{
          const qb={page_size:100,filter:{property:'Author',rich_text:{equals:nick}}};
          if(ucur) qb.start_cursor=ucur;
          const q=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify(qb)});
          if(!q.ok) break;
          const d=await q.json();
          ures=ures.concat(d.results||[]);
          ucur=d.has_more?d.next_cursor:null;
        }while(ucur);
      }catch(e){}
      for(const it of ures){
        const x=it.properties||{};
        articles.push({id:it.id,slug:x.Slug?.rich_text?.[0]?.plain_text||'',no:x.No?.number||0,title:x.Title?.title?.[0]?.plain_text||'',date:(x.Date?.date?.start||it.created_time||'').slice(0,10)});
      }
    }
    if(uid && row && env.DB){
      try{
        const hasCol=await ensureAuthorUidCol(env.DB);
        if(hasCol){
          /* 同名账号里只有「最早注册的那个」接收没登记 author_uid 的老文章 */
          let primary=true;
          const pn=String((row&&row.nick)||nick||'');
          if(uid && pn){
            try{
              const own=await ownersOfNick(env.DB,pn);
              primary=!own.uid || String(own.uid)===String(uid);
            }catch(e){}
          }
          const slugs=articles.map(function(a){ return a.slug; }).filter(Boolean);
          const owner={};
          if(slugs.length){
            const ph=slugs.map(function(){ return '?'; }).join(',');
            const r=await env.DB.prepare('SELECT slug, author_uid FROM articles WHERE slug IN ('+ph+')').bind(...slugs).all();
            ((r&&r.results)||[]).forEach(function(x){ if(x.slug) owner[x.slug]=String(x.author_uid||''); });
          }
          for(let i=articles.length-1;i>=0;i--){
            const o=owner[articles[i].slug];
            if(o){ if(o!==uid) articles.splice(i,1); }
            else if(!primary) articles.splice(i,1);
          }
          const have={};
          articles.forEach(function(a){ have[a.slug]=1; });
          const r2=await env.DB.prepare('SELECT slug, no, title, date FROM articles WHERE author_uid=? AND COALESCE(pub,1)=1 ORDER BY date DESC LIMIT 100').bind(uid).all();
          ((r2&&r2.results)||[]).forEach(function(a){
            if(!a.slug || have[a.slug]) return;
            have[a.slug]=1;
            articles.push({id:'',slug:a.slug,no:a.no||0,title:a.title||'',date:String(a.date||'').slice(0,10)});
          });
        }
      }catch(e){}
    }

    let profile;
    if(isVirtual){
      /* ★ 2026-11-11：没评论过的署名作者算不出「加入时间」，用最早一篇文章的日期兜底，
         跟 /api/user 一致（否则这些昵称后台 Lv.0、前台 Lv.2）。 */
      const first=comments.length?msOf(comments[comments.length-1].date):(earliestArticleMs(articles)||0);
      const exp=commentCount*20+dayExp(first)*5;
      profile={uid:uid,nick:nick,avatar:'',bio:'',bg:'',username:'',email:'',count:commentCount,
        exp:exp,level:lvOfExp(exp),firstLogin:first,verified:false,banned:false,
        override:-1,bonus:0,isVirtual:true,hasPass:false};
    }else{
      /* 经验按 users.count（跟 /api/user、comment.js 同一口径）；commentCount 是实时统计，仅用于展示 */
      profile=publicUser(withArticleFirst(row,earliestArticleMs(articles)), Number(row.count)||0);
      profile.hasPass=!!row.pass_hash;
    }

    /* 私信 / 弹幕条数（表可能还没建，失败就 0）；昵称身份没有收件箱 */
    let msgCount=0, danmakuCount=0;
    if(!isVirtual && !byNickId){
      try{
        const m=await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_uid=? OR to_uid=?').bind(uid,uid).first();
        if(m && m.n!=null) msgCount=Number(m.n)||0;
      }catch(e){}
      try{
        const dm=await env.DB.prepare('SELECT COUNT(*) AS n FROM danmaku WHERE uid=?').bind(uid).first();
        if(dm && dm.n!=null) danmakuCount=Number(dm.n)||0;
      }catch(e){}
    }

    return json({
      ok:true,
      profile:profile,
      comments:comments,
      articles:articles,
      commentCount:commentCount,
      articleCount:articles.length,
      msgCount:msgCount,
      danmakuCount:danmakuCount
    });
  }

  /* 改评论内容 */
  if(action==='cedit' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const slug=String(body.slug||''), floor=String(body.floor||'');
    if(!slug||!floor) return json({error:'参数错误'},400);
    if(env.DB){
      const sets=[],args=[];
      if(body.content!==undefined){ sets.push('content=?'); args.push(String(body.content)); }
      if(body.pin!==undefined){ sets.push('pinned=?'); args.push(body.pin?1:0); }
      if(sets.length){ args.push(slug,floor); await env.DB.prepare('UPDATE comments SET '+sets.join(',')+' WHERE slug=? AND floor=?').bind(...args).run(); }
    }
    return json({ok:true});
  }

  /* 封禁 / 解封（★ 2026-11-09 重做）
     · 真实账号：UPDATE users.banned
     · 访客昵称（n:<昵称>，users 表没有行）：**创建一行** n:<昵称> 再封禁 ——
       评论区 / 弹幕的匿名身份查的就是 `users WHERE uid='n:'+昵称` 的 banned，
       以前对大 UPDATE 0 行却回 ok:true，等于「点了封禁但什么都没发生」。
     · 返回更新后的用户对象，前端直接刷新，不用再猜。 */
  if((action==='ban'||action==='unban') && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const uid=String(body.uid||'').slice(0,64);
    if(!uid) return json({error:'参数错误'},400);
    if(!env.DB) return json({error:'no db'},500);
    const banned=action==='ban'?1:0;
    try{
      let row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first();
      if(!row && uid.slice(0,2)==='n:'){
        const nick=uid.slice(2).slice(0,20)||'匿名';
        let cnt=0, first=Date.now();
        try{
          const c=await env.DB.prepare('SELECT COUNT(*) AS n, MIN(date) AS first FROM comments WHERE nickname=?').bind(nick).first();
          cnt=(c&&c.n)||0;
          first=msOf(c&&c.first)||first;
        }catch(e){}
        await env.DB.prepare(
          'INSERT INTO users (uid,nick,count,exp_override,exp_bonus,verified,banned,first_login) VALUES (?,?,?,-1,0,0,?,?)'
        ).bind(uid,nick,cnt,banned,first).run();
        row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first();
      }else if(row){
        await env.DB.prepare('UPDATE users SET banned=? WHERE uid=?').bind(banned,uid).run();
        row.banned=banned;
      }else{
        return json({error:'没有这个用户'},404);
      }
      return json({ok:true,banned:!!banned,user:row?publicUser(row):null});
    }catch(e){
      return json({error:'操作失败：'+((e&&e.message)||e)},500);
    }
  }

  /* 改用户昵称（★ 2026-11-09）
     手滑注册出同名账号时，不用进 D1 控制台改库；改名同样查重，
     避免又把昵称改成别人的名字（昵称重名会让文章 / 评论归属串号，见 /api/user）。
     ★ 详情页现在统一走 setuser（也查重）；这个接口保留给脚本 / 老页面。 */
  if(action==='unick' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const uid=String(body.uid||'').slice(0,64);
    const nick=String(body.nick||'').trim().slice(0,20);
    if(!uid||!nick) return json({error:'uid 和昵称都要填'},400);
    if(uid.slice(0,2)==='n:') return json({error:'这是评论聚合出来的虚拟资料（没有 users 行），改不了昵称'},400);
    if(!env.DB) return json({error:'no db'},500);
    try{
      const dup=await env.DB.prepare('SELECT uid FROM users WHERE nick=? AND uid<>?').bind(nick,uid).first();
      if(dup) return json({error:'这个昵称已经被别人用了'},409);
      const r=await env.DB.prepare('UPDATE users SET nick=? WHERE uid=?').bind(nick,uid).run();
      if(!r || !r.meta || !Number(r.meta.changes)) return json({error:'没有这个用户（uid 不存在）'},404);
    }catch(e){ return json({error:'改名失败：'+((e&&e.message)||e)},500); }
    return json({ok:true,uid:uid,nick:nick});
  }

  /* 注销账号（软删除，★ 2026-11-09 重做用户管理时新增）
     ★ 不删 users 行：articles.author_uid / comments.uid / messages.from_uid|to_uid 都引用 uid，
       删行会让这些数据变孤儿，历史评论按昵称兜底时还可能被算到同名的原账号头上。
     做法：改名「已注销-<uid 后 6 位>」+ 封禁 + 清空资料（头像 / 简介 / 背景 / 认证）。 */
  if(action==='udel' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const uid=String(body.uid||'').slice(0,64);
    if(!uid) return json({error:'参数错误'},400);
    if(uid.slice(0,2)==='n:') return json({error:'访客昵称没有账号，无法注销；要封禁请用封禁按钮'},400);
    if(!env.DB) return json({error:'no db'},500);
    try{
      const row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first();
      if(!row) return json({error:'没有这个用户'},404);
      let nick=('已注销-' + uid.slice(-6)).slice(0,20);
      for(let i=0;i<5;i++){
        const dup=await env.DB.prepare('SELECT uid FROM users WHERE nick=? AND uid<>?').bind(nick,uid).first();
        if(!dup) break;
        nick=('已注销-' + uid.slice(-6) + (i+1)).slice(0,20);
      }
      try{
        await env.DB.prepare("UPDATE users SET nick=?, bio='', avatar='', bg='', verified=0, banned=1 WHERE uid=?").bind(nick,uid).run();
      }catch(e){
        /* 老库可能还没有 bg 列 */
        await env.DB.prepare("UPDATE users SET nick=?, bio='', avatar='', verified=0, banned=1 WHERE uid=?").bind(nick,uid).run();
      }
      return json({ok:true,uid:uid,nick:nick});
    }catch(e){
      return json({error:'注销失败：'+((e&&e.message)||e)},500);
    }
  }

  /* 重置用户密码（★ 2026-11-09）
     POST {uid, password?} —— password 留空就生成随机 12 位，明文只回这一次。
     · 和 auth.js 用同一套 PBKDF2（SHA-256 / 10000 轮 / 32 字节），否则那边验不过
     · 顺手清 rp:/lf: 失败计数，并杀掉该 uid 的登录会话（旧 cookie 立刻失效） */
  if(action==='upass' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const uid=String(body.uid||'').slice(0,64);
    if(!uid) return json({error:'参数错误'},400);
    if(uid.slice(0,2)==='n:') return json({error:'访客昵称没有账号，不能设置密码'},400);
    if(!env.DB) return json({error:'no db'},500);
    try{
      const row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first();
      if(!row) return json({error:'没有这个用户'},404);
      let pass=String(body.password||'');
      if(!pass) pass=adminRandPass();
      if(pass.length<6) return json({error:'密码至少 6 位'},400);
      const salt=adminRandHex(16);
      const hash=await adminPbkdf2(pass,salt);
      await env.DB.prepare('UPDATE users SET pass_hash=?, salt=? WHERE uid=?').bind(hash,salt,uid).run();
      if(env.BLOG_KV){
        const ids=[row.username,row.email].filter(Boolean);
        for(const id of ids){
          try{ await env.BLOG_KV.delete('rp:'+String(id).toLowerCase()); }catch(e){}
        }
        if(row.username){ try{ await env.BLOG_KV.delete('lf:'+String(row.username).toLowerCase()); }catch(e){} }
      }
      const sk=await killSessions(env,uid);
      return json({
        ok:true,
        password:pass,
        loginable:!!(row.username||row.email),
        sessions:sk.count,
        sessionScan:sk
      });
    }catch(e){
      return json({error:'设置密码失败：'+((e&&e.message)||e)},500);
    }
  }


  /* 硬删除账号（★ 2026-11-09）
     POST {uid, confirm}
     · confirm 必须等于 uid 或当前昵称（防误点）
     · 删除范围：该 uid 名下文章（Notion 归档 → D1 行 → KV 正文 / 版本 / 历史 / 翻译）、
       该 uid 的评论（D1，并清 cl:<slug> 聚合缓存）、私信、弹幕、users 行；
       最后尽力清掉该 uid 的所有 session（KV list，上限 3000 条）
     · 文章 / 评论没删干净时**中止**，不删 users 行，方便重试；
     · Notion 评论备份不在这里删（跟 cdel 一致，站点读的是 D1）。 */
  if(action==='uhard' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const uid=String(body.uid||'').slice(0,64);
    if(!uid) return json({error:'参数错误'},400);
    if(uid.slice(0,2)==='n:') return json({error:'访客昵称没有账号，不能硬删除；要封禁请用封禁按钮'},400);
    if(!env.DB) return json({error:'no db'},500);

    let row=null;
    try{ row=await env.DB.prepare('SELECT * FROM users WHERE uid=?').bind(uid).first(); }
    catch(e){ return json({error:'读取用户失败：'+((e&&e.message)||e)},500); }
    if(!row) return json({error:'没有这个用户'},404);

    const confirm=String(body.confirm||'').trim();
    if(confirm!==uid && confirm!==String(row.nick||'')){
      return json({error:'确认串不匹配，已取消'},400);
    }

    const report={uid:uid,nick:String(row.nick||''),articles:0,comments:0,messages:0,danmaku:0,sessions:0,kv:0,errors:[]};

    /* ① 文章：Notion 归档（可恢复）→ D1 行 → KV。失败就中止，别把账号先删了。 */
    let arts=[];
    try{
      /* 先确保 author_uid 列存在（新部署第一次就点硬删除时，列可能还没被懒建出来） */
      if(await ensureAuthorUidCol(env.DB)){
        arts=(await env.DB.prepare('SELECT slug,id FROM articles WHERE author_uid=?').bind(uid).all()).results||[];
      }
    }catch(e){ report.errors.push('读取文章失败：'+((e&&e.message)||e)); }
    for(const a of arts){
      const slug=String(a.slug||'');
      if(!slug) continue;
      let id=String(a.id||'');
      try{
        if(!id && TOKEN && GDB){
          const q=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify({page_size:1,filter:{property:'Slug',rich_text:{equals:slug}}})});
          if(q.ok){ const qd=await q.json(); const pg=qd.results&&qd.results[0]; if(pg) id=pg.id; }
        }
        if(id){
          const pr=await fetch(N('pages/'+id),{method:'PATCH',headers:hnj,body:JSON.stringify({archived:true})});
          if(!pr.ok){
            const pe=await pr.json().catch(function(){ return {}; });
            throw new Error('Notion 归档失败：'+((pe&&pe.message)||pr.status));
          }
        }
      }catch(e){
        report.errors.push(slug+'：'+((e&&e.message)||e));
        continue;   /* 保留 D1 行，方便重试 */
      }
      try{ await env.DB.prepare('DELETE FROM articles WHERE slug=?').bind(slug).run(); }
      catch(e){ report.errors.push(slug+' D1：'+((e&&e.message)||e)); continue; }

      if(env.BLOG_KV){
        try{
          await env.BLOG_KV.delete(slug);
          await env.BLOG_KV.delete('rev:'+slug);
          await env.BLOG_KV.delete('hist:'+slug);
          const hk=await env.BLOG_KV.list({prefix:'hist:'+slug+':'});
          for(const k of hk.keys){ await env.BLOG_KV.delete(k.name); report.kv++; }
          const tk=await env.BLOG_KV.list({prefix:'trans:'+slug+':'});
          for(const k of tk.keys){ await env.BLOG_KV.delete(k.name); report.kv++; }
        }catch(e){ report.errors.push(slug+' KV：'+((e&&e.message)||e)); }
      }
      report.articles++;
    }
    if(report.errors.length){
      return json({ok:false,error:'文章没删干净，已中止（账号和其余数据未动，可重试）',report:report},500);
    }

    /* ② 评论：先记 slug 清 cl: 聚合缓存，再删 D1 */
    let cslugs=[];
    try{ cslugs=(await env.DB.prepare('SELECT DISTINCT slug FROM comments WHERE uid=?').bind(uid).all()).results||[]; }
    catch(e){}
    try{
      const cr=await env.DB.prepare('DELETE FROM comments WHERE uid=?').bind(uid).run();
      report.comments=(cr&&cr.meta&&Number(cr.meta.changes))||0;
    }catch(e){ report.errors.push('评论：'+((e&&e.message)||e)); }
    if(env.BLOG_KV){
      for(const s of cslugs){
        try{ await env.BLOG_KV.delete('cl:'+String(s.slug||'')); report.kv++; }catch(e){}
      }
    }

    /* ③ 私信 / 弹幕（表可能不存在，失败不阻断） */
    try{
      const mr=await env.DB.prepare('DELETE FROM messages WHERE from_uid=? OR to_uid=?').bind(uid,uid).run();
      report.messages=(mr&&mr.meta&&Number(mr.meta.changes))||0;
    }catch(e){}
    try{
      const dr=await env.DB.prepare('DELETE FROM danmaku WHERE uid=?').bind(uid).run();
      report.danmaku=(dr&&dr.meta&&Number(dr.meta.changes))||0;
    }catch(e){}

    if(report.errors.length){
      return json({ok:false,error:'内容没删干净，已中止（账号未删除，可重试）',report:report},500);
    }

    /* ④ users 行（这一步失败就什么都别清，直接报错） */
    try{ await env.DB.prepare('DELETE FROM users WHERE uid=?').bind(uid).run(); }
    catch(e){ return json({error:'删除用户行失败：'+((e&&e.message)||e)},500); }

    /* ⑤ KV：头像 / 旧 users 缓存 / 登录相关；session 单独扫 */
    const nick=String(row.nick||'');
    const user=String(row.username||'');
    const mail=String(row.email||'');
    if(env.BLOG_KV){
      const keys=['avatar:'+nick,'users:'+uid];
      if(user){
        keys.push('ban:'+user,'rp:'+user.toLowerCase(),'lf:'+user.toLowerCase());
      }
      if(mail) keys.push('rp:'+mail.toLowerCase());
      for(const k of keys){
        try{ await env.BLOG_KV.delete(k); report.kv++; }catch(e){}
      }
    }
    const sk=await killSessions(env,uid);
    report.sessions=sk.count;
    report.sessionScan=sk;

    return json({ok:true,report:report});
  }

  /* ===== IP 封禁（KV `ipban:*`，由 functions/_middleware.js 全站执行）=====
     GET  ?action=ipbans    → { list:[已封禁], active:[最近 7 天最活跃 IP], me }
     POST ?action=ipban     { ip, reason, days, force } → 封禁
     POST ?action=ipunban   { ip } → 解封
     · days=0（或省略）= 永久；也可以直接传 until（毫秒时间戳，给脚本用）
     · 支持单个 IP / IPv4 CIDR / IPv6 CIDR，规范化在 src/ipban.js
     · 默认不允许封当前管理端自己的 IP —— 虽然管理员 cookie 会放行，
       但换个浏览器 / 清了 cookie 就真进不来了，得留个 force 逃生口 */
  if(action==='ipbans' && request.method==='GET'){
    const list=await listBans(env);
    /* 活跃 IP 只是「候选」，D1 没绑 / visits 表不存在时留空，不影响封禁列表 */
    let active=[];
    if(env.DB){
      try{
        const since=Date.now()-7*86400000;
        const r=await env.DB.prepare("SELECT ip, COUNT(*) AS cnt, MAX(t) AS last, MAX(cc) AS cc FROM visits WHERE t>=? AND ip<>'' GROUP BY ip ORDER BY cnt DESC LIMIT 20").bind(since).all();
        active=(r.results||[]).map(function(x){ return {ip:x.ip,cnt:x.cnt,last:x.last,cc:x.cc||''}; });
      }catch(e){}
    }
    return json({list:list,active:active,me:request.headers.get('CF-Connecting-IP')||''});
  }
  if(action==='ipban' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const rule=normalizeRule(body.ip||body.rule||'');
    if(!rule) return json({error:'IP / 网段格式不对（例：1.2.3.4、1.2.3.0/24、2001:db8::/64）'},400);
    if(!env.BLOG_KV) return json({error:'KV 未绑定，无法保存封禁'},500);

    const me=request.headers.get('CF-Connecting-IP')||'';
    if(!body.force && me && ipInRule(me,rule)) return json({error:'这条规则会连你当前的 IP 一起封掉，已取消（确实要封请勾「强制」）',self:true},400);

    let until=Number(body.until)||0;
    if(until && (!isFinite(until) || until>Date.now()+10*365*86400000)) return json({error:'解封时间不合法'},400);
    if(!until){
      /* 上限 10 年：再长没有意义，也避免把异常大的数字写进 KV TTL */
      const days=Math.min(3650,Math.max(0,Number(body.days)||0));
      if(days>0) until=Date.now()+days*86400000;
    }
    if(until && until<=Date.now()) return json({error:'解封时间已经过去了'},400);
    const obj=await banIp(env,rule,{reason:body.reason,until:until,by:'admin'});
    if(!obj) return json({error:'保存失败'},500);
    return json({ok:true,ban:obj});
  }
  if(action==='ipunban' && request.method==='POST'){
    let body; try{ body=await request.json(); }catch(e){ return json({error:'无效'},400); }
    const raw=String(body.ip||body.rule||'').trim();
    if(!raw) return json({error:'参数错误'},400);
    if(!env.BLOG_KV) return json({error:'KV 未绑定，无法解封'},500);
    await unbanIp(env,raw);
    return json({ok:true});
  }

  /* 完整访客明细：分页 + 筛选 */

  if(action==='visits' && request.method==='GET' && env.DB){
    const page=Math.max(1,parseInt(url.searchParams.get('page')||'1',10)||1);
    const size=Math.min(200,Math.max(10,parseInt(url.searchParams.get('size')||'50',10)||50));
    const q=(url.searchParams.get('q')||'').trim();
    const cc=(url.searchParams.get('cc')||'').trim().toUpperCase();
    const pth=(url.searchParams.get('path')||'').trim();
    const from=(url.searchParams.get('from')||'').trim();
    const to=(url.searchParams.get('to')||'').trim();
    const hideAdmin=url.searchParams.get('hideAdmin')==='1';

    const wheres=[], args=[];
    if(q){ wheres.push('ip LIKE ?'); args.push('%'+q+'%'); }
    if(cc){ wheres.push('cc=?'); args.push(cc); }
    if(pth){ wheres.push('page LIKE ?'); args.push(pth+'%'); }
    if(from){ wheres.push('t>=?'); args.push(Date.parse(from+'T00:00:00+08:00')); }
    if(to){ wheres.push('t<?'); args.push(Date.parse(to+'T00:00:00+08:00')+86400000); }
    if(hideAdmin){ wheres.push("page NOT LIKE '/admin%'"); }
    const W=wheres.length?(' WHERE '+wheres.join(' AND ')):'';

    const cntSt=env.DB.prepare('SELECT COUNT(*) AS n FROM visits'+W);
    const uvSt =env.DB.prepare('SELECT COUNT(DISTINCT ip) AS n FROM visits'+W);
    const rowSt=env.DB.prepare('SELECT id,t,ip,cc,page FROM visits'+W+' ORDER BY id DESC LIMIT ? OFFSET ?');
    const total=((args.length?await cntSt.bind(...args).first():await cntSt.first())||{}).n||0;
    const uv   =((args.length?await uvSt.bind(...args).first() :await uvSt.first() )||{}).n||0;
    const off  =(page-1)*size;
    const rr   =await (args.length?rowSt.bind(...args,size,off):rowSt.bind(size,off)).all();

    return json({ ok:true, total, uv, page, size, pages:Math.max(1,Math.ceil(total/size)),
      rows:(rr.results||[]).map(v=>({id:v.id,t:v.t,ip:v.ip,cc:v.cc||'',page:v.page||''})) });
  }

  
  /* 数据统计（含国家聚合 + 时段） */
  if(action==='stats' && request.method==='GET'){
    let g=0,starred=0,totViews=0;
    const topPosts=[];
    /* ★ 翻页拉全（写法同 functions/api/stats.js）：Notion 单次最多 100 条，
       以前只查一次，「文章数 / 总浏览量」到 100 篇就封顶了。 */
    let acur;
    do{
      const qb={page_size:100};
      if(acur) qb.start_cursor=acur;
      const qg=await fetch(N('databases/'+GDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify(qb)});
      if(!qg.ok) break;
      const dg=await qg.json();
      const gl=dg.results||[];
      g+=gl.length;
      gl.forEach(it=>{ const x=it.properties||{}; const v=x.Views?.number||0; totViews+=v; if(x.Star?.checkbox) starred++; topPosts.push({title:x.Title?.title?.[0]?.plain_text||'',views:v}); });
      acur=dg.has_more?dg.next_cursor:null;
    }while(acur);
    topPosts.sort((a,b)=>b.views-a.views);

    /* ★ 评论的权威数据在 D1（Notion 只是双写备份，删掉的评论仍留在那边），
       所以「评论数」和「评论排行」优先查 D1；D1 没绑定时才退回 Notion 翻页。 */
    let cg=0, topCommenters=[];
    if(env.DB){
      try{ const r=await env.DB.prepare('SELECT COUNT(*) AS n FROM comments').first(); cg=(r&&r.n)||0; }catch(e){}
      try{
        const r=await env.DB.prepare("SELECT nickname, COUNT(*) AS cnt FROM comments WHERE nickname <> '匿名' GROUP BY nickname ORDER BY cnt DESC LIMIT 5").all();
        topCommenters=(r.results||[]).map(x=>({nick:x.nickname,count:x.cnt}));
      }catch(e){}
    }else{
      const cl=[];
      let ccur;
      do{
        const qb={page_size:100};
        if(ccur) qb.start_cursor=ccur;
        const qc=await fetch(N('databases/'+CDB+'/query'),{method:'POST',headers:hnj,body:JSON.stringify(qb)});
        if(!qc.ok) break;
        const dc=await qc.json();
        cl.push.apply(cl,dc.results||[]);
        ccur=dc.has_more?dc.next_cursor:null;
      }while(ccur);
      cg=cl.length;
      const nickc={};
      cl.forEach(it=>{ const x=it.properties||{}; const nick=x.Nickname?.rich_text?.[0]?.plain_text||'匿名'; nickc[nick]=(nickc[nick]||0)+1; });
      topCommenters=Object.keys(nickc).map(n=>({nick:n,count:nickc[n]})).sort((a,b)=>b.count-a.count).slice(0,5);
    }
    const DB=env.DB;
    if(DB){
      let todayPV=0,todayUV=0; const last7=[];
      for(let i=6;i>=0;i--){
        const dt=new Date(Date.now()-i*86400000).toISOString().slice(0,10);
        const row=await DB.prepare('SELECT pv,uv FROM stats_daily WHERE date=?').bind(dt).first();
        const pv=row?row.pv:0, uv=row?row.uv:0;
        last7.push({date:dt,pv,uv});
        if(i===0){ todayPV=pv; todayUV=uv; }
      }
      const rec=await DB.prepare('SELECT * FROM visits ORDER BY id DESC LIMIT 50').all();
      const recentVisits=(rec.results||[]).map(v=>({t:v.t,ip:v.ip,cc:v.cc||'',page:v.page||''}));
      const ccRows=await DB.prepare('SELECT cc, COUNT(*) AS cnt FROM visits GROUP BY cc ORDER BY cnt DESC').all();
      const countryAgg=(ccRows.results||[]).map(r=>({cc:r.cc||'?',count:r.cnt}));
      const hrRows=await DB.prepare("SELECT CAST(strftime('%H',datetime(t/1000,'unixepoch','+8 hours')) AS INTEGER) AS h, COUNT(*) AS c FROM visits GROUP BY h").all();
      const hours=Array(24).fill(0);
      (hrRows.results||[]).forEach(r=>{ hours[r.h]=r.c; });
      const tp=await DB.prepare('SELECT page, COUNT(*) AS cnt FROM visits GROUP BY page ORDER BY cnt DESC LIMIT 6').all();
      const topPagesArr=(tp.results||[]).map(r=>({page:r.page,count:r.cnt}));
      return json({articles:g,comments:cg,totalViews:totViews,starred,topPosts:topPosts.slice(0,6),topCommenters,todayPV,todayUV,last7,recentVisits,topPages:topPagesArr,countryAgg,hours});
    }
    return json({articles:g,comments:cg,totalViews:totViews,starred,topPosts:topPosts.slice(0,6),topCommenters,todayPV,todayUV,last7,recentVisits:[],topPages:[],countryAgg:[],hours:Array(24).fill(0)});
  }
  
  /* ===== 更新日志：往 Notion 页面追加块（后台「更新日志」面板一键更新） =====
     正文读的是同一页面：functions/api/rules.js 的 page=changelog。
     规则：新条目默认插到「最新版本：…」那一行下面（日志按日期倒序，新的在最上面），
     顺带把版本行改成「最新版本：<版本号>（<日期>）」。 */
  if(action==='changelog'){
    const CLG=env.CHANGELOG_PAGE_ID;
    if(!CLG) return json({error:'未配置 CHANGELOG_PAGE_ID'},500);

    /* 读页面开头（100 块，够定位版本行与第一个日期标题） */
    const readTop=async function(){
      const r=await fetch(N('blocks/'+CLG+'/children?page_size=100'),{headers:hn});
      const d=await r.json();
      if(!r.ok) throw new Error((d&&d.message)||'读取更新日志失败');
      return d.results||[];
    };

    /* 读：当前版本行 + 已有日期标题（面板预览、查重用） */
    if(request.method==='GET'){
      let kids=[];
      try{ kids=await readTop(); }catch(e){ return json({error:e.message},400); }
      let ver='';
      const dates=[];
      kids.forEach(function(b){
        const t=blockText(b);
        if(!ver && b.type==='paragraph' && /^最新版本/.test(t)) ver=t;
        if(b.type==='heading_2' && /^\d{4}-\d{2}-\d{2}/.test(t)) dates.push(t);
      });
      return json({ok:true,version:ver,dates:dates});
    }

    /* 写：追加日志块 + 改版本行 */
    if(request.method==='POST'){
      let body; try{ body=await request.json(); }catch(e){}
      const text=String((body&&body.text)||'').trim();
      if(!text) return json({error:'日志内容为空'},400);
      const blocks=mdToBlocks(text);
      if(!blocks.length) return json({error:'没有可写入的内容'},400);
      if(blocks.length>200) return json({error:'一次最多 200 块，请分批提交'},400);
      if(!blocks.some(function(b){ return b.type==='heading_2'; })) return json({error:'缺少日期标题行，例如：## 2026-10-02'},400);

      let kids=[];
      try{ kids=await readTop(); }catch(e){ return json({error:e.message},400); }

      /* 查重：同一日期已经写过就先拦住（防手抖重复提交），除非勾了允许 */
      const dup=[];
      blocks.forEach(function(b){
        if(b.type!=='heading_2') return;
        const t=blockText(b);
        if(t && kids.some(function(k){ return k.type==='heading_2' && blockText(k)===t; })) dup.push(t);
      });
      if(dup.length && !(body&&body.force)){
        return json({error:'日期已存在：'+dup.join('、')+'（确认要重复追加请勾选「允许重复日期」）',dups:dup},409);
      }

      /* 锚点 = 「最新版本」那一段，新块插在它后面 */
      let anchor='';
      for(let i=0;i<kids.length;i++){
        if(kids[i].type==='paragraph' && /^最新版本/.test(blockText(kids[i]))){ anchor=kids[i].id; break; }
      }

      /* 版本行 */
      const ver=String((body&&body.version)||'').trim();
      const date=String((body&&body.date)||'').trim() || new Date(Date.now()+8*3600000).toISOString().slice(0,10);
      let verLine='';
      if(ver && anchor){
        verLine='最新版本：'+ver+'（'+date+'）';
        const pr=await fetch(N('blocks/'+anchor),{method:'PATCH',headers:hnj,body:JSON.stringify({paragraph:{rich_text:[{type:'text',text:{content:verLine}}]}})});
        if(!pr.ok){ const pe=await pr.json(); return json({error:'版本行更新失败：'+((pe&&pe.message)||pr.status)},400); }
      }

      /* 分批写入（Notion 单次 ≤100 块）；后一批挂在前一批最后一块后面，保持顺序 */
      let inserted=0;
      for(let i=0;i<blocks.length;i+=100){
        const chunk=blocks.slice(i,i+100);
        const wr=await fetch(N('blocks/'+CLG+'/children'),{method:'PATCH',headers:hnj,
          body:JSON.stringify(anchor?{children:chunk,after:anchor}:{children:chunk})});
        const wd=await wr.json();
        if(!wr.ok) return json({error:'写入失败：'+((wd&&wd.message)||wr.status)+'（已写入 '+inserted+' 块）',inserted:inserted},400);
        inserted+=chunk.length;
        if(anchor && wd.results && wd.results.length) anchor=wd.results[wd.results.length-1].id;
      }
      return json({ok:true,inserted:inserted,versionLine:verLine,date:date,anchored:!!anchor});
    }
    return json({error:'不支持的方法'},405);
  }

  return json({error:'not found'},404);
}

function dayExp(firstMs){ var t=msOf(firstMs); if(!t) return 0; var d=Math.floor((Date.now()-t)/86400000); return Math.max(1,d+1); }
function lvOfExp(e){ if(e<=0) return 0; if(e<200) return 1; if(e<1500) return 2; if(e<4500) return 3; if(e<10800) return 4; if(e<28800) return 5; if(e<50000) return 6; return 7; }
/* ★ 2026-11-11：访客昵称（n:<昵称>）资料行的 first_login 常是 0 / "0.0"（没有注册时间）。
   前台 /api/user 已经用「最早一篇文章的日期」兜底算经验，
   后台列表 / 详情走同一口径 —— 否则同一个昵称「后台 Lv.0、前台 Lv.2」。 */
function earliestArticleMs(list){
  let min=0;
  (list||[]).forEach(function(a){ const t=msOf(a&&a.date); if(t&&(!min||t<min)) min=t; });
  return min;
}
function withArticleFirst(u, firstMs){
  if(!u || !firstMs || msOf(u.first_login)) return u;
  return Object.assign({}, u, { first_login: firstMs });
}

/* ===== 更新日志用的小工具（配合上面 action=changelog） =====
   ★ 块类型必须和渲染器（functions/api/rules.js 的 renderRules）对得上：
     heading_2 → 页面上是 h3（日期标题就是它）、bulleted_list_item → li、paragraph → p、quote → 引用。 */
/* 取块的纯文本。★ 兼容两种形状：Notion 返回的是 plain_text，
   而本文件自己拼出来的块只有 text.content —— 查重时两边都要能读。 */
function blockText(b){
  const t=b&&b.type;
  const rt=(t&&b[t]&&b[t].rich_text)||[];
  return rt.map(function(x){ return x.plain_text!=null?x.plain_text:((x.text&&x.text.content)||''); }).join('');
}
/* 行内格式：`代码` → code 注解，**加粗** → bold 注解。
   ★ 站点渲染只取 plain_text，所以注解纯粹是让 Notion 里好读；反引号/星号不会出现在页面上。 */
function rtSegs(s){
  const raw=String(s==null?'':s).slice(0,1900);   /* Notion 单段上限 2000 */
  const out=[];
  raw.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).forEach(function(seg){
    if(!seg) return;
    if(/^\*\*[^*]+\*\*$/.test(seg)) out.push({type:'text',text:{content:seg.slice(2,-2)},annotations:{bold:true}});
    else if(/^`[^`]+`$/.test(seg)) out.push({type:'text',text:{content:seg.slice(1,-1)},annotations:{code:true}});
    else out.push({type:'text',text:{content:seg}});
  });
  return out.length?out:[{type:'text',text:{content:''}}];
}
/* markdown 行 → Notion 块：
   ## / ### → heading_2（页面显示成 h3）；# → heading_1（h2）；- * + → 项目符号；> → 引用；其余 → 段落 */
function mdToBlocks(text){
  const out=[];
  String(text||'').replace(/\r\n?/g,'\n').split('\n').forEach(function(line){
    const l=line.replace(/\s+$/,'');
    if(!l.trim()) return;
    if(/^\s*#{1,3}\s*$/.test(l) || /^\s*[-*+]\s*$/.test(l)) return;   /* 空标题 / 空条目跳过 */
    let m;
    if((m=l.match(/^\s*#{2,3}\s+(.*)$/))) out.push({object:'block',type:'heading_2',heading_2:{rich_text:rtSegs(m[1])}});
    else if((m=l.match(/^\s*#\s+(.*)$/))) out.push({object:'block',type:'heading_1',heading_1:{rich_text:rtSegs(m[1])}});
    else if((m=l.match(/^\s*[-*+]\s+(.*)$/))) out.push({object:'block',type:'bulleted_list_item',bulleted_list_item:{rich_text:rtSegs(m[1])}});
    else if((m=l.match(/^\s*>\s+(.*)$/))) out.push({object:'block',type:'quote',quote:{rich_text:rtSegs(m[1])}});
    else out.push({object:'block',type:'paragraph',paragraph:{rich_text:rtSegs(l)}});
  });
  return out;
}
