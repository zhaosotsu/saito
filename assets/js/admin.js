const API='/api/admin';
/* ★ 2026-10-30 安全改造：后台令牌已改成 HttpOnly cookie（JS 读不到，也偷不走）。
   这里主动清掉老版本留在 localStorage 的 admin_token —— 它还有 12 小时有效期，
   留在 localStorage 等于把钥匙放在明面上（任何 XSS 都能直接读）。
   token 变量保留为空串：下面几十处 'Bearer ' + token 不用全改，
   空令牌时后端 src/adminauth.js 会自动改用 cookie。 */
let token='';
try { localStorage.removeItem('admin_token'); } catch(e) {}
let quill=null;
window._turnstile='';
window.onTurnstile=function(t){ window._turnstile=t; };

document.getElementById('themeToggle').addEventListener('click',function(){
  document.body.classList.add('theme-anim');
  const toggle=()=>document.documentElement.classList.toggle('dark');
  if(document.startViewTransition){ document.startViewTransition(toggle); }
  else { toggle(); }
  setTimeout(function(){ document.body.classList.remove('theme-anim'); },500);
});
document.querySelectorAll('#navs [data-m]').forEach(function(a){ a.addEventListener('click',function(){ document.querySelectorAll('#navs [data-m]').forEach(function(x){x.classList.remove('on');}); a.classList.add('on'); nav(a.dataset.m); }); });

async function doLogin(){
  const pass = document.getElementById('pass').value;
  const tur = window._turnstile || (typeof turnstile!=='undefined' ? turnstile.getResponse() : '');
  if(!tur){ document.getElementById('msg').textContent='请完成人机验证'; return; }
  const r = await fetch(API+'?action=login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({pass, token:tur})});
  const d = await r.json();
  if(d.ok){ token=''; showMain(); nav('article'); }
  else document.getElementById('msg').textContent = d.error || '密码错误';
}
function logout(){ localStorage.removeItem('admin_token'); fetch(API+'?action=logout',{method:'POST'}).catch(function(){}).then(function(){ location.reload(); }); }
async function check(){ try{ const r=await fetch(API+'?action=check',{headers:{'Authorization':'Bearer '+token}}); const d=await r.json(); return d.ok; }catch(e){ return false; } }
function showMain(){ document.getElementById('login').classList.add('hidden'); document.getElementById('main').classList.remove('hidden'); var l=document.getElementById('logoutBtn'); if(l) l.style.display='inline-flex'; }
function panel(h){ const el=document.getElementById('panel'); el.innerHTML=h; el.classList.remove('panel-in'); void el.offsetWidth; el.classList.add('panel-in'); }
function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function jq(s){ return esc(String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'")); }
/* ================= 编辑器 = 前台 blog.js 同一套 ================= */
let ed=null, edMode='text', edWiki=false;

function mdEsc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function mdInline(s){
  let t=mdEsc(s);
  t=t.replace(/`([^`]+)`/g,'<code>$1</code>');
  t=t.replace(/\*\*\*([^*]+)\*\*\*/g,'<strong><em>$1</em></strong>');
  t=t.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
  t=t.replace(/\*([^*]+)\*/g,'<em>$1</em>');
  t=t.replace(/~~([^~]+)~~/g,'<del>$1</del>');
  t=t.replace(/\[([^\]]+)\]\(([^)]+)\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>');
  return t;
}
/* 网易云播放器条：直接产出成品 iframe（结构同前台 blog-md.js / article-media.js）
   支持：网易云: 186016 / 网易云: 歌单:24381616 / 分享链接 / 官方整段 iframe */
const M163_TYPE={song:2,album:1,playlist:0,djradio:3,program:4};
const M163_CN={'单曲':2,'歌曲':2,'专辑':1,'歌单':0,'电台':3,'节目':4};
function m163Code(v){
  const s=String(v||'').trim();
  if(/^\d+$/.test(s)) return Number(s);
  let c=M163_TYPE[s.toLowerCase()];
  if(c==null) c=M163_CN[s];
  return c==null?2:c;
}
function m163Html(raw){
  const s=String(raw||'').replace(/[\r\n\t]+/g,' ').replace(/&amp;/gi,'&').trim();
  if(!s) return '';
  let type=2,id='';
  const fm=s.match(/<iframe[^>]*\ssrc\s*=\s*["']?([^"'\s>]+)/i);
  const u=fm?fm[1]:(s.match(/^https?:\/\/[^\s"'<>|]+/i)||[''])[0];
  if(u && /music\.163\.com/i.test(u)){
    const mi=u.match(/[?&]id=(\d+)/), mt=u.match(/[?&]type=(\d+)/), mk=u.match(/(?:[?&#/])(song|album|playlist|djradio|program)/i);
    if(mi){ type=mt?Number(mt[1]):(mk?m163Code(mk[1]):2); id=mi[1]; }
    else{
      const mp=u.match(/\/(song|album|playlist|djradio|program)\/(\d{3,})/i);
      if(!mp) return '';
      type=m163Code(mp[1]); id=mp[2];
    }
  }else{
    const pm=s.match(/^([^\s:：]{1,8})\s*[:：]\s*(\d{3,})$/);
    if(pm){ type=m163Code(pm[1]); id=pm[2]; }
    else if(/^\d{3,}$/.test(s)){ id=s; }
    else return '';
  }
  return '<div class="embed m163" style="position:relative;aspect-ratio:auto;height:86px;overflow:hidden;margin:1.7rem 0">'
       + '<iframe src="https://music.163.com/outchain/player?type='+type+'&amp;id='+id+'&amp;auto=0&amp;height=66"'
       + ' style="position:absolute;inset:0;width:100%;height:100%;border:0;display:block"></iframe></div>';
}
/* ===== 表格：表头行 + 分隔行（|---|---|）→ <table> =====
   ★ 必须和前台 blog-md.js 保持一致：以前两个入口都不认表格，
     文本模式写出来的表格会整行原样显示成「| 姓名 | 年龄 |」。 */
function mdSplitCells(l){
  const c=String(l).trim().split('|');
  if(c.length && !c[0].trim()) c.shift();
  if(c.length && !c[c.length-1].trim()) c.pop();
  return c.map(x=>x.trim());
}
function mdIsSepRow(l){
  return /^[\s:|-]+$/.test(String(l).trim()) && /-{2,}/.test(String(l));
}
/* 表头行 + 分隔行，且列数必须一致（不然「a | b」+「----」会被误判成表格） */
function mdIsTableRow(l,next){
  return String(l).indexOf('|')>=0 && mdIsSepRow(next)
      && mdSplitCells(l).length===mdSplitCells(next).length;
}
function mdAlignOf(sep){
  const s=String(sep||'').trim();
  if(/^:-+:$/.test(s)) return 'center';
  if(/^:-+$/.test(s)) return 'left';
  if(/^-+:$/.test(s)) return 'right';
  return '';
}
const MD_TD='border:1px solid currentColor;padding:6px 10px';
function mdTableView(rows){
  const head=mdSplitCells(rows[0]), sep=mdSplitCells(rows[1]||'');
  let h='<div style="overflow-x:auto;margin:1.2rem 0"><table style="border-collapse:collapse;width:100%;font-size:.94em"><thead><tr>';
  for(let i=0;i<head.length;i++){
    const al=mdAlignOf(sep[i]);
    h+='<th style="'+MD_TD+';font-weight:700;background:rgba(59,130,246,.08)'+(al?';text-align:'+al:'')+'">'+mdInline(head[i])+'</th>';
  }
  h+='</tr></thead><tbody>';
  for(let r=2;r<rows.length;r++){
    const cs=mdSplitCells(rows[r]);
    if(!cs.length || (cs.length===1 && !cs[0])) continue;
    h+='<tr>';
    for(let j=0;j<head.length;j++){
      const a2=mdAlignOf(sep[j]);
      h+='<td style="'+MD_TD+(a2?';text-align:'+a2:'')+'">'+mdInline(cs[j]||'')+'</td>';
    }
    h+='</tr>';
  }
  return h+'</tbody></table></div>';
}
/* <table> → markdown 表格：富文本切回文本模式时不再丢表格 */
function mdTableToMd(el){
  const trs=[]; for(const tr of el.querySelectorAll('tr')) trs.push(tr);
  if(!trs.length) return '';
  const rowCells=tr=>{ const cs=[]; for(const td of tr.children) cs.push(String(mdInlineOf(td)).replace(/\s*\n\s*/g,' ').trim()); return cs; };
  const head=rowCells(trs[0]), out=[];
  out.push('| '+head.join(' | ')+' |');
  out.push('| '+head.map(()=>'---').join(' | ')+' |');
  for(let r=1;r<trs.length;r++) out.push('| '+rowCells(trs[r]).join(' | ')+' |');
  return out.join('\n');
}
function markdownToHtml(md){
  if(!md) return '';
  const lines=String(md).split(/\r?\n/), out=[]; let ul=false, ol=false;
  const close=()=>{ if(ul){out.push('</ul>');ul=false;} if(ol){out.push('</ol>');ol=false;} };
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    /* 媒体行：短写法 i: / v: / a: / s: / l: 与旧写法「图: / 视频: / 音乐: / live:」都认。
       live 行保持纯文本（<p>），后台的 wangEditor 会把 <figure> 拆散，保存后就变成图 + 视频两行。
       堆叠照片（s:）同理，只留一行文本，由文章页 article-stack.js 组装。 */
    const sm=line.match(/^(?:s|stk|stack|堆叠|相册|图集)[:：]\s*(.+)$/i);
    if(sm && /^(?:https?:\/\/|\/)\S*\s*[|｜]/.test(sm[1].trim())){
      close(); out.push('<p>s: '+mdEsc(sm[1].trim())+'</p>'); continue;
    }
    const lm=line.match(/^(?:l|lp|live|lives|实况)[:：]\s*((?:https?:\/\/|\/)\S+)\s*[|｜]\s*((?:https?:\/\/|\/)\S+)\s*$/i);
    if(lm){ close(); out.push('<p>l: '+mdEsc(lm[1])+' | '+mdEsc(lm[2])+'</p>'); continue; }
    const im=line.match(/^(?:i|图)[:：]\s*((?:https?:\/\/|\/)\S.*)$/);
    if(im){ close(); out.push('<figure><img src="'+mdEsc(im[1].trim())+'" alt="" loading="lazy" style="max-width:100%;border-radius:12px"></figure>'); continue; }
    const vm=line.match(/^(?:v|视频|影片|video)[:：]\s*((?:https?:\/\/|\/)\S.*)$/i);
    if(vm){ close();
      /* 行尾 ` #mv` = 这个视频要在歌曲全屏里当 MV；不写就只是正文里的独立视频 */
      const vMv=/\s#mv\s*$/i.test(vm[1]);
      const vSrc=vm[1].replace(/\s#mv\s*$/i,'').trim();
      out.push('<figure'+(vMv?' data-mv="1"':'')+'><video src="'+mdEsc(vSrc)+'" controls playsinline style="max-width:100%;border-radius:12px;background:#000"></video></figure>'); continue; }
    const am=line.match(/^(?:a|音乐|audio)[:：]\s*((?:https?:\/\/|\/)\S.*)$/i);
    if(am){ close(); out.push('<figure><audio src="'+mdEsc(am[1].trim())+'" controls preload="metadata" style="width:100%"></audio></figure>'); continue; }
    const bm=line.match(/^bili(?:bili)?:\s*(BV[a-zA-Z0-9]+|av\d+)/i);
    if(bm){ close(); const id=bm[1]; const q=/^BV/i.test(id)?('bvid='+id):('aid='+id.replace(/^av/i,''));
      /* 行尾 ` #mv` = 这个 B站视频当全屏 MV；不写就是正文里的独立嵌入（不进全屏） */
      const bMv=/\s#mv\s*$/i.test(line)?' data-mv="1"':'';
      out.push('<div'+bMv+' style="margin:1.5rem 0"><iframe src="https://player.bilibili.com/player.html?'+q+'&page=1&high_quality=1&danmaku=0&autoplay=0" scrolling="no" frameborder="no" allowfullscreen="true" style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px;display:block;background:#000"></iframe></div>'); continue; }
    const nm=line.match(/^(?:网易云音乐|网易云|music163|netease)[:：]\s*(.+)$/i);
    if(nm){ close(); const m163=m163Html(nm[1]); if(m163){ out.push(m163); continue; } }

    /* 表格：本行含 | 且下一行是分隔行（|---|---|） */
    if(i+1<lines.length && mdIsTableRow(line,lines[i+1])){
      close();
      const rows=[line]; i++;
      while(i<lines.length && lines[i].indexOf('|')>=0){ rows.push(lines[i]); i++; }
      i--;                       /* 多走了一行，交还给外层循环 */
      out.push(mdTableView(rows)); continue;
    }
    /* 围栏代码块 ```lang ... ``` */
    if(/^\s*```/.test(line)){
      close();
      const codeBuf=[]; i++;
      while(i<lines.length && !/^\s*```\s*$/.test(lines[i])){ codeBuf.push(lines[i]); i++; }
      out.push('<pre><code>'+mdEsc(codeBuf.join('\n'))+'</code></pre>'); continue;
    }
    const h=line.match(/^(#{1,6})\s+(.*)/);
    if(h){ close(); out.push('<h'+h[1].length+'>'+mdInline(line.slice(h[1].length).trim())+'</h'+h[1].length+'>'); continue; }
    const qm=line.match(/^>\s?(.*)/);
    if(qm){ close(); out.push('<blockquote>'+mdInline(qm[1])+'</blockquote>'); continue; }
    const om=line.match(/^\d+[.、]\s+(.*)/);
    if(om){ if(!ol){out.push('<ol>');ol=true;} out.push('<li>'+mdInline(om[1])+'</li>'); continue; }
    const um=line.match(/^\s*[-*]\s+(.*)/);
    if(um){ if(!ul){out.push('<ul>');ul=true;} out.push('<li>'+mdInline(um[1])+'</li>'); continue; }
    if(/^\s*[-*_]{3,}\s*$/.test(line.trim())){ close(); out.push('<hr>'); continue; }
    if(/^\s*$/.test(line)){ close(); out.push('<p><br></p>'); continue; }
    close(); out.push('<p>'+mdInline(line)+'</p>');
  }
  close();
  return out.join('');
}
function mdInlineOf(node){
  if(node.nodeType===3) return node.textContent;
  if(node.nodeType===1){
    const tag=node.tagName.toLowerCase(); let inner='';
    for(const cn of node.childNodes) inner+=mdInlineOf(cn);
    if(tag==='strong'||tag==='b') return '**'+inner+'**';
    if(tag==='em'||tag==='i') return '*'+inner+'*';
    if(tag==='code') return '`'+inner+'`';
    if(tag==='del') return '~~'+inner+'~~';
    if(tag==='a'){
      const href=String(node.getAttribute('href')||'');
      if(href && inner.trim()===href) return href;   /* 自动链接别变成 [URL](URL) */
      return '['+inner+']('+href+')';
    }
    if(tag==='br') return '\n';
    return inner;
  }
  return '';
}
/* 实况组件（figure.lp / 带 LIVE 角标的容器）→ 一行 live 语法 */
function mdLiveLine(node){
  if(!node || !node.querySelector) return '';
  const im=node.querySelector('img'), vd=node.querySelector('video');
  if(!im||!vd) return '';
  const iu=String(im.getAttribute('src')||'').trim(), vu=String(vd.getAttribute('src')||'').trim();
  if(!iu||!vu) return '';
  const tagged=/(^|\s)lp(\s|$)/.test(String(node.className||'')) || !!node.querySelector('.lp-tag, .lp-hint');
  return tagged ? ('l: '+iu+' | '+vu) : '';
}
const MD_LIVE_NOISE=/^(?:LIVE)?(?:长按|悬停|点击|轻点|按下)?播放实况$|^LIVE$/i;
/* 堆叠照片组件 → 一行 s: 语法（数据在 .stk-deck 的 data-items 里） */
function mdStackLine(node){
  if(!node || !node.getAttribute) return '';
  if(!/(^|\s)stk(\s|$)/.test(String(node.className||''))) return '';
  const deck=node.querySelector('.stk-deck')||node;
  let items;
  try{ items=JSON.parse(decodeURIComponent(deck.getAttribute('data-items')||'')); }catch(e){ return ''; }
  if(!items || !items.length) return '';
  const parts=[];
  for(const it of items){
    const img=String((it&&it.img)||'').trim(), vid=String((it&&it.vid)||'').trim();
    if(!img && !vid) continue;
    parts.push(vid?(img?img+'~'+vid:vid):img);
  }
  return parts.length?('s: '+parts.join(' | ')):'';
}
function mdMergeLive(list){
  const out=[];
  for(let i=0;i<list.length;i++){
    const im=String(list[i]).trim().match(/^i[:：]\s*(\S+)$/);
    if(!im){ out.push(list[i]); continue; }
    const j=i+1; let k=j, n=0;
    while(k<list.length && MD_LIVE_NOISE.test(String(list[k]).replace(/\s+/g,''))){ k++; n++; }
    const v1=k<list.length?String(list[k]).trim().match(/^v[:：]\s*(\S+)$/):null;
    if(v1 && n){ out.push('l: '+im[1]+' | '+v1[1]); i=k; while(i+1<list.length&&MD_LIVE_NOISE.test(String(list[i+1]).replace(/\s+/g,''))) i++; continue; }
    if(!n && i+1<list.length){
      const v2=String(list[i+1]).trim().match(/^v[:：]\s*(\S+)$/);
      if(v2){
        let m=i+2,c=0;
        while(m<list.length&&MD_LIVE_NOISE.test(String(list[m]).replace(/\s+/g,''))){ m++; c++; }
        if(c){ out.push('l: '+im[1]+' | '+v2[1]); i=m-1; continue; }
      }
    }
    out.push(list[i]);
  }
  return out;
}
function mdNode(node,lines){
  if(node.nodeType!==1) return;
  const tag=node.tagName.toLowerCase();
  if(tag==='figure'){
    const lp=mdLiveLine(node);
    if(lp){ lines.push(lp); return; }
    for(const cn of node.childNodes) mdNode(cn,lines);
    return;
  }
  if(tag==='table'){ const tmd=mdTableToMd(node); if(tmd) lines.push(tmd); return; }
  if(tag==='iframe'){
    const src=node.getAttribute('src')||'';
    const m163=src.match(/music\.163\.com\/outchain/i)?src.match(/[?&]id=(\d+)/):null;
    if(m163){
      const t=src.match(/[?&]type=(\d+)/);
      const code=t?Number(t[1]):2;
      lines.push('网易云:'+(code===2?m163[1]:code+':'+m163[1]));
      return;
    }
    const b=src.match(/[?&]bvid=([^&]+)/i), a=src.match(/[?&]aid=([^&]+)/i);
    const mv=(node.closest && node.closest('[data-mv]'))?' #mv':'';   /* 反向：带 data-mv 的还原标记 */
    if(b) lines.push('bili:'+b[1]+mv);
    else if(a) lines.push('bili:av'+a[1]+mv);
    else if(src) lines.push('iframe:'+src);   /* 其它嵌入：保留，别丢 */
    return;
  }
  if(tag==='img'){ const s=node.getAttribute('src'); if(s) lines.push('i:'+s); return; }
  if(tag==='video'){ const s=node.getAttribute('src'); const mv=(node.closest && node.closest('[data-mv]'))?' #mv':''; if(s) lines.push('v:'+s+mv); return; }
  if(tag==='audio'){ const s=node.getAttribute('src'); if(s) lines.push('a:'+s); return; }
  if(/^h[1-6]$/.test(tag)){ const lv=Math.min(6,Math.max(1,parseInt(tag.slice(1),10)-1)); lines.push('#'.repeat(lv)+' '+mdInlineOf(node).trim()); return; }
  if(tag==='li'){ lines.push('- '+mdInlineOf(node).trim()); return; }
  if(tag==='blockquote'){ lines.push('> '+mdInlineOf(node).trim()); return; }
  if(tag==='hr'){ lines.push('---'); return; }
  if(tag==='pre'){ lines.push('```\n'+String(node.textContent||'').replace(/\n$/,'')+'\n```'); return; }
  if(tag==='p'||tag==='div'||tag==='span'||tag==='section'||tag==='article'){
    const sk=mdStackLine(node);
    if(sk){ lines.push(sk); return; }
    const lp=mdLiveLine(node);
    if(lp){ lines.push(lp); return; }
    let buf='';
    for(const cn of node.childNodes){
      if(cn.nodeType===3){ buf+=cn.textContent; continue; }
      if(cn.nodeType!==1) continue;
      const ct=cn.tagName.toLowerCase();
      /* LIVE 角标 / 悬停提示是实况组件的装饰文字，不是正文 */
      if(/(^|\s)lp-(tag|hint)(\s|$)/.test(String(cn.className||''))) continue;
      if(ct==='img'||ct==='video'||ct==='audio'||ct==='iframe'||ct==='figure'||ct==='table'){
        if(buf.trim()){ lines.push(buf.trim()); buf=''; }
        mdNode(cn,lines);
      } else buf+=mdInlineOf(cn);
    }
    if(buf.trim()) lines.push(buf.trim());
    return;
  }
  for(const cn of node.childNodes) mdNode(cn,lines);
}
function htmlToMarkdown(html){
  if(!html) return '';
  const el=document.createElement('div'); el.innerHTML=html;
  const lines=[]; for(const cn of el.childNodes) mdNode(cn,lines);
  return mdMergeLive(lines).join('\n').replace(/\n{3,}/g,'\n\n');
}
/* 剪贴板里的网易云内容 → 一行文本语法（认不出来返回空串） */
function m163LineFromText(raw){
  const s=String(raw||'').replace(/[\r\n\t]+/g,' ').replace(/&amp;/gi,'&').trim();
  if(!s) return '';
  const fm=s.match(/<iframe[^>]*\ssrc\s*=\s*["']?([^"'\s>]+)/i);
  const u=fm?fm[1]:(s.match(/^https?:\/\/[^\s"'<>|]+/i)||[''])[0];
  if(!u || !/music\.163\.com/i.test(u)) return '';
  const mi=u.match(/[?&]id=(\d+)/);
  const mt=u.match(/[?&]type=(\d+)/);
  const mk=u.match(/(?:[?&#/])(song|album|playlist|djradio|program)/i);
  if(mi){ const c=mt?Number(mt[1]):(mk?m163Code(mk[1]):2); return '网易云: '+(c===2?'':c+':')+mi[1]; }
  const mp=u.match(/\/(song|album|playlist|djradio|program)\/(\d{3,})/i);
  if(mp){ const c=m163Code(mp[1]); return '网易云: '+(c===2?'':c+':')+mp[2]; }
  return '';
}
/* 富文本粘贴拦截：wangEditor 会吃掉 <iframe>，而网易云官方嵌入代码就是 iframe。
   剪贴板里出现 music.163.com 就转成「网易云: ID」，其它内容一律放行。 */
function bindM163Paste(){
  const box=document.querySelector('#ed-content .w-e-text');
  if(!box || box._m163Paste) return;
  box._m163Paste=true;
  box.addEventListener('paste', function(e){
    const dt=e.clipboardData; if(!dt) return;
    let txt='', html='';
    try{ txt=dt.getData('text/plain')||''; html=dt.getData('text/html')||''; }catch(err){}
    if(!/music\.163\.com/i.test(txt+html)) return;
    const line=m163LineFromText(txt.trim()||html);
    if(!line) return;
    e.preventDefault(); e.stopPropagation();
    box.focus();
    document.execCommand('insertText', false, line);
  }, true);
}
function edSwitchMode(mode){
  const ta=document.getElementById('ed-md'), box=document.getElementById('ed-content');
  const bt=document.getElementById('ed-mode-text'), br=document.getElementById('ed-mode-rich');
  if(!ta||!box||!bt||!br) return;
  /* ★ 百科条目存的是 wikitext（<!--wiki--> 开头），不能丢进富文本编辑器：
     富文本会把 {{模板}} / [[内链]] 当普通文字，保存后语法就没了。 */
  if(edWiki && mode==='rich'){ alert('这是百科条目（wikitext），请用源码模式编辑。'); return; }
  if(edMode==='rich' && ed && mode==='text') ta.value=htmlToMarkdown(ed.txt.html());
  edMode=mode;
  if(mode==='rich'){
    ta.classList.add('hidden'); box.classList.remove('hidden');
    br.className='btn btn-primary'; bt.className='btn btn-ghost';
    if(!ed && window.wangEditor){
      ed=new window.wangEditor(box);
      ed.config.placeholder='开始撰写正文…';
      ed.config.zIndex=100;
      ed.config.customUpload=function(files,insert){
        if(!files||!files[0]) return;
        const fd=new FormData(); fd.append('file',files[0]);
        fetch('/api/upload',{method:'POST',body:fd}).then(r=>r.json())
          .then(d=>{ if(d.ok) insert(d.url,'',''); else alert(d.error||'上传失败'); }).catch(()=>alert('上传失败'));
      };
      ed.create();
      bindM163Paste();
    }
    if(ed) ed.txt.html(ta.value.trim()?markdownToHtml(ta.value):'<p><br></p>');
  }else{
    box.classList.add('hidden'); ta.classList.remove('hidden');
    bt.className='btn btn-primary'; br.className='btn btn-ghost';
  }
}
function edLoad(html){
  if(ed){ try{ ed.destroy(); }catch(e){} ed=null; }
  edMode='text';
  edWiki=/^\s*<!--\s*wiki/i.test(String(html||''));
  const ta=document.getElementById('ed-md'), box=document.getElementById('ed-content');
  const bt=document.getElementById('ed-mode-text'), br=document.getElementById('ed-mode-rich');
  if(bt) bt.className='btn btn-primary';
  if(br) br.className='btn btn-ghost';
  if(box){ box.classList.add('hidden'); box.innerHTML=''; }
  if(ta){
    ta.classList.remove('hidden');
    ta.value=edWiki ? String(html||'') : htmlToMarkdown(html||'');
    ta.placeholder=edWiki ? '百科 wikitext：以 <!--wiki--> 开头，模板 / 内链 / 表格都按原文保存' : '';
  }
}
function edGetHtml(){
  if(edWiki){ const ta=document.getElementById('ed-md'); return ta?ta.value:''; }
  if(edMode==='rich' && ed) return ed.txt.html();
  const ta=document.getElementById('ed-md');
  return markdownToHtml(ta?ta.value:'');
}
function nav(m){ if(m==='article') return articleView(); if(m==='comment') return commentView(); if(m==='setting') return settingView(); if(m==='user') return userView(); if(m==='stats') return statsView(); if(m==='visits') return visitsView(); if(m==='ipban') return ipbanView(); if(m==='changelog') return changelogView(); if(m==='study') return studyView(); if(m==='moderation') return moderationView(); if(m==='digest') return digestView(); }

/* ===== 更新日志（写 Notion 页面：/api/admin?action=changelog） =====
   ★ 格式必须和 changelog.html 的渲染器（functions/api/rules.js）对得上：
     `## 日期` → 日期小标题，`- 条目` → 项目符号。提交后新块插在「最新版本：…」那行下面（日志倒序）。 */
function clgDate(){ const d=new Date(Date.now()+8*3600000); return d.toISOString().slice(0,10); }
function clgTpl(){ return '## '+clgDate()+'\n- \n'; }
async function changelogView(){
  panel('<h3 class="text-lg font-semibold mb-1">更新日志</h3>'+
    '<div class="text-xs mb-4" style="color:var(--dim)">写入 Notion 更新日志页 · 新条目插在「最新版本」下面 · 日期按北京时间</div>'+
    '<div id="clg-now" class="list-item col mb-4"><div class="text-sm" style="color:var(--dim)">读取中…</div></div>'+
    '<div class="grid gap-3 mb-3" style="grid-template-columns:1fr 1fr 1fr">'+
      '<div class="field"><label>版本号（留空则不改版本行）</label><input id="clg-ver" class="input" placeholder="V1.8.0"></div>'+
      '<div class="field"><label>版本日期</label><input id="clg-date" class="input" value="'+clgDate()+'"></div>'+
      '<div class="field"><label>重复保护</label><label class="flex items-center gap-2 text-sm mt-2" style="color:var(--dim)"><input id="clg-force" type="checkbox"> 允许同一天追加多条</label></div>'+
    '</div>'+
    '<div class="field mb-4"><label>日志内容（markdown：<b>## 2026-10-02</b> 开头，条目用 <b>- </b>，<b>`反引号`</b> 存成行内代码）</label>'+
      '<textarea id="clg-text" class="input" spellcheck="false" style="height:280px;font-family:ui-monospace,monospace;font-size:13px;line-height:1.75;resize:vertical">'+clgTpl()+'</textarea></div>'+
    '<div class="flex items-center gap-3 flex-wrap">'+
      '<button class="btn btn-primary" id="clg-btn" onclick="clgRun()">一键更新</button>'+
      '<button class="btn btn-ghost" onclick="changelogView()">重置</button>'+
      '<a class="btn btn-ghost" href="/changelog.html" target="_blank" rel="noopener">查看页面 ↗</a>'+
      '<span id="clg-msg" class="text-sm" style="color:var(--dim)"></span>'+
    '</div>');
  clgLoad();
}
async function clgLoad(){
  const box=document.getElementById('clg-now'); if(!box) return;
  try{
    const r=await fetch(API+'?action=changelog',{headers:{'Authorization':'Bearer '+token}});
    const d=await r.json();
    if(!d.ok){ box.innerHTML='<div class="text-sm text-red-400">'+esc(d.error||'读取失败')+'</div>'; return; }
    const ds=d.dates||[];
    box.innerHTML='<div class="flex items-center justify-between gap-3 flex-wrap">'+
        '<span class="text-sm">'+esc(d.version||'（页面里没找到「最新版本」行）')+'</span>'+
        '<span class="tag">最新 '+esc(ds[0]||'—')+'</span></div>'+
      '<div class="text-[11px] font-mono mt-1" style="color:var(--dim)">已有 '+ds.length+' 个日期段：'+esc(ds.slice(0,4).join(' / ')||'—')+'</div>';
  }catch(e){ box.innerHTML='<div class="text-sm text-red-400">读取失败</div>'; }
}
async function clgRun(){
  const btn=document.getElementById('clg-btn'), msg=document.getElementById('clg-msg');
  const g=function(id){ const el=document.getElementById(id); return el?el.value:''; };
  const forceEl=document.getElementById('clg-force');
  const text=g('clg-text');
  if(!text.trim()){ msg.style.color='#f87171'; msg.textContent='日志内容不能为空'; return; }
  btn.disabled=true; btn.style.opacity='.6'; msg.style.color='var(--dim)'; msg.textContent='写入中…';
  try{
    const r=await fetch(API+'?action=changelog',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({text:text,version:g('clg-ver'),date:g('clg-date'),force:forceEl?forceEl.checked:false})});
    const d=await r.json();
    if(d.ok){
      msg.style.color='#10b981';
      msg.textContent='已写入 '+d.inserted+' 块'+(d.versionLine?(' · '+d.versionLine):'')+(d.anchored?'':'（未找到「最新版本」行，已追加到页面末尾）');
      clgLoad();
    }else{
      msg.style.color='#f87171';
      msg.textContent=d.error||'写入失败';
    }
  }catch(e){ msg.style.color='#f87171'; msg.textContent='请求失败'; }
  btn.disabled=false; btn.style.opacity='1';
}

/* 文章 */
async function articleView(){
  panel('<h3 class="text-lg font-semibold mb-4">文章管理</h3>'+
    '<div id="art-arch"></div>'+
    '<div class="list-tools"><input id="art-search" class="input" placeholder="搜索文章标题…" oninput="artSearch(this.value)">'+
    '<button class="btn btn-primary" onclick="newArticle()">＋ 新建</button></div>'+
    '<div id="art-list"><div class="text-sm" style="color:var(--dim)">加载中…</div></div>');
  const r=await fetch(API+'?action=list',{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  window._articles=d.list||[]; window._artPage=1; buildArchive(); renderArticles('');
}
function buildArchive(){
  const el=document.getElementById('art-arch'); if(!el) return;
  const months=[];
  (window._articles||[]).forEach(a=>{ const m=(a.date||'').slice(0,7); if(m&&months.indexOf(m)<0) months.push(m); });
  months.sort().reverse();
  let h='<div class="flex gap-1.5 flex-wrap mb-3">';
  h+='<button class="btn btn-ghost" style="padding:5px 10px;font-size:12px" onclick="setMonth(\'\')">全部</button>';
  months.forEach(m=>h+='<button class="btn '+(window._month===m?'btn-primary':'btn-ghost')+'" style="padding:5px 10px;font-size:12px" onclick="setMonth(\''+m+'\')">'+m+'</button>');
  h+='</div>';
  el.innerHTML=h;
}
function setMonth(m){ window._month=m; window._artPage=1; buildArchive(); const q=document.getElementById('art-search'); renderArticles(q?q.value:''); }
function renderArticles(q){
  const el=document.getElementById('art-list'); if(!el) return;
  const qq=(q||'').toString().trim().toLowerCase();
  const mm=window._month||'';
  const list=(window._articles||[]).filter(a=>{
    if(qq && a.title.toLowerCase().indexOf(qq)<0 && String(a.no).indexOf(qq)<0) return false;
    if(mm && (a.date||'').slice(0,7)!==mm) return false;
    return true;
  });
  /* ★ 列表分页：以前一次性 innerHTML 渲染全部文章，几百篇时后台会明显卡顿。
     现在每页 50 篇；「搜索 / 切月份」都会回到第 1 页。 */
  const PS=50;
  const pages=Math.max(1,Math.ceil(list.length/PS));
  if(!window._artPage || window._artPage>pages) window._artPage=1;
  const page=window._artPage;
  const show=list.slice((page-1)*PS,page*PS);
  let h='<div class="mb-3 text-[11px] font-mono" style="color:var(--dim)">共 '+list.length+' 篇 · 第 '+page+'/'+pages+' 页</div>';
  h+=show.map(a=>'<div class="list-item col"><div class="min-w-0"><div class="text-sm font-medium truncate">'+(a.top?'<span class="tag" style="color:#f59e0b">置顶</span> ':'')+(a.starred?'<span class="tag" style="color:#eab308">精</span> ':'')+(a.pub?'':'<span class="tag" style="color:#ef4444">下架</span> ')+esc(a.title)+'</div><div class="text-[11px] font-mono mt-1" style="color:var(--dim)">#'+a.no+' · '+a.date+' · 浏览 '+a.views+'</div></div><div class="row-actions"><button class="btn btn-ghost" style="color:#f59e0b" onclick="toggleTop(\''+jq(a.slug)+'\','+a.top+',\''+jq(a.id)+'\')">'+(a.top?'取消置顶':'置顶')+'</button><button class="btn btn-ghost" style="color:#eab308" onclick="toggleFeature(\''+a.id+'\','+a.starred+')">'+(a.starred?'取消加精':'加精')+'</button><button class="btn btn-ghost" onclick="togglePub(\''+a.slug+'\','+a.pub+')">'+(a.pub?'下架':'上架')+'</button><button class="btn btn-ghost" onclick="openEditor(\''+jq(a.slug)+'\')">编辑</button><button class="btn btn-danger" onclick="delArticle(\''+jq(a.slug)+'\',\''+jq(a.id)+'\')">删除</button></div></div>').join('');
  if(pages>1){
    const bs='padding:6px 12px;font-size:12px';
    h+='<div class="flex items-center justify-center gap-2 mt-4">'+
      (page>1? '<button class="btn btn-ghost" style="'+bs+'" onclick="artGo(1)">« 首页</button><button class="btn btn-ghost" style="'+bs+'" onclick="artGo('+(page-1)+')">‹ 上一页</button>' : '')+
      '<span class="text-[12px] font-mono px-1" style="color:var(--dim)">'+page+' / '+pages+'</span>'+
      (page<pages? '<button class="btn btn-ghost" style="'+bs+'" onclick="artGo('+(page+1)+')">下一页 ›</button><button class="btn btn-ghost" style="'+bs+'" onclick="artGo('+pages+')">末页 »</button>' : '')+
    '</div>';
  }
  el.innerHTML=h;
}
function artGo(p){ window._artPage=p; const q=document.getElementById('art-search'); renderArticles(q?q.value:''); }
function artSearch(v){ window._artPage=1; renderArticles(v); }
async function toggleTop(slug,top,id){
  /* ★ 置顶现在写的是 Notion 的 Pin（前台列表按它排序），失败必须报出来，
     否则又变成「点了没反应」。id = Notion page id，省掉后端一次查询。 */
  const r=await fetch(API+'?action=top',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug,id,top:!top})});
  const d=await r.json();
  if(!d.ok){ alert(d.error||'置顶失败'); return; }
  const q=document.getElementById('art-search'); renderArticles(q?q.value:'');
}
async function toggleFeature(id,starred){
  const r=await fetch(API+'?action=feature',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({id,star:!starred})});
  if((await r.json()).ok){ const q=document.getElementById('art-search'); renderArticles(q?q.value:''); }
}
async function togglePub(slug,pub){
  const r=await fetch(API+'?action=pub',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug,pub:!pub})});
  const d=await r.json();
  if(!d.ok){ alert(d.error||'操作失败'); return; }
  const q=document.getElementById('art-search'); renderArticles(q?q.value:'');
}
/* ★ 删除文章：输入 slug 二次确认（防手抖）。Notion 页面进回收站可恢复，
   D1 正文 / 历史 / 翻译缓存清掉，该文评论保留。 */
async function delArticle(slug,id){
  const tip=prompt('即将删除「'+slug+'」\n· Notion 页面会归档（可在 Notion 回收站恢复）\n· D1 正文与全部历史版本会被清除\n· 该文评论会保留\n\n请输入该 slug 确认：');
  if(tip===null) return;
  if(tip.trim()!==slug){ alert('确认串不一致，已取消'); return; }
  const r=await fetch(API+'?action=del',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug,id,confirm:tip.trim()})});
  const d=await r.json();
  if(!d.ok){ alert(d.error||'删除失败'); return; }
  let msg='已删除';
  if(d.d1 && d.d1!=='ok') msg+='（D1 清理异常：'+d.d1+'）';
  if(d.kvWarn) msg+='（KV 清理异常：'+d.kvWarn+'）';
  if(d.commentCount) msg+='\n该文还有 '+d.commentCount+' 条评论，已在评论管理里保留。';
  alert(msg);
  articleView();
}
function newArticle(){
  panel('<h3 class="text-lg font-semibold mb-4">新建文章</h3>'+
    '<div class="field mb-3"><label>标题</label><input id="n-title" class="input" placeholder="文章标题"></div>'+
    '<div class="field mb-3"><label>Slug（留空自动 p+编号）</label><input id="n-slug" class="input" placeholder="my-post"></div>'+
    '<div class="field mb-3"><label>日期</label><input id="n-date" type="date" class="input"></div>'+
    '<div class="field mb-3"><label>作者</label><input id="n-author" class="input" value="zhaosotsu"></div>'+
    '<div class="field mb-3"><label>简介（卡片 / 分享用，可留空）</label><textarea id="n-desc" class="input" rows="2" placeholder="一句话简介"></textarea></div>'+
    '<div class="grid gap-3 mb-3" style="grid-template-columns:1fr 1fr">'+
      '<div class="field"><label>封面图 URL</label><input id="n-cover" class="input" placeholder="https://..."></div>'+
      '<div class="field"><label>标签（逗号分隔）</label><input id="n-tags" class="input" placeholder="日记, 生活"></div>'+
    '</div>'+
    '<label class="flex items-center gap-2 mb-3 text-sm"><input id="n-star" type="checkbox"> 加精</label>'+
    '<label class="flex items-center gap-2 mb-4 text-sm"><input id="n-comments" type="checkbox" checked> 开放评论区</label>'+
    '<div class="field mb-4"><label>文章内容（可填 HTML）</label><textarea id="n-content" class="input" style="min-height:200px" placeholder="正文…"></textarea></div>'+
    '<div class="flex gap-2"><button class="btn btn-primary" onclick="doNew()">创建</button><button class="btn btn-ghost" onclick="articleView()">取消</button></div>');
}
async function doNew(){
  const title=document.getElementById('n-title').value.trim(); if(!title){ alert('请输入标题'); return; }
  const body={title,slug:document.getElementById('n-slug').value.trim(),date:document.getElementById('n-date').value,author:document.getElementById('n-author').value.trim(),star:document.getElementById('n-star').checked,content:document.getElementById('n-content').value,
    /* ★ 简介 / 封面 / 标签 / 开放评论区：后端会写进 Notion 属性（前台读的就是它） */
    meta:{desc:document.getElementById('n-desc').value,cover:document.getElementById('n-cover').value,tags:document.getElementById('n-tags').value,comments:document.getElementById('n-comments').checked}};
  const r=await fetch(API+'?action=new',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(body)});
  const d=await r.json();
  if(d.ok){ openEditor(d.slug); } else alert(d.error||'新建失败');
}
async function openEditor(slug,restore){
  const r=await fetch(API+'?action=get&slug='+encodeURIComponent(slug),{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  if(d.error){ panel('<div class="text-sm text-red-400">'+esc(d.error)+'</div>'); return; }
  panel('<div class="flex items-center justify-between mb-4"><h3 class="text-lg font-semibold">编辑 · '+esc(d.title)+'</h3><div class="flex gap-2"><button class="btn btn-ghost" onclick="loadHistory(\''+d.slug+'\')">历史</button><button class="btn btn-ghost" onclick="openPreview(\''+d.slug+'\')">预览</button><button class="btn btn-ghost" onclick="articleView()">返回</button></div></div>'+
    '<div class="field mb-4"><label class="block text-xs mb-1" style="color:var(--dim)">标题</label><input id="ed-title" class="input" value="'+esc(d.title)+'"></div>'+
    '<div class="field mb-4"><label class="block text-xs mb-1" style="color:var(--dim)">简介（卡片/分享用）</label><textarea id="ed-desc" class="input" rows="2" placeholder="一句话简介">'+esc((d.meta&&d.meta.desc)||'')+'</textarea></div>'+
    '<div class="grid gap-3 mb-4" style="grid-template-columns:1fr 1fr"><div class="field"><label class="block text-xs mb-1" style="color:var(--dim)">封面图 URL</label><input id="ed-cover" class="input" value="'+esc((d.meta&&d.meta.cover)||'')+'" placeholder="https://..."></div>'+
    '<div class="field"><label class="block text-xs mb-1" style="color:var(--dim)">标签（逗号分隔）</label><input id="ed-tags" class="input" value="'+esc((d.meta&&d.meta.tags)||'')+'" placeholder="日记, 生活"></div></div>'+
    '<label class="flex items-center gap-2 text-sm mb-4"><input id="ed-comments" type="checkbox"'+(d.meta&&d.meta.comments===false?'':' checked')+'> 开放评论区</label>'+
    '<div class="flex items-center gap-2 mb-2 flex-wrap">'+
      '<span class="text-xs" style="color:var(--dim)">正文</span>'+
      '<button type="button" id="ed-mode-text" class="btn btn-primary" onclick="edSwitchMode(\'text\')" style="padding:4px 12px;font-size:12px">文本</button>'+
      '<button type="button" id="ed-mode-rich" class="btn btn-ghost" onclick="edSwitchMode(\'rich\')" style="padding:4px 12px;font-size:12px">富文本</button>'+
      '<span class="text-[11px] font-mono" style="color:var(--dim)">「i:URL」「a:URL」「v:URL」「l:图 | 视频」「bili:BV号」「网易云:ID」各占一行（旧的「图: / 视频: / 音乐: / live:」也照旧认）</span>'+
    '</div>'+
    '<textarea id="ed-md" class="input" style="min-height:360px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;line-height:1.8" placeholder="在这里写 Markdown，媒体用「i:URL」/「v:URL」标记"></textarea>'+
    '<div id="ed-content" class="hidden"></div>'+
    '<p class="text-[11px] font-mono mb-3" style="color:var(--dim)">保存会生成新版本并清除旧翻译缓存</p>'+
    '<div class="flex gap-2"><button class="btn btn-primary" onclick="saveArticle(\''+d.slug+'\',\''+d.id+'\')">保存</button><button class="btn btn-ghost" onclick="articleView()">取消</button></div>');
  edLoad((restore && restore.content) || d.content || '');
  /* ★ 从历史「放回编辑器」时标题也一起带过来（正文已由 edLoad 转成状态） */
  if(restore && restore.title){ const te=document.getElementById('ed-title'); if(te) te.value=restore.title; }
}
async function loadHistory(slug){
  const r=await fetch(API+'?action=hist&slug='+encodeURIComponent(slug),{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  const list=d.list||[];
  const js=jq(slug);
  let h='<h3 class="text-lg font-semibold mb-1">编辑历史 · '+esc(slug)+'</h3>'+
    '<div class="text-xs mb-4" style="color:var(--dim)">后台保存与前台发帖的版本都在这里 · 「放回编辑器」只把内容填回去，确认后再点「保存」</div>';
  h+=(list.length? list.map(function(x,i){
      const kb=Math.max(1,Math.round((Number(x.size)||0)/1024));
      return '<div class="list-item col">'+
        '<div class="flex justify-between items-center gap-3 flex-wrap">'+
          '<div class="text-sm">'+esc(x.title||'(无标题)')+' <span class="tag">'+(x.from==='front'?'前台':'后台')+'</span></div>'+
          '<div class="text-[11px] font-mono" style="color:var(--dim)">rev '+esc(String(x.rev))+' · '+new Date(x.t||0).toLocaleString()+' · '+kb+'KB</div>'+
        '</div>'+
        '<textarea id="hv-'+i+'" class="input hidden mt-2" rows="6" readonly style="font-family:ui-monospace,monospace;font-size:12px"></textarea>'+
        '<div class="row-actions">'+
          '<button class="btn btn-ghost" onclick="histView(\''+js+'\',\''+jq(x.rev)+'\','+i+')">查看</button>'+
          '<button class="btn btn-primary" onclick="histRestore(\''+js+'\',\''+jq(x.rev)+'\')">放回编辑器</button>'+
        '</div>'+
      '</div>';
    }).join('') : '<div class="text-sm" style="color:var(--dim)">暂无历史</div>');
  h+='<div class="mt-4"><button class="btn btn-ghost" onclick="openEditor(\''+js+'\')">返回编辑器</button></div>';
  panel(h);
}
/* 查看某一版正文（点第二下收起）；内容按需拉取，不在列表里一次带回来 */
async function histView(slug,rev,i){
  const box=document.getElementById('hv-'+i); if(!box) return;
  if(!box.classList.contains('hidden')){ box.classList.add('hidden'); return; }
  if(!box.value){
    const r=await fetch(API+'?action=hist&slug='+encodeURIComponent(slug)+'&rev='+encodeURIComponent(rev),{headers:{'Authorization':'Bearer '+token}});
    const d=await r.json();
    if(!d.ok){ alert(d.error||'读取失败'); return; }
    box.value=d.content||'(这一版没有正文)';
  }
  box.classList.remove('hidden');
}
/* 把某一版放回编辑器（不落库，保存与否由用户决定） */
async function histRestore(slug,rev){
  if(!confirm('把这一版放回编辑器？（不会自动保存，确认内容后再点「保存」）')) return;
  const r=await fetch(API+'?action=hist&slug='+encodeURIComponent(slug)+'&rev='+encodeURIComponent(rev),{headers:{'Authorization':'Bearer '+token}});
  const d=await r.json();
  if(!d.ok){ alert(d.error||'读取失败'); return; }
  openEditor(slug,{title:d.title,content:d.content});
}
function openPreview(slug){ window.open('/blog/'+encodeURIComponent(slug),'_blank'); }
async function saveArticle(slug,id){
  const title=document.getElementById('ed-title').value;
  const content=edGetHtml();
  const meta={
    desc:document.getElementById('ed-desc').value,
    cover:document.getElementById('ed-cover').value,
    tags:document.getElementById('ed-tags').value,
    comments:document.getElementById('ed-comments').checked
  };
  const r=await fetch(API+'?action=save',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug,id,title,content,meta})});
  const d=await r.json();
  if(d.ok){ alert(d.notionWarn?('已保存（Notion 同步失败：'+d.notionWarn+'）'):'已保存'); articleView(); }
  else alert(d.error||'保存失败');
}

/* 评论 */
async function commentView(){
  panel('<h3 class="text-lg font-semibold mb-4">评论管理</h3>'+
    '<div class="flex gap-2 mb-4" id="cm-tabs"><button class="btn '+(window._ctab==='post'?'btn-ghost':'btn-primary')+'" onclick="cmUser()">按用户</button>'+
    '<button class="btn '+(window._ctab==='post'?'btn-primary':'btn-ghost')+'" onclick="cmPost()">按文章</button></div>'+
    '<div id="cm-body"><div class="text-sm" style="color:var(--dim)">加载中…</div></div>');
  cmUser();
}
async function cmUser(){
  window._ctab='user'; cmTabs('user');
  const el=document.getElementById('cm-body'); if(!el) return;
  el.innerHTML='<div class="text-sm" style="color:var(--dim)">加载中…</div>';
  const r=await fetch(API+'?action=cusers',{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  const list=d.list||[];
  el.innerHTML='<div class="mb-2 text-[11px] font-mono" style="color:var(--dim)">'+list.length+' 位用户 · 点用户查看其评论</div>'+list.map(u=>'<div class="list-item"><div class="min-w-0"><div class="text-sm">'+esc(u.nick)+'</div><div class="text-[11px] font-mono mt-1" style="color:var(--dim)">'+u.count+' 条评论</div></div><button class="btn btn-ghost" onclick="userDetail(\'n:'+jq(u.nick)+'\',\''+jq(u.nick)+'\')">查看</button></div>').join('');
}
async function cmPost(){
  window._ctab='post'; cmTabs('post');
  const el=document.getElementById('cm-body'); if(!el) return;
  el.innerHTML='<div class="text-sm" style="color:var(--dim)">加载中…</div>';
  const r=await fetch(API+'?action=cposts',{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  const list=d.list||[];
  el.innerHTML='<div class="mb-2 text-[11px] font-mono" style="color:var(--dim)">'+list.length+' 篇文章有评论 · 点文章管理其评论</div>'+list.map(p=>'<div class="list-item"><div class="min-w-0"><div class="text-sm">'+esc(p.slug)+'</div><div class="text-[11px] font-mono mt-1" style="color:var(--dim)">'+p.count+' 条 · 最近 '+esc(p.last||'')+'</div></div><button class="btn btn-ghost" onclick="cmSlug(\''+jq(p.slug)+'\')">管理</button></div>').join('');
}
async function cmSlug(slug){
  const el=document.getElementById('cm-body'); if(!el) return;
  el.innerHTML='<div class="mb-3"><button class="btn btn-ghost" onclick="cmPost()">← 返回文章</button></div><div class="text-sm" style="color:var(--dim)">加载中…</div>';
  const r=await fetch(API+'?action=clist&slug='+encodeURIComponent(slug),{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  const list=d.list||[];
  el.innerHTML='<div class="mb-3"><button class="btn btn-ghost" onclick="cmPost()">← 返回文章</button></div>'+
    '<div class="mb-2 text-[11px] font-mono" style="color:var(--dim)">'+esc(slug)+' · '+list.length+' 条</div>'+
    list.map((c,i)=>'<div class="list-item col">'+
      '<div class="flex justify-between text-[11px] font-mono" style="color:var(--dim)"><span>'+esc(c.nickname)+' · 楼 '+esc(c.floor)+' · '+esc(c.date||'')+'</span><span>赞 '+c.likes+' / 踩 '+c.dislikes+'</span></div>'+
      '<textarea class="input mt-2" id="cmc-'+i+'" rows="2">'+esc(c.content)+'</textarea>'+
      '<div class="field mt-2"><label>站长回复</label><textarea class="input" id="cmr-'+i+'" rows="2" placeholder="以站长身份回复（留空 = 删除回复）">'+esc(c.reply||'')+'</textarea></div>'+
      '<div class="row-actions">'+
        '<button class="btn btn-ghost" onclick="cmSave(\''+jq(c.slug)+'\',\''+jq(c.floor)+'\','+i+')">保存修改</button>'+
        '<button class="btn btn-primary" onclick="cmReply(\''+jq(c.slug)+'\',\''+jq(c.floor)+'\','+i+')">回复</button>'+
        '<button class="btn btn-ghost" style="color:#f59e0b" onclick="cmPin(\''+jq(c.slug)+'\',\''+jq(c.floor)+'\','+(c.pinned?'false':'true')+')">'+(c.pinned?'取消置顶':'置顶')+'</button>'+
        '<button class="btn btn-danger" onclick="cmDel(\''+jq(c.slug)+'\',\''+jq(c.floor)+'\')">删除</button>'+
      '</div>'+
    '</div>').join('');
}

function cmTabs(active){
  var el=document.getElementById('cm-tabs'); if(!el) return;
  el.innerHTML='<button class="btn '+(active==='post'?'btn-ghost':'btn-primary')+'" onclick="cmUser()">按用户</button>'+
               '<button class="btn '+(active==='post'?'btn-primary':'btn-ghost')+'" onclick="cmPost()">按文章</button>';
}
async function cmReply(slug,floor,i){
  const el=document.getElementById('cmr-'+i); if(!el) return;
  const text=el.value.trim();
  const r=await fetch(API+'?action=reply',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug:slug,floor:floor,text:text})});
  const d=await r.json();
  if(d.ok){ alert(text?'回复已保存':'回复已清空'); cmSlug(slug); } else alert(d.error||'失败');
}

async function cmSave(slug,floor,i){
  const content=document.getElementById('cmc-'+i).value;
  const r=await fetch(API+'?action=cedit',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug,floor,content})});
  const d=await r.json(); if(d.ok){ alert('已保存'); cmSlug(slug); } else alert(d.error||'失败');
}
async function cmPin(slug,floor,pin){
  const r=await fetch(API+'?action=cpin2',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug,floor,pin})});
  const d=await r.json(); if(d.ok){ cmSlug(slug); } else alert(d.error||'失败');
}
async function cmDel(slug,floor){
  if(!confirm('确认删除该评论？')) return;
  const r=await fetch(API+'?action=cdel',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({slug,floor})});
  const d=await r.json(); if(d.ok){ cmSlug(slug); } else alert(d.error||'失败');
}

/* 设置 */
async function settingView(){
  const r=await fetch(API+'?action=settings',{headers:{'Authorization':'Bearer '+token}}); const d=await r.json(); const s=d.settings||{};
  panel('<h3 class="text-lg font-semibold mb-4">站点设置</h3>'+
    '<div class="field mb-4"><label>站点名称</label><input id="s-name" class="input" value="'+esc(s.name||'zhaosotsu')+'"></div>'+
    '<div class="field mb-4"><label>站点描述</label><textarea id="s-desc" class="input" style="min-height:70px">'+esc(s.desc||'')+'</textarea></div>'+
    '<div class="field mb-4"><label>SEO 关键词</label><input id="s-kw" class="input" value="'+esc(s.keywords||'')+'"></div>'+
    '<h4 class="text-sm font-semibold mb-3 mt-2">SEO 进阶</h4>'+
    '<div class="field mb-4"><label>OG 标题（分享卡片）</label><input id="s-ogtitle" class="input" value="'+esc(s.ogtitle||'')+'"></div>'+
    '<div class="field mb-4"><label>OG 描述</label><textarea id="s-ogdesc" class="input" style="min-height:60px">'+esc(s.ogdesc||'')+'</textarea></div>'+
    '<div class="field mb-4"><label>robots meta</label><input id="s-robots" class="input" value="'+esc(s.robots||'index,follow')+'"></div>'+
    '<div class="field mb-4"><label>统计代码（GA/Umami，可放 script）</label><textarea id="s-analytics" class="input" style="min-height:80px">'+esc(s.analytics||'')+'</textarea></div>'+
    '<div class="flex gap-2"><button class="btn btn-primary" onclick="saveSettings()">保存</button><button class="btn btn-ghost" onclick="backup()">备份导出</button></div>');
}
async function saveSettings(){
  const settings={name:document.getElementById('s-name').value,desc:document.getElementById('s-desc').value,keywords:document.getElementById('s-kw').value,ogtitle:document.getElementById('s-ogtitle').value,ogdesc:document.getElementById('s-ogdesc').value,robots:document.getElementById('s-robots').value,analytics:document.getElementById('s-analytics').value};
  const r=await fetch(API+'?action=settings',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({settings})});
  const d=await r.json(); alert(d.ok?'已保存':(d.error||'失败'));
}
async function backup(){
  const r=await fetch(API+'?action=backup',{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  if(d.dbWarn) alert('部分 D1 数据导出失败：'+d.dbWarn);
  const blob=new Blob([JSON.stringify(d,null,2)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='zhaosotsu-backup-'+new Date().toISOString().slice(0,10)+'.json'; a.click();
}

/* ================= 敏感词通报 ================= */
/* ★ 2026-11-07 样式升级：通道状态卡网格 + 分区卡片 + 通报记录时间线。
   数据字段 / 接口 / 按钮的 onclick / 元素 id 全部保持原样 ——
   modTest 读 mod-test-out，modSaveWords 读 mod-words / mod-allow / mod-words-out / mod-count。 */
const MOD_KIND={post:'文章',comment:'评论',message:'私信',test:'测试',other:'其它'};
const MOD_ICON={
  mail:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>',
  hook:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5Z"/></svg>',
  db:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/></svg>',
  clock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.4V12l3 2"/></svg>',
  warn:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2 2.9 20h18.2L12 3.2Z"/><path d="M12 9.5v4.2"/><circle cx="12" cy="17.2" r=".9" fill="currentColor" stroke="none"/></svg>',
  empty:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H10l2 2h5.5A2.5 2.5 0 0 1 20 9.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7.5Z"/><path d="M4 11h16"/></svg>'
};
/* 库里存的是 UTC ISO，直接铺原文会带 T / Z —— 转成本地「YYYY-MM-DD HH:mm」 */
function modWhen(s){
  if(!s) return '';
  const d=new Date(s);
  if(isNaN(d.getTime())) return String(s);
  const p=function(n){ return ('0'+n).slice(-2); };
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
}
/* 词库编辑区右上角的实时条数：只数非空行，跟 modSaveWords 的拆分口径一致 */
function modCounts(){
  const pick=function(id){
    const el=document.getElementById(id);
    if(!el) return 0;
    return String(el.value||'').split(/\r?\n/).filter(function(x){ return x.trim(); }).length;
  };
  const w=document.getElementById('mod-wc'), a=document.getElementById('mod-ac');
  if(w) w.textContent='已填 '+pick('mod-words')+' 条';
  if(a) a.textContent='已填 '+pick('mod-allow')+' 条';
}
/* 通道小卡：state = ok / warn / off（左侧竖条与图标颜色都由 --st 决定） */
function modCard(o){
  return '<div class="modp-card '+o.state+'">'+
    '<div class="modp-k"><span class="modp-ico">'+o.icon+'</span>'+esc(o.title)+
      '<span class="modp-badge '+o.state+'">'+esc(o.badge)+'</span></div>'+
    (o.lines||[]).map(function(l){ return '<div class="modp-kv">'+l+'</div>'; }).join('')+
    '</div>';
}
async function moderationView(){
  /* 骨架：三张通道卡 + 词库块的位置，避免只显示一行「加载中…」再整页跳变 */
  panel('<div class="modp-head"><div><div class="modp-title"><span class="modp-dot"></span>敏感词通报</div>'+
      '<div class="modp-sub">正在读取通报通道 / 词库 / 记录…</div></div></div>'+
    '<div class="modp-grid"><div class="modp-skel" style="height:88px"></div>'+
      '<div class="modp-skel" style="height:88px"></div><div class="modp-skel" style="height:88px"></div></div>'+
    '<div class="modp-skel" style="height:190px"></div>');
  const h={'Authorization':'Bearer '+token};
  let st=null, log=null, wd=null;
  try{
    st=await (await fetch('/api/moderation?action=status',{headers:h})).json();
    log=await (await fetch('/api/moderation?action=log&limit=50',{headers:h})).json();
  }catch(e){
    panel('<div class="modp-head"><div><div class="modp-title"><span class="modp-dot"></span>敏感词通报</div></div>'+
      '<div class="modp-acts"><button class="btn btn-ghost" onclick="moderationView()">重试</button></div></div>'+
      '<div class="modp-tip bad">'+MOD_ICON.warn+'<div><b>读取失败</b><div>'+esc(e.message||e)+'</div></div></div>');
    return;
  }
  /* 词库单独取：它挂了不该把整个面板带崩（通报记录仍然要看得到） */
  try{ wd=await (await fetch('/api/moderation?action=words',{headers:h})).json(); }
  catch(e){ wd={ok:false,custom:{words:[],allow:[],error:'词库加载失败：'+(e.message||e)}}; }
  if(st && st.error && !st.ok){
    panel('<div class="modp-head"><div><div class="modp-title"><span class="modp-dot"></span>敏感词通报</div></div>'+
      '<div class="modp-acts"><button class="btn btn-ghost" onclick="moderationView()">重试</button></div></div>'+
      '<div class="modp-tip bad">'+MOD_ICON.warn+'<div>'+esc(st.error)+'</div></div>');
    return;
  }

  const rs=(st&&st.resend)||{}, wh=(st&&st.webhook)||{};
  const to=(rs.to&&rs.to.length)?rs.to.join('、'):'';
  /* 邮件通道三种状态：都配齐 / 只配了一半（最常见） / 都没配 */
  const mailState=(rs.key&&to)?'ok':((rs.key||to)?'warn':'off');
  const mailBadge=(rs.key&&to)?'已配置':((rs.key||to)?'配置不全':'未配置');
  let h2='<div class="modp-head"><div>'+
      '<div class="modp-title"><span class="modp-dot"></span>敏感词通报</div>'+
      '<div class="modp-sub">命中敏感词、且用户在「三思而行」浮层点了「仍要发布」，才会记一条并通报；点「返回修改」不通报。</div>'+
    '</div><div class="modp-acts">'+
      '<button class="btn btn-ghost" onclick="moderationView()">刷新</button>'+
      '<button class="btn btn-primary" onclick="modTest(this)">发送测试通报</button>'+
    '</div></div>';

  h2+='<div class="modp-grid">'+
    modCard({state:mailState,icon:MOD_ICON.mail,title:'Resend 邮件',badge:mailBadge,lines:[
      '收件人：<b>'+esc(to||'缺 ADMIN_EMAIL / MAIL_TO')+'</b>',
      '发件人：'+esc(rs.from||'—')
    ]})+
    modCard({state:wh.url?'ok':'off',icon:MOD_ICON.hook,title:'Webhook',badge:wh.url?'已配置':'未配置',lines:[
      wh.url?('地址：<b>'+esc(wh.url)+'</b>'):'缺 MOD_WEBHOOK_URL',
      '企微 / 飞书 / Slack / 钉钉 按域名自动适配'
    ]})+
    modCard({state:(st&&st.d1)?'ok':'warn',icon:MOD_ICON.db,title:'D1 记录',badge:(st&&st.d1)?'已绑定':'未绑定',lines:[
      (st&&st.d1)?'命中内容会落库，可在这里回看':'没绑定数据库，只能发通报',
      '记录含命中词 / 节选 / IP'
    ]})+
  '</div>';

  const tips=(st&&st.tips)||[];
  if(tips.length) h2+='<div class="modp-tip">'+MOD_ICON.warn+'<div>'+
    tips.map(function(t){ return '<div>'+esc(t)+'</div>'; }).join('')+'</div></div>';

  /* ---- 自定义词库编辑区（★ 2026-11-09 起存 D1 表 modwords，不占 KV 额度）：形状校验由后端做，这里只管录入 ---- */
  const cw=(wd&&wd.custom&&wd.custom.words)||[];
  const ca=(wd&&wd.custom&&wd.custom.allow)||[];
  const cwText=cw.map(function(x){
    if(x&&typeof x==='object') return String(x.word||x.w||'')+(x.cat?('|'+x.cat):'');
    return String(x==null?'':x);
  }).join('\n');
  const caText=ca.map(function(x){ return String(x==null?'':x); }).join('\n');
  const builtinN=(wd&&wd.builtin)||0;
  const totalN=(wd&&wd.count)||0;
  const wErr=(wd&&wd.custom&&wd.custom.error)
    ? '<div class="modp-tip bad" style="margin:0 0 12px">'+MOD_ICON.warn+'<div>'+esc(wd.custom.error)+'</div></div>' : '';
  const filled=function(t){ return String(t||'').split(/\r?\n/).filter(function(x){ return x.trim(); }).length; };

  h2+='<div id="mod-test-out" class="modp-out" style="margin:-2px 0 12px"></div>';

  h2+='<div class="modp-sec">'+
    '<div class="modp-sec-h"><span class="modp-sec-t">自定义词库</span>'+
      '<span id="mod-count" class="modp-pill">内置 '+builtinN+' 条 · 生效共 '+totalN+' 条</span></div>'+
    '<div class="modp-sec-b">'+
      '<div class="modp-sub" style="margin:0 0 14px;max-width:none">每行一个词；要归到某个类别就写「词|类别」，不写类别归到「自定义」。'+
        '空着保存 = 只用内置词库。保存后当前实例立即生效，其它实例最多 60 秒。</div>'+
      wErr+
      '<div class="modp-label"><span>敏感词</span><span id="mod-wc">已填 '+filled(cwText)+' 条</span></div>'+
      '<textarea id="mod-words" class="modp-ta" rows="10" spellcheck="false" oninput="modCounts()" placeholder="每行一个词">'+esc(cwText)+'</textarea>'+
      '<div class="modp-label" style="margin-top:14px"><span>白名单 · 命中这些词不再提醒，用来治误伤</span><span id="mod-ac">已填 '+filled(caText)+' 条</span></div>'+
      '<textarea id="mod-allow" class="modp-ta" rows="4" spellcheck="false" oninput="modCounts()" placeholder="每行一个词">'+esc(caText)+'</textarea>'+
      '<div class="modp-rows">'+
        '<button class="btn btn-primary" onclick="modSaveWords(this)">保存词库</button>'+
        '<button class="btn btn-ghost" onclick="moderationView()">放弃修改</button>'+
        '<span id="mod-words-out" class="modp-out"></span>'+
      '</div>'+
    '</div>'+
  '</div>';

  const list=(log&&log.list)||[];
  h2+='<div class="modp-sec">'+
    '<div class="modp-sec-h"><span class="modp-sec-t">最近通报</span>'+
      '<span class="modp-pill">'+list.length+' 条</span>'+
      ((log&&!log.ready)?'<span class="modp-pill warn">modlog 表还没建</span>':'')+'</div>'+
    '<div class="modp-sec-b">'+
      (list.length?'<div class="modp-log">'+list.map(function(v){
        const mailed=Number(v.mailed)===1;
        const meta=[];
        if(v.nick) meta.push(esc(v.nick));
        if(v.uid) meta.push(esc(v.uid));
        if(v.slug) meta.push(esc(v.slug));
        if(v.ip) meta.push('IP '+esc(v.ip));
        const err=v.notify_err?('<div class="modp-err">通报失败：'+esc(v.notify_err)+'</div>'):'';
        return '<div class="modp-item '+(mailed?'ok':'bad')+'">'+
          '<div class="modp-item-h">'+
            '<span class="modp-kind">'+esc(MOD_KIND[v.kind]||v.kind||'其它')+'</span>'+
            '<span class="modp-words">'+esc(v.words||'（未记录命中词）')+'</span>'+
            '<span class="modp-item-end">'+
              '<span class="modp-badge '+(mailed?'ok':'bad')+'">'+(mailed?'已通报':'未发出')+'</span>'+
              '<span class="modp-when">'+esc(modWhen(v.date))+'</span>'+
            '</span>'+
          '</div>'+
          (meta.length?('<div class="modp-meta">'+meta.map(function(x){ return '<span>'+x+'</span>'; }).join('')+'</div>'):'')+
          (v.excerpt?('<div class="modp-ex">'+esc(v.excerpt)+'</div>'):'')+
          err+
        '</div>';
      }).join('')+'</div>'
      : '<div class="modp-empty">'+MOD_ICON.empty+'<div>还没有通报记录</div><div>命中敏感词并确认发布后会出现在这里</div></div>')+
    '</div>'+
  '</div>';

  panel(h2);
}
async function modTest(btn){
  const out=document.getElementById('mod-test-out');
  if(btn){ btn.disabled=true; btn.textContent='发送中…'; }
  if(out){ out.style.color='var(--dim)'; out.textContent='正在发送测试通报（会真发一封邮件 / 一条 Webhook）…'; }
  try{
    const r=await fetch('/api/moderation?action=test',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:'{}'});
    const d=await r.json();
    const mail=d.mail||{}, errs=mail.errs||[], ch=mail.channels||{};
    const where=[ch.resend?'邮件':'',ch.webhook?'Webhook':''].filter(Boolean).join(' + ');
    if(out){
      out.style.color = d.ok ? '#10b981' : '#ef4444';
      out.textContent = d.ok
        ? ('测试通报已发出（'+where+'）'+(d.saved?'，已记入 modlog':'')+'。没收到就查垃圾箱 / Resend 后台的发信记录。')
        : ('测试通报没发出去：'+(errs.join(' | ')||d.error||'未知原因'));
    }
  }catch(e){
    if(out){ out.style.color='#ef4444'; out.textContent='请求失败：'+(e.message||e); }
  }
  if(btn){ btn.disabled=false; btn.textContent='发送测试通报'; }
}

/* 保存词库：textarea 每行一条，「词|类别」拆成 {word,cat}。
   ★ 前端不做内容判断，只做「形状」拆分；条数 / 长度 / 体积上限都在后端校验。 */
async function modSaveWords(btn){
  const out=document.getElementById('mod-words-out');
  const wEl=document.getElementById('mod-words'), aEl=document.getElementById('mod-allow');
  if(btn){ btn.disabled=true; btn.textContent='保存中…'; }
  if(out){ out.style.color='var(--dim)'; out.textContent='正在保存词库…'; }

  const words=[];
  String(wEl?wEl.value:'').split(/\r?\n/).forEach(function(line){
    const s=line.trim();
    if(!s) return;
    const i=s.indexOf('|');
    if(i>0){
      const w=s.slice(0,i).trim(), c=s.slice(i+1).trim();
      if(w) words.push(c?{word:w,cat:c}:w);
    } else words.push(s);
  });
  const allow=[];
  String(aEl?aEl.value:'').split(/\r?\n/).forEach(function(line){
    const s=line.trim();
    if(s) allow.push(s);
  });

  try{
    const r=await fetch('/api/moderation?action=savewords',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({words:words,allow:allow})});
    const d=await r.json();
    if(d.ok){
      if(out){
        out.style.color='#10b981';
        out.textContent=d.note+'（词 '+d.words+' 条 / 白名单 '+d.allow+' 条'+(d.dropped?('，丢弃 '+d.dropped+' 条超长或超限'):'')+'）';
      }
      const cnt=document.getElementById('mod-count');
      if(cnt && d.builtin!=null && d.count!=null) cnt.textContent='内置 '+d.builtin+' 条 · 生效共 '+d.count+' 条';
      if(btn){ btn.textContent='已保存'; btn.disabled=false; }
      return;
    }
    if(out){ out.style.color='#ef4444'; out.textContent='保存失败：'+(d.error||'未知原因'); }
  }catch(e){
    if(out){ out.style.color='#ef4444'; out.textContent='请求失败：'+(e.message||e); }
  }
  if(btn){ btn.disabled=false; btn.textContent='保存词库'; }
}

/* ================= 站点情报（日报 / 周报 / 下指令） ================= */
/* ★ 2026-11-07 样式升级：与「敏感词通报」共用 .modp-* 视觉语言（骨架 / 状态卡 / 分区卡片 / 时间线）。
   接口、元素 id（dg-daily / dg-weekly / dg-hour / dg-out / dg-preview / dg-custom）与
   digestSend / digestPreview / digestSaveAuto / digestCustom 的取值方式全部保持原样。
   另外顺带解决了旧版区块的圆点：.list-item 与 Tailwind 的 display 工具类撞名（见 admin.html）。 */
async function digestView(){
  panel('<div class="modp-head"><div><div class="modp-title"><span class="modp-dot"></span>站点情报</div>'+
      '<div class="modp-sub">正在读取通报通道 / 自动开关 / 发送记录…</div></div></div>'+
    '<div class="modp-grid"><div class="modp-skel" style="height:88px"></div><div class="modp-skel" style="height:88px"></div></div>'+
    '<div class="modp-skel" style="height:150px"></div>');
  const h={'Authorization':'Bearer '+token};
  let st=null;
  try{ st=await (await fetch('/api/digest?action=status',{headers:h})).json(); }
  catch(e){
    panel('<div class="modp-head"><div><div class="modp-title"><span class="modp-dot"></span>站点情报</div></div>'+
      '<div class="modp-acts"><button class="btn btn-ghost" onclick="digestView()">重试</button></div></div>'+
      '<div class="modp-tip bad">'+MOD_ICON.warn+'<div><b>读取失败</b><div>'+esc(e.message||e)+'</div></div></div>');
    return;
  }
  if(st && st.error){
    panel('<div class="modp-head"><div><div class="modp-title"><span class="modp-dot"></span>站点情报</div></div>'+
      '<div class="modp-acts"><button class="btn btn-ghost" onclick="digestView()">重试</button></div></div>'+
      '<div class="modp-tip bad">'+MOD_ICON.warn+'<div>'+esc(st.error)+'</div></div>');
    return;
  }
  const auto=(st&&st.auto)||{daily:true,weekly:true,hour:9};
  const ch=(st&&st.webhook)||{};
  const log=(st&&st.log)||[];
  const autoOn=!!(auto.daily||auto.weekly);
  const autoText=(auto.daily?'日报 开':'日报 关')+' · '+(auto.weekly?'周报 开':'周报 关');

  let h2='<div class="modp-head"><div>'+
      '<div class="modp-title"><span class="modp-dot"></span>站点情报</div>'+
      '<div class="modp-sub">日报按<b>北京时间</b>统计「昨天」；周报是过去 7 天（对比再前 7 天）。'+
        '自动发送 = 当天到点后的第一个页面访问触发（Pages 没有 cron）。</div>'+
    '</div><div class="modp-acts">'+
      '<button class="btn btn-ghost" onclick="digestView()">刷新</button>'+
    '</div></div>';

  /* 所有操作的反馈都汇总到这一条（dgOut 的固定落点，空时由 CSS 隐藏） */
  h2+='<div id="dg-out" class="modp-out" style="margin:-2px 0 12px"></div>';

  h2+='<div class="modp-grid">'+
    modCard({state:ch.configured?'ok':'off',icon:MOD_ICON.hook,title:'通报通道',badge:ch.configured?'已配置':'未配置',lines:[
      ch.configured?('渠道：<b>'+esc(ch.channel||'Webhook')+'</b>'):'缺 MOD_WEBHOOK_URL（去 Cloudflare 配）',
      '日报 / 周报 / 自定义消息都走这一条通道'
    ]})+
    modCard({state:autoOn?'ok':'off',icon:MOD_ICON.clock,title:'自动发送',badge:autoOn?'已开启':'已关闭',lines:[
      '<b>'+esc(autoText)+'</b>',
      '每天 <b>'+esc(auto.hour)+'</b> 点后的首次访问触发'
    ]})+
  '</div>';

  h2+='<div class="modp-sec">'+
    '<div class="modp-sec-h"><span class="modp-sec-t">自动通报</span>'+
      '<span class="modp-pill">'+esc(autoText)+'</span></div>'+
    '<div class="modp-sec-b">'+
      '<div class="dgp-auto">'+
        '<label class="dgp-check"><input type="checkbox" id="dg-daily"'+(auto.daily?' checked':'')+'> 每天日报</label>'+
        '<label class="dgp-check"><input type="checkbox" id="dg-weekly"'+(auto.weekly?' checked':'')+'> 每周一周报</label>'+
        '<label class="dgp-hour">发送钟点（北京）<input id="dg-hour" type="number" min="0" max="23" value="'+esc(auto.hour)+'" class="input"></label>'+
        '<button class="btn btn-primary" onclick="digestSaveAuto()">保存</button>'+
      '</div>'+
    '</div>'+
  '</div>';

  h2+='<div class="modp-sec">'+
    '<div class="modp-sec-h"><span class="modp-sec-t">立即发送 / 预览</span>'+
      '<span class="modp-pill">只发一次，不影响自动开关</span></div>'+
    '<div class="modp-sec-b">'+
      '<div class="dgp-btns">'+
        '<button class="btn btn-primary" onclick="digestSend(\'daily\')">发送日报</button>'+
        '<button class="btn btn-primary" onclick="digestSend(\'today\')">发送今日速报</button>'+
        '<button class="btn btn-primary" onclick="digestSend(\'weekly\')">发送周报</button>'+
        '<span class="dgp-sep"></span>'+
        '<button class="btn btn-ghost" onclick="digestPreview(\'daily\')">预览日报</button>'+
        '<button class="btn btn-ghost" onclick="digestPreview(\'weekly\')">预览周报</button>'+
      '</div>'+
      '<div class="modp-label" style="margin-top:14px"><span>预览（富文本源码）</span><span>只生成，不发送</span></div>'+
      '<textarea id="dg-preview" class="modp-ta dgp-preview" rows="8" placeholder="点「预览」看文本，不会发送" readonly></textarea>'+
    '</div>'+
  '</div>';

  h2+='<div class="modp-sec">'+
    '<div class="modp-sec-h"><span class="modp-sec-t">自定义消息</span>'+
      '<span class="modp-pill">原样发到群 / 邮件通道</span></div>'+
    '<div class="modp-sec-b">'+
      '<textarea id="dg-custom" class="modp-ta" rows="3" placeholder="随便写，点发送就原样发到群 / 邮件通道"></textarea>'+
      '<div class="modp-rows" style="justify-content:flex-end"><button class="btn btn-primary" onclick="digestCustom()">发送</button></div>'+
    '</div>'+
  '</div>';

  h2+='<div class="modp-sec">'+
    '<div class="modp-sec-h"><span class="modp-sec-t">最近发送</span>'+
      '<span class="modp-pill">'+log.length+' 条</span></div>'+
    '<div class="modp-sec-b">'+
      (log.length?'<div class="modp-log">'+log.map(function(v){
        const ok=!!v.ok;
        const err=(v.errs&&v.errs.length)?('<div class="modp-err">'+esc(v.errs.join(' | '))+'</div>'):'';
        return '<div class="modp-item '+(ok?'ok':'bad')+'">'+
          '<div class="modp-item-h">'+
            '<span class="modp-kind">'+esc(dgKindName(v.kind))+'</span>'+
            '<span class="modp-item-end">'+
              '<span class="modp-badge '+(ok?'ok':'bad')+'">'+(ok?'已发出':'失败')+'</span>'+
              '<span class="modp-when">'+esc(modWhen(v.at))+'</span>'+
            '</span>'+
          '</div>'+
          (v.channel?('<div class="modp-meta"><span>渠道 '+esc(v.channel)+'</span></div>'):'')+
          err+
        '</div>';
      }).join('')+'</div>'
      : '<div class="modp-empty">'+MOD_ICON.empty+'<div>还没有发送记录</div><div>发送一次日报 / 周报 / 自定义消息后会出现在这里</div></div>')+
    '</div>'+
  '</div>';

  panel(h2);
}

function dgKindName(k){ return {daily:'日报',weekly:'周报',today:'今日速报',custom:'自定义消息'}[k]||String(k||''); }
function dgOut(msg, ok){
  const el=document.getElementById('dg-out');
  if(!el) return;
  el.style.color = ok ? '#10b981' : '#ef4444';
  el.textContent = msg;
}
async function digestPreview(kind){
  dgOut('生成中…', true);
  try{
    const r=await fetch('/api/digest?action=preview&kind='+encodeURIComponent(kind),{headers:{'Authorization':'Bearer '+token}});
    const d=await r.json();
    if(!d.ok){ dgOut(d.error||'生成失败', false); return; }
    /* 预览框优先显示富文本源码：企微 / 钉钉 / Slack 真正渲染的就是它；
       老接口没有 markdown 字段时退回纯文本。 */
    const ta=document.getElementById('dg-preview'); if(ta) ta.value=d.markdown||d.text||'';
    dgOut('已生成预览（企微 / 钉钉 / Slack 会渲染成富文本，飞书发纯文本）。没有发送', true);
  }catch(e){ dgOut('请求失败：'+(e.message||e), false); }
}
async function digestSend(kind){
  dgOut('发送中…', true);
  try{
    const r=await fetch('/api/digest?action=send&kind='+encodeURIComponent(kind),{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:'{}'});
    const d=await r.json();
    if(d.ok) dgOut('已发送（'+(d.channel||'Webhook')+'）', true);
    else dgOut('没发出去：'+((d.errs&&d.errs.join(' | '))||d.error||'未知原因'), false);
  }catch(e){ dgOut('请求失败：'+(e.message||e), false); }
}
async function digestSaveAuto(){
  const daily=document.getElementById('dg-daily');
  const weekly=document.getElementById('dg-weekly');
  const hour=document.getElementById('dg-hour');
  try{
    const r=await fetch('/api/digest?action=auto',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({daily:!!(daily&&daily.checked),weekly:!!(weekly&&weekly.checked),hour:Number(hour&&hour.value)||0})});
    const d=await r.json();
    dgOut(d.ok?('已保存：日报'+(d.auto.daily?'开':'关')+' · 周报'+(d.auto.weekly?'开':'关')+' · '+d.auto.hour+' 点后'):(d.error||'保存失败'), !!d.ok);
  }catch(e){ dgOut('请求失败：'+(e.message||e), false); }
}
async function digestCustom(){
  const ta=document.getElementById('dg-custom');
  const text=ta?String(ta.value||''):'';
  if(!text.trim()){ dgOut('先写点什么', false); return; }
  dgOut('发送中…', true);
  try{
    const r=await fetch('/api/digest?action=custom',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({text})});
    const d=await r.json();
    if(d.ok){ if(ta) ta.value=''; dgOut('已发送（'+(d.channel||'Webhook')+'）', true); }
    else dgOut('没发出去：'+((d.errs&&d.errs.join(' | '))||d.error||'未知原因'), false);
  }catch(e){ dgOut('请求失败：'+(e.message||e), false); }
}

/* ================= 用户管理（★ 2026-11-09 重做） =================
   旧版的问题：每个用户渲染一整套表单（最多 2000 个）、保存后只重绘内存里的旧数组、
   加入时间永远「未知」、虚拟昵称的封禁是空操作。
   现在：服务端搜索 / 筛选 / 排序 / 分页 + 紧凑列表，详情页统一管理资料 / 等级 / 封禁 / 评论 / 文章。 */
var UM={ q:'', filter:'all', sort:'exp', page:1, size:30, data:null };
var UM_T=null;

async function userView(){
  /* 从详情页返回时保留搜索 / 筛选状态（首次进入用默认值） */
  UM.q=UM.q||''; UM.filter=UM.filter||'all'; UM.sort=UM.sort||'exp'; UM.page=UM.page||1; UM.size=UM.size||30;
  const filterOpts=[
    ['all','全部用户'],['real','真实账号'],['virtual','访客昵称'],
    ['verified','已认证'],['banned','已封禁']
  ].map(function(x){ return '<option value="'+x[0]+'"'+(UM.filter===x[0]?' selected':'')+'>'+x[1]+'</option>'; }).join('');
  const sortOpts=[
    ['exp','按经验'],['new','按注册时间'],['comments','按评论数'],['nick','按昵称']
  ].map(function(x){ return '<option value="'+x[0]+'"'+(UM.sort===x[0]?' selected':'')+'>'+x[1]+'</option>'; }).join('');
  panel('<div class="flex items-center justify-between mb-4 gap-3" style="flex-wrap:wrap">'+
      '<div><h3 class="text-lg font-semibold">用户管理</h3>'+
      '<div class="text-[11px] font-mono mt-1" style="color:var(--dim)">账号资料 / 认证 / 封禁 / 经验 / 评论 / 文章</div></div>'+
      '<button class="btn btn-ghost" onclick="umLoad(true)">刷新</button></div>'+
    '<div class="list-tools" style="flex-wrap:wrap">'+
      '<input id="u-search" class="input" style="flex:1 1 220px" placeholder="搜昵称 / UID / 用户名 / 邮箱…" value="'+esc(UM.q)+'" oninput="umSearch(this.value)">'+
      '<select id="u-filter" class="input" style="flex:0 0 130px" onchange="umSetFilter(this.value)">'+filterOpts+'</select>'+
      '<select id="u-sort" class="input" style="flex:0 0 130px" onchange="umSetSort(this.value)">'+sortOpts+'</select>'+
    '</div>'+
    '<div id="u-stats" class="flex flex-wrap gap-2 mb-3"></div>'+
    '<div id="u-list" class="um-list"><div class="um-skel"></div><div class="um-skel"></div><div class="um-skel"></div></div>'+
    '<div id="u-page" class="flex items-center justify-center gap-2 mt-4"></div>');
  await umLoad();
}

async function umLoad(reset){
  if(reset) UM.page=1;
  const box=document.getElementById('u-list');
  if(box) box.innerHTML='<div class="um-skel"></div><div class="um-skel"></div><div class="um-skel"></div>';
  const qs='action=users&q='+encodeURIComponent(UM.q)+'&filter='+encodeURIComponent(UM.filter)
         + '&sort='+encodeURIComponent(UM.sort)+'&page='+UM.page+'&size='+UM.size;
  try{
    const r=await fetch(API+'?'+qs,{headers:{'Authorization':'Bearer '+token}});
    const d=await r.json();
    if(!d.ok){
      if(box) box.innerHTML='<div class="text-sm text-red-400">'+esc(d.error||'加载失败')+'</div>';
      return;
    }
    UM.data=d; UM.page=d.page||1;
    umStats(d.stats||{});
    umRenderList(d.list||[]);
    umRenderPage(d);
  }catch(e){
    if(box) box.innerHTML='<div class="text-sm text-red-400">请求失败：'+esc(e.message||e)+'</div>';
  }
}

function umSearch(v){
  UM.q=String(v||'');
  clearTimeout(UM_T);
  UM_T=setTimeout(function(){ UM.page=1; umLoad(); }, 300);
}
function umSetFilter(v){ UM.filter=String(v||'all'); UM.page=1; umLoad(); }
function umSetSort(v){ UM.sort=String(v||'exp'); UM.page=1; umLoad(); }
function umPage(p){ UM.page=Math.max(1,parseInt(p,10)||1); umLoad(); }

function umStats(s){
  const box=document.getElementById('u-stats'); if(!box) return;
  const chip=function(key,label,n,color){
    const on=UM.filter===key;
    let style='cursor:pointer;padding:5px 10px;font-size:11px;';
    if(on) style+='background:var(--accent);color:#fff;border-color:var(--accent);';
    else if(color) style+='color:'+color+';';
    return '<button type="button" onclick="umSetFilter(\''+key+'\')" class="tag" style="'+style+'">'+label+' '+(n||0)+'</button>';
  };
  box.innerHTML=chip('all','全部',s.all)+chip('real','真实账号',s.real)
    + chip('virtual','访客昵称',s.virtual)+chip('verified','已认证',s.verified,'#3b82f6')
    + chip('banned','已封禁',s.banned,'#ef4444');
}

function umRenderPage(d){
  const box=document.getElementById('u-page'); if(!box) return;
  const st='padding:6px 12px;font-size:12px';
  let h='';
  h+= d.page>1
    ? '<button class="btn btn-ghost" style="'+st+'" onclick="umPage('+(d.page-1)+')">‹ 上一页</button>'
    : '<button class="btn btn-ghost" disabled style="opacity:.4;'+st+'">‹ 上一页</button>';
  h+='<span class="text-[12px] font-mono px-1" style="color:var(--dim)">'+d.page+' / '+d.pages+' · 共 '+d.total+' 位</span>';
  h+= d.page<d.pages
    ? '<button class="btn btn-ghost" style="'+st+'" onclick="umPage('+(d.page+1)+')">下一页 ›</button>'
    : '<button class="btn btn-ghost" disabled style="opacity:.4;'+st+'">下一页 ›</button>';
  box.innerHTML=h;
}
function umRenderList(list){
  const ul=document.getElementById('u-list'); if(!ul) return;
  if(!list.length){
    ul.innerHTML='<div class="text-sm" style="color:var(--dim)">没有符合条件的用户</div>';
    return;
  }
  ul.innerHTML='<div class="mb-2 text-[11px] font-mono" style="color:var(--dim)">本页 '+list.length+' 位 · 点「详情」管理资料 / 等级 / 评论 / 文章</div>'
    + list.map(function(u){
      const nick=String(u.nick||'匿名');
      const uid=String(u.uid||'');
      const ava=u.avatar||('https://api.dicebear.com/9.x/notionists/svg?seed='+encodeURIComponent(nick));
      const joined=u.firstLogin?new Date(u.firstLogin).toISOString().slice(0,10):'未知';
      const badges=(u.isVirtual?'<span class="tag">访客昵称</span>':'')
        + (u.verified?'<span class="tag" style="color:#3b82f6;border-color:rgba(59,130,246,.4)">已认证</span>':'')
        + (u.banned?'<span class="tag" style="color:#ef4444;border-color:rgba(239,68,68,.4)">已封禁</span>':'');
      const banBtn='<button class="btn btn-ghost" onclick="umToggleBan(\''+jq(uid)+'\','+(u.banned?'false':'true')+')" style="'
        + (u.banned?'color:#10b981':'color:#ef4444')+'">'
        + (u.banned?'解封':(u.isVirtual?'封禁昵称':'封禁'))+'</button>';
      return '<div class="list-item col">'
        + '<div class="flex items-center gap-3" style="min-width:0">'
        +   '<img src="'+esc(ava)+'" alt="" loading="lazy" class="w-9 h-9 rounded-full flex-shrink-0" style="object-fit:cover;background:var(--hover)">'
        +   '<div class="min-w-0 flex-1">'
        +     '<div class="text-sm font-medium flex items-center gap-2" style="flex-wrap:wrap">'+esc(nick)+badges+'</div>'
        +     '<div class="text-[11px] font-mono mt-1" style="color:var(--dim);word-break:break-all">'
        +       esc(uid)+' · 加入 '+joined+' · 评论 '+(u.count||0)+' · 经验 '+(u.exp||0)+'</div>'
        +   '</div>'
        +   '<span class="flex-shrink-0 tag">Lv'+(u.level===7?'6P':(u.level||0))+'</span>'
        + '</div>'
        + '<div class="row-actions">'
        +   '<button class="btn btn-ghost" onclick="userDetail(\''+jq(uid)+'\',\''+jq(nick)+'\')">详情</button>'
        +   banBtn
        + '</div>'
        + '</div>';
    }).join('');
}

/* 列表里的快速封禁 / 解封：成功后就地重新拉列表（旧版只重绘内存里的旧数组，看着像没生效） */
async function umToggleBan(uid,ban){
  const word=ban?'封禁':'解封';
  if(!confirm('确定'+word+'「'+uid+'」吗？'
    + (ban?'\n\n封禁后：不能登录 / 评论 / 弹幕 / 私信 / 发文。':''))) return;
  try{
    const r=await fetch(API+'?action='+(ban?'ban':'unban'),{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({uid:uid})
    });
    const d=await r.json();
    if(d.ok){
      /* 列表页 → 重新拉列表；详情页 → 重新拉详情（旧版不管在哪都只重绘列表，详情不会变） */
      if(document.getElementById('u-list')){ await umLoad(); }
      else {
        const cur=window._umDetail;
        if(cur) userDetail(cur.uid,cur.nick);
      }
      return;
    }
    alert(d.error||'操作失败');
  }catch(e){ alert('请求失败：'+(e.message||e)); }
}

/* ★ 经验模式联动：auto 是纯公式（评论数 + 天数），输入框里的数字不参与计算，
   所以选中 auto 时直接置灰，避免「填了经验值、保存后没变化」的困惑。 */
function umExpSync(){
  const m=document.getElementById('ud-mode'), e=document.getElementById('ud-exp');
  if(!m||!e) return;
  const auto=(m.value==='auto');
  e.disabled=auto;
  e.style.opacity=auto?'.45':'1';
  e.title=auto?'自动模式的经验由公式计算；要手填请选「加成」或「锁定」':'';
}

/* 统计 */
var GEO={CN:[116.4,39.9],US:[-98.5,39.8],JP:[138.2,36.2],SG:[103.8,1.35],KR:[127.8,36.5],GB:[-1.5,52.5],FR:[2.35,48.85],DE:[10.4,51.1],AU:[133.8,-25.3],CA:[-106.3,56.1],MY:[101.9,4.2],TH:[100.9,15.8],VN:[105.8,21],ID:[113.9,-2.5],PH:[121.8,12.9],RU:[37.6,55.7],IN:[78.9,21.7],HK:[114.1,22.3],MO:[113.5,22.2],TW:[121,23.7],NL:[5.3,52.1],IT:[12.5,42.8],ES:[-3.7,40.2],SE:[15,62],CH:[8.2,46.8],NZ:[174.9,-40.9],AE:[54.4,24.4],BR:[-51.9,-14.2],ZA:[24.1,-28.5],EG:[30.1,26.8],UA:[31.2,49],PL:[19.1,52.1],MX:[-102.5,23.6],TR:[35.2,39],IR:[53.7,32.4],PK:[69.3,30.4],BD:[90.4,23.7],LK:[80.8,7.9],MM:[96,21.9],KH:[104.9,12.5],KZ:[66.9,48.2],IE:[-8.2,53.4],DK:[9.5,56.3],NO:[8.5,60.5],FI:[25.7,64.5],CZ:[15.5,49.8],HU:[19.1,47.1],AT:[14.6,47.5],PT:[-8.2,39.4],GR:[22,39],SA:[45,24],AR:[-63.6,-38.4],CL:[-71.5,-33.4]};
async function statsView(){
  panel('<h3 class="text-lg font-semibold mb-4">数据统计</h3><div class="text-sm" style="color:var(--dim)">加载中…</div>');
  const r=await fetch(API+'?action=stats',{headers:{'Authorization':'Bearer '+token}}); const d=await r.json();
  const cards=[['文章',d.articles],['评论',d.comments],['总浏览量',d.totalViews],['今日访问PV',d.todayPV],['今日独立访客',d.todayUV]];
  let h='<div class="grid grid-cols-2 md:grid-cols-5 gap-4">'+cards.map(c=>'<div class="stat"><div class="text-2xl font-bold">'+c[1]+'</div><div class="text-xs mt-1" style="color:var(--dim)">'+c[0]+'</div></div>').join('')+'</div>';

  /* IP 世界地图 */
  h+='<h4 class="mt-6 mb-2 text-sm font-semibold">访问者分布（世界地图）</h4>';
  h+='<div id="map-box" style="height:420px;border:1px solid var(--line);border-radius:12px;overflow:hidden"></div>';
  h+='<div class="grid gap-3 mt-3" style="grid-template-columns:1fr 1fr">'+
       '<div class="list-item col"><div class="text-sm font-semibold mb-1">国家 TOP</div><div id="cc-top"></div></div>'+
       '<div class="list-item col"><div class="text-sm font-semibold mb-1">24 小时活跃</div><div id="hr-bar"></div></div>'+
     '</div>';

  h+='<h4 class="mt-6 mb-2 text-sm font-semibold">最近 7 天趋势</h4>';
  h+=(d.last7&&d.last7.length? d.last7.map(x=>'<div class="list-item col"><div class="flex items-center justify-between"><span class="text-sm">'+x.date+'</span><span class="text-[11px] font-mono" style="color:var(--dim)">PV '+x.pv+' · UV '+x.uv+'</span></div><div class="mt-1 h-1.5 rounded-full" style="background:var(--line)"><div class="h-1.5 rounded-full" style="width:'+Math.min(100,x.pv/(Math.max.apply(null,[1].concat(d.last7.map(y=>y.pv))))*100)+'%;background:var(--accent)"></div></div></div>').join(''):'<div class="text-sm" style="color:var(--dim)">暂无</div>');
  h+='<h4 class="mt-6 mb-2 text-sm font-semibold">最近访客</h4>';
  h+=(d.recentVisits&&d.recentVisits.length? d.recentVisits.slice(0,15).map(v=>'<div class="list-item col"><div class="flex justify-between text-sm"><span>'+esc(v.ip||'-')+'</span><span class="tag">'+(v.cc||'-')+'</span></div><div class="flex justify-between text-[11px] font-mono" style="color:var(--dim)"><span>'+new Date(v.t).toLocaleString()+'</span><span>'+esc(v.page)+'</span></div></div>').join(''):'<div class="text-sm" style="color:var(--dim)">暂无访客记录</div>');
  h+='<h4 class="mt-6 mb-2 text-sm font-semibold">热门页面</h4>';
  h+=(d.topPages&&d.topPages.length? d.topPages.map(p=>'<div class="list-item col"><div class="flex justify-between text-sm"><span class="truncate">'+esc(p.page)+'</span><span class="tag">'+p.count+'</span></div></div>').join(''):'<div class="text-sm" style="color:var(--dim)">暂无</div>');
  panel(h);

  /* 国家 TOP 列表 */
  const ccTop=document.getElementById('cc-top');
  if(ccTop&&d.countryAgg){ ccTop.innerHTML=(d.countryAgg.length?d.countryAgg.map(c=>'<div class="flex justify-between text-[12px] py-0.5"><span>'+esc(c.cc)+'</span><span style="color:var(--dim)">'+c.count+' 次</span></div>').join(''):'<div class="text-[12px]" style="color:var(--dim)">暂无</div>'); }
  /* 时段分布 */
  const hr=document.getElementById('hr-bar');
  if(hr&&d.hours){
    const mx=Math.max.apply(null,[1].concat(d.hours));
    hr.innerHTML=d.hours.map((v,i)=>'<div class="flex items-center gap-2 mb-1"><span class="w-6 text-[10px] font-mono" style="color:var(--dim)">'+i+'h</span><div class="flex-1 h-2 rounded-full" style="background:var(--line)"><div class="h-2 rounded-full" style="width:'+(v/mx*100)+'%;background:var(--accent)"></div></div><span class="w-5 text-[10px] font-mono text-right" style="color:var(--dim)">'+v+'</span></div>').join('');
  }
  /* 世界地图 */
  drawMap(d.countryAgg||[]);
}
async function drawMap(list){
  const box=document.getElementById('map-box'); if(!box) return;
  try{
    if(!window.echarts){
      await new Promise(function(res,rej){ var s=document.createElement('script'); s.src='https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js'; s.onload=res; s.onerror=rej; document.head.appendChild(s); });
    }
    if(!window._worldReg){
      const r=await fetch('https://cdn.jsdelivr.net/npm/echarts@4.9.0/map/json/world.json');
      const geo=await r.json();
      window.echarts.registerMap('world',geo);
      window._worldReg=true;
    }
    const pts=list.filter(x=>GEO[x.cc]).map(x=>({name:x.cc,value:GEO[x.cc].concat(x.count)}));
    const chart=window.echarts.init(box);
    chart.setOption({
      tooltip:{trigger:'item',formatter:function(p){ return p.name+'：'+(p.value?p.value[2]:0)+' 次'; }},
      geo:{map:'world',roam:true,itemStyle:{areaColor:'#1e293b',borderColor:'#334155',shadowColor:'rgba(0,0,0,.4)'},emphasis:{itemStyle:{areaColor:'#3b82f6'}}},
      series:[{type:'scatter',coordinateSystem:'geo',data:pts,symbolSize:function(v){ return Math.max(6,Math.min(30,(v[2]||1)*3)); },itemStyle:{color:'#ef4444',shadowBlur:8,shadowColor:'rgba(239,68,68,.6)'},label:{show:true,formatter:'{b}',color:'#fff',fontSize:10}}]
    });
    window.addEventListener('resize',function(){ chart.resize(); });
  }catch(e){ box.innerHTML='<div class="text-sm p-4" style="color:var(--dim)">地图加载失败（需联网）：'+esc(e.message||e)+'</div>'; }
}

async function userDetail(uid,nick){
  panel('<div class="text-sm" style="color:var(--dim)">加载中…</div>');
  try{
    const r=await fetch(API+'?action=udetail&uid='+encodeURIComponent(uid)+'&nick='+encodeURIComponent(nick||''),{
      headers:{'Authorization':'Bearer '+token}
    });
    const d=await r.json();
    if(!d.ok){
      panel('<div class="text-sm text-red-400">'+esc(d.error||'加载失败')+'</div>'
        + '<button class="btn btn-ghost mt-3" onclick="userView()">返回列表</button>');
      return;
    }
    window._umDetail={uid:uid,nick:(d.profile&&d.profile.nick)||nick||''};
    window._umDetailData=d;
    renderUserDetail(d);
  }catch(e){
    panel('<div class="text-sm text-red-400">请求失败：'+esc(e.message||e)+'</div>'
      + '<button class="btn btn-ghost mt-3" onclick="userView()">返回列表</button>');
  }
}

function renderUserDetail(d){
  const p=d.profile||{};
  const isVirtual=!!p.isVirtual || String(p.uid||'').slice(0,2)==='n:';
  const nick=String(p.nick||'匿名');
  const ava=p.avatar||('https://api.dicebear.com/9.x/notionists/svg?seed='+encodeURIComponent(nick));
  const joined=p.firstLogin?new Date(p.firstLogin).toISOString().slice(0,10):'未知';
  const lv=(p.level===7?'6P':(p.level||0));
  let h='<div class="flex items-center justify-between mb-4 gap-3" style="flex-wrap:wrap">'
    + '<div class="flex items-center gap-3" style="min-width:0">'
    +   '<img src="'+esc(ava)+'" alt="" class="w-11 h-11 rounded-full flex-shrink-0" style="object-fit:cover;background:var(--hover)">'
    +   '<div style="min-width:0">'
    +     '<div class="text-lg font-semibold flex items-center gap-2" style="flex-wrap:wrap">'+esc(nick)
    +       (p.verified?'<span class="tag" style="color:#3b82f6">已认证</span>':'')
    +       (p.banned?'<span class="tag" style="color:#ef4444">已封禁</span>':'')
    +       (isVirtual?'<span class="tag">访客昵称</span>':'')
    +     '</div>'
    +     '<div class="text-[11px] font-mono mt-1" style="color:var(--dim);word-break:break-all">'+esc(p.uid||d.uid||'')+'</div>'
    +   '</div>'
    + '</div>'
    + '<button class="btn btn-ghost" onclick="userView()">返回列表</button></div>';

  const info=[
    ['加入时间',joined],
    ['评论',String(d.commentCount!=null?d.commentCount:(p.count||0))],
    ['文章',String(d.articleCount!=null?d.articleCount:(d.articles||[]).length)],
    ['经验 / 等级',(p.exp||0)+' · Lv'+lv],
    ['私信',String(d.msgCount||0)],
    ['弹幕',String(d.danmakuCount||0)],
    ['密码',p.hasPass?'已设置':'未设置'],
    ['用户名',p.username||'—'],
    ['邮箱',p.email||'—']
  ];
  h+='<div class="grid gap-2 mb-4" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr))">'
    + info.map(function(x){
        return '<div class="stat" style="padding:10px 12px;text-align:left">'
          + '<div class="text-[10px] font-mono" style="color:var(--dim)">'+esc(x[0])+'</div>'
          + '<div class="text-sm mt-1" style="word-break:break-all">'+esc(x[1])+'</div></div>';
      }).join('')
    + '</div>';
  if(!isVirtual){
    const mode=(p.override!=null&&p.override>=0)?'lock':((p.bonus||0)>0?'bonus':'auto');
    const expVal=(p.override!=null&&p.override>=0)?p.override:((p.bonus||0)>0?p.bonus:(p.exp||0));
    h+='<div class="list-item col">'
      + '<div class="text-sm font-semibold">账号资料</div>'
      + '<div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">'
      +   '<div class="field"><label>用户名（登录名）</label><input id="ud-username" class="input" maxlength="100" value="'+esc(p.username||'')+'" placeholder="留空则只能用邮箱登录"></div>'
      +   '<div class="field"><label>邮箱（登录名）</label><input id="ud-email" class="input" maxlength="100" value="'+esc(p.email||'')+'" placeholder="可选"></div>'
      +   '<div class="field"><label>昵称（展示名）</label><input id="ud-nick" class="input" maxlength="20" value="'+esc(nick)+'"></div>'
      +   '<div class="field"><label>简介</label><input id="ud-bio" class="input" maxlength="200" value="'+esc(p.bio||'')+'"></div>'
      +   '<div class="field"><label>头像 URL</label><input id="ud-avatar" class="input" maxlength="1000" value="'+esc(p.avatar||'')+'" oninput="umAvaPreview(this.value)">'
      +     '<img id="ud-ava-pv" src="'+esc(p.avatar||'')+'" alt="" style="width:44px;height:44px;border-radius:50%;object-fit:cover;margin-top:6px;background:var(--hover);visibility:'+(p.avatar?'visible':'hidden')+'" onerror="this.style.visibility=\'hidden\'"></div>'
      +   '<div class="field"><label>主页背景 URL</label><input id="ud-bg" class="input" maxlength="1000" value="'+esc(p.bg||'')+'" placeholder="可选"></div>'
      +   '<div class="field"><label>经验模式</label><select id="ud-mode" class="input" onchange="umExpSync()">'
      +     '<option value="auto"'+(mode==='auto'?' selected':'')+'>自动（公式）</option>'
      +     '<option value="bonus"'+(mode==='bonus'?' selected':'')+'>加成（公式 + 值）</option>'
      +     '<option value="lock"'+(mode==='lock'?' selected':'')+'>锁定（固定值）</option>'
      +   '</select></div>'
      +   '<div class="field"><label>经验值</label><input id="ud-exp" type="number" min="0" class="input" value="'+expVal+'"></div>'
      + '</div>'
      + '<label class="flex items-center gap-2 text-sm" style="color:var(--dim)"><input id="ud-ver" type="checkbox"'+(p.verified?' checked':'')+'> 设为已认证（蓝勾）</label>'
      + '<div class="row-actions">'
      +   '<button class="btn btn-ghost" onclick="umToggleBan(\''+jq(p.uid||d.uid)+'\','+(p.banned?'false':'true')+')" style="'+(p.banned?'color:#10b981':'color:#ef4444')+'">'+(p.banned?'解封':'封禁')+'</button>'
      +   '<button class="btn btn-ghost" onclick="umResetPass()">重置密码</button>'
      +   (nick.slice(0,4)==='已注销' ? '' : '<button class="btn btn-ghost" onclick="umSoftDelete()" style="color:#f59e0b">注销（软删除）</button>')
      +   '<button class="btn btn-danger" onclick="umHardDelete()">硬删除（不可恢复）</button>'
      +   '<button class="btn btn-primary" onclick="umSave()">保存</button>'
      + '</div></div>';
  }else{
    /* ★ 2026-11-09：访客昵称也能设展示资料。
       昵称本身就是身份（uid = n:<昵称>），所以不给改名输入框；
       头像 / 简介 / 背景走 setuser（后端只接受这三项，首次保存会建一行）。 */
    h+='<div class="list-item col">'
      + '<div class="text-sm font-semibold">访客昵称资料</div>'
      + '<div class="text-[11px]" style="color:var(--dim)">「'+esc(nick)+'」是评论 / 文章里聚合出来的昵称身份，没有登录账号。'
      + '昵称本身就是身份（<code>n:'+esc(nick)+'</code>），改它会把同一个人的评论 / 文章拆成两半，所以不提供改名。'
      + '头像、简介、主页背景可以直接在这里设置。</div>'
      + '<div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">'
      +   '<div class="field"><label>头像 URL</label><input id="ud-avatar" class="input" maxlength="1000" value="'+esc(p.avatar||'')+'" oninput="umAvaPreview(this.value)">'
      +     '<img id="ud-ava-pv" src="'+esc(p.avatar||'')+'" alt="" style="width:44px;height:44px;border-radius:50%;object-fit:cover;margin-top:6px;background:var(--hover);visibility:'+(p.avatar?'visible':'hidden')+'" onerror="this.style.visibility=\'hidden\'"></div>'
      +   '<div class="field"><label>简介</label><input id="ud-bio" class="input" maxlength="200" value="'+esc(p.bio||'')+'"></div>'
      +   '<div class="field"><label>主页背景 URL</label><input id="ud-bg" class="input" maxlength="1000" value="'+esc(p.bg||'')+'" placeholder="可选"></div>'
      + '</div>'
      + '<div class="row-actions">'
      +   '<button class="btn btn-primary" onclick="umSave()">保存资料</button>'
      +   '<button class="btn btn-ghost" onclick="umToggleBan(\''+jq(p.uid||d.uid)+'\','+(p.banned?'false':'true')+')" style="'+(p.banned?'color:#10b981':'color:#ef4444')+'">'+(p.banned?'解除封禁':'封禁此昵称')+'</button>'
      + '</div></div>';
  }

  const cs=d.comments||[];
  h+='<h4 class="text-sm font-semibold mt-5 mb-2">评论（'+cs.length
    + ((d.commentCount||0)>cs.length?(' / 共 '+d.commentCount):'')+'）</h4>';
  h+='<div class="um-comments">'+(cs.length?cs.map(function(c,i){
    return '<div class="list-item col">'
      + '<div class="flex justify-between gap-2 text-[11px] font-mono" style="color:var(--dim);flex-wrap:wrap">'
      +   '<span>'+esc(c.slug||'')+' · 楼 '+esc(String(c.floor||''))+' · '+esc(String(c.date||'').slice(0,16).replace('T',' '))+'</span>'
      +   '<span>赞 '+(c.likes||0)+' · 踩 '+(c.dislikes||0)+'</span>'
      + '</div>'
      + '<textarea class="input mt-2" id="uc-'+i+'" rows="2">'+esc(c.content||'')+'</textarea>'
      + '<div class="row-actions">'
      +   '<button class="btn btn-danger" onclick="cdelComment(\''+jq(c.slug||'')+'\',\''+jq(String(c.floor||''))+'\')">删除</button>'
      +   '<button class="btn btn-ghost" onclick="cedit(\''+jq(c.slug||'')+'\',\''+jq(String(c.floor||''))+'\','+i+')">保存修改</button>'
      + '</div></div>';
  }).join(''):'<div class="text-sm" style="color:var(--dim)">没有评论</div>')+'</div>';

  const as=d.articles||[];
  h+='<h4 class="text-sm font-semibold mt-5 mb-2">文章（'+as.length+'）</h4>';
  h+='<div class="um-articles">'+(as.length?as.map(function(a){
    return '<div class="list-item">'
      + '<div style="min-width:0"><div class="text-sm truncate">'+esc(a.title||'')+'</div>'
      + '<div class="text-[11px] font-mono mt-1" style="color:var(--dim)">#'+(a.no||'')+' · '+esc(a.date||'')+' · '+esc(a.slug||'')+'</div></div>'
      + '<button class="btn btn-ghost" onclick="openEditor(\''+jq(a.slug||'')+'\')">编辑</button></div>';
  }).join(''):'<div class="text-sm" style="color:var(--dim)">没有文章</div>')+'</div>';

  panel('<div class="um-detail">'+h+'</div>');
  umExpSync();
}
/* 保存详情页的资料 / 等级（走 setuser；后端会查重并返回更新后的用户）
   ★ 2026-11-09：访客昵称（n:<昵称>）只有展示资料可改 ——
   后端对 n: 身份只接受 avatar / bio / bg（昵称是身份键，改了会把评论 / 文章拆成两半），
   所以这里按身份裁剪提交字段，别把 nick / username / verified 传过去。 */
async function umSave(){
  const cur=window._umDetail||{};
  const uid=cur.uid; if(!uid) return;
  const g=function(id){ const el=document.getElementById(id); return el?el.value:''; };
  const ck=function(id){ const el=document.getElementById(id); return el?el.checked:false; };
  const isVirtual=String(uid).slice(0,2)==='n:';
  const body=isVirtual
    ? {uid:uid,bio:g('ud-bio'),avatar:g('ud-avatar'),bg:g('ud-bg')}
    : {uid:uid,nick:g('ud-nick'),username:g('ud-username'),email:g('ud-email'),
       bio:g('ud-bio'),avatar:g('ud-avatar'),bg:g('ud-bg'),verified:ck('ud-ver'),mode:g('ud-mode')||'auto'};
  /* auto 是纯公式：不传 exp，输入框也已置灰，避免「填了数字保存后没变化」 */
  if(!isVirtual && body.mode!=='auto') body.exp=parseInt(g('ud-exp'),10)||0;
  try{
    const r=await fetch(API+'?action=setuser',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify(body)
    });
    const d=await r.json();
    if(!d.ok) return alert(d.error||'保存失败');
    const nick=(d.user&&d.user.nick)||body.nick||cur.nick;
    if(d.bg===false) alert('资料已保存，但 users 表没有 bg 列，主页背景没写入。');
    userDetail(uid,nick);
  }catch(e){ alert('请求失败：'+(e.message||e)); }
}

function umAvaPreview(v){
  const el=document.getElementById('ud-ava-pv'); if(!el) return;
  const u=String(v||'').trim();
  if(!u){ el.style.visibility='hidden'; return; }
  el.style.visibility='visible';
  el.src=u;
}

/* 重置密码：后端生成随机 12 位（或用传入的密码），并踢掉该账号已有的会话 */
async function umResetPass(){
  const cur=window._umDetail||{};
  const uid=cur.uid;
  if(!uid) return;
  if(uid.slice(0,2)==='n:') return alert('访客昵称没有账号，不能重置密码');
  if(!confirm('重置密码会生成一个新密码，并让该账号已登录的所有会话立刻失效。\n\n继续吗？')) return;
  try{
    const r=await fetch(API+'?action=upass',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({uid:uid})
    });
    const d=await r.json();
    if(!d.ok) return alert(d.error||'重置失败');
    alert('新密码：'+d.password+'\n\n只显示这一次，请立刻复制保存。'
      + (d.loginable?'':'注意：这个账号没有用户名 / 邮箱，暂时无法用密码登录，请先补一个。')
      + '\n已清除登录会话 '+d.sessions+' 个。');
    userDetail(uid,cur.nick);
  }catch(e){ alert('请求失败：'+(e.message||e)); }
}

/* 硬删除：账号 + 文章 + 评论 + 私信 + 弹幕 + 会话，不可恢复 */
async function umHardDelete(){
  const cur=window._umDetail||{};
  const uid=cur.uid;
  if(!uid) return;
  if(uid.slice(0,2)==='n:') return alert('访客昵称没有账号，不能硬删除；要封禁请用「封禁此昵称」');
  const dt=window._umDetailData||{};
  const info='会删除：'+(dt.articleCount||0)+' 篇文章、'+(dt.commentCount||0)+' 条评论、'
    + (dt.msgCount||0)+' 条私信、'+(dt.danmakuCount||0)+' 条弹幕，并注销所有登录会话。';
  const typed=prompt('硬删除不可恢复！\n'+info+'\n\n请输入昵称「'+cur.nick+'」确认：');
  if(typed!==cur.nick) return alert('输入不匹配，已取消');
  try{
    const r=await fetch(API+'?action=uhard',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({uid:uid,confirm:typed})
    });
    const d=await r.json();
    if(!d.ok){
      const errs=(d.report&&d.report.errors)||[];
      return alert((d.error||'硬删除失败')+(errs.length?('\n\n'+errs.join('\n')):''));
    }
    const rp=d.report||{};
    alert('已硬删除：文章 '+(rp.articles||0)+' / 评论 '+(rp.comments||0)
      + ' / 私信 '+(rp.messages||0)+' / 弹幕 '+(rp.danmaku||0)+' / 会话 '+(rp.sessions||0));
    userView();
  }catch(e){ alert('请求失败：'+(e.message||e)); }
}

/* 注销账号（软删除）：后端改名 + 封禁 + 清空资料，不删 users 行 */
async function umSoftDelete(){
  const cur=window._umDetail||{};
  const uid=cur.uid;
  if(!uid) return;
  if(uid.slice(0,2)==='n:') return alert('访客昵称没有账号，不能注销；要封禁请用「封禁此昵称」');
  if(!confirm('注销账号 = 改名「已注销-xxxx」+ 封禁 + 清空头像 / 简介 / 背景 / 认证。\n\n不会删除 users 行，文章 / 评论 / 私信都不会丢。确定吗？')) return;
  try{
    const r=await fetch(API+'?action=udel',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({uid:uid})
    });
    const d=await r.json();
    if(!d.ok) return alert(d.error||'注销失败');
    alert('已注销为「'+d.nick+'」');
    userDetail(uid,d.nick);
  }catch(e){ alert('请求失败：'+(e.message||e)); }
}

async function cdelComment(slug,floor){
  if(!confirm('删除这条评论？不可恢复。')) return;
  try{
    const r=await fetch(API+'?action=cdel',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({slug:slug,floor:floor})
    });
    const d=await r.json();
    if(!d.ok) return alert(d.error||'删除失败');
    const cur=window._umDetail;
    if(cur) userDetail(cur.uid,cur.nick);
  }catch(e){ alert('请求失败：'+(e.message||e)); }
}

async function cedit(slug,floor,i){
  const el=document.getElementById('uc-'+i);
  if(!el) return;
  try{
    const r=await fetch(API+'?action=cedit',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({slug:slug,floor:floor,content:el.value})
    });
    const d=await r.json();
    if(!d.ok) return alert(d.error||'保存失败');
    const cur=window._umDetail;
    if(cur) userDetail(cur.uid,cur.nick); else alert('已保存');
  }catch(e){ alert('请求失败：'+(e.message||e)); }
}

/* ===== 访客记录 ===== */
function visitsView(){
  if(!window._vs) window._vs={page:1,size:50,q:'',cc:'',path:'',from:'',to:'',hideAdmin:true};
  const s=window._vs;
  panel('<h3 class="text-lg font-semibold mb-4">访客记录</h3>'+
    '<div class="list-tools" style="flex-wrap:wrap">'+
      '<input id="vs-from" type="date" class="input" style="flex:0 0 148px" value="'+esc(s.from)+'">'+
      '<input id="vs-to" type="date" class="input" style="flex:0 0 148px" value="'+esc(s.to)+'">'+
      '<input id="vs-q" class="input" style="flex:1 1 130px" placeholder="搜 IP…" value="'+esc(s.q)+'">'+
      '<input id="vs-cc" class="input" style="flex:0 0 84px" placeholder="国家" value="'+esc(s.cc)+'">'+
      '<input id="vs-path" class="input" style="flex:0 0 120px" placeholder="/blog" value="'+esc(s.path)+'">'+
      '<button class="btn btn-primary" onclick="vsSearch()">查询</button>'+
      '<button class="btn btn-ghost" onclick="vsReset()">重置</button>'+
      '<button class="btn btn-ghost" onclick="vsExport()">导出 CSV</button>'+
    '</div>'+
    '<label class="flex items-center gap-2 text-sm mb-3" style="color:var(--dim)">'+
      '<input id="vs-hide" type="checkbox"'+(s.hideAdmin?' checked':'')+' onchange="vsSearch()"> 隐藏后台访问（/admin）</label>'+
    '<div id="vs-sum" class="text-[11px] font-mono mb-3" style="color:var(--dim)">加载中…</div>'+
    '<div id="vs-list"></div>'+
    '<div id="vs-page" class="flex items-center justify-center gap-2 mt-4"></div>');
  vsLoad();
}
function vsRead(){
  const s=window._vs, g=function(id){ const el=document.getElementById(id); return el?el.value:''; };
  s.from=g('vs-from'); s.to=g('vs-to'); s.q=g('vs-q'); s.cc=g('vs-cc'); s.path=g('vs-path');
  const h=document.getElementById('vs-hide'); s.hideAdmin=h?h.checked:true;
}
function vsQuery(){
  const s=window._vs;
  return 'action=visits&page='+s.page+'&size='+s.size+
    '&q='+encodeURIComponent(s.q)+'&cc='+encodeURIComponent(s.cc)+
    '&path='+encodeURIComponent(s.path)+'&from='+encodeURIComponent(s.from)+
    '&to='+encodeURIComponent(s.to)+(s.hideAdmin?'&hideAdmin=1':'');
}
function vsSearch(){ vsRead(); window._vs.page=1; vsLoad(); }
function vsReset(){ window._vs={page:1,size:50,q:'',cc:'',path:'',from:'',to:'',hideAdmin:true}; visitsView(); }
function vsGo(p){ vsRead(); window._vs.page=p; vsLoad(); }
async function vsLoad(){
  const list=document.getElementById('vs-list'); if(!list) return;
  list.innerHTML='<div class="text-sm" style="color:var(--dim)">加载中…</div>';
  const r=await fetch(API+'?'+vsQuery(),{headers:{'Authorization':'Bearer '+token}});
  const d=await r.json();
  const sum=document.getElementById('vs-sum');
  if(d.error){ list.innerHTML='<div class="text-sm text-red-400">'+esc(d.error)+'</div>'; if(sum) sum.textContent=''; return; }
  window._vsRows=d.rows||[];
  if(sum) sum.textContent='共 '+d.total+' 条记录 · 独立 IP '+d.uv+' · 第 '+d.page+'/'+d.pages+' 页';
  list.innerHTML=(d.rows&&d.rows.length)? d.rows.map(function(v){
    return '<div class="list-item col">'+
      '<div class="flex justify-between items-center gap-3"><span class="text-sm font-mono truncate">'+esc(v.ip||'-')+'</span>'+
        '<span class="flex items-center gap-2 flex-shrink-0"><span class="tag">'+esc(v.cc||'?')+'</span>'+
        (v.ip?'<button class="btn btn-ghost" style="padding:4px 9px;font-size:11px;color:#f87171" onclick="ipbQuick(\''+jq(v.ip)+'\')">封禁</button>':'')+
        '</span></div>'+
      '<div class="flex justify-between text-[11px] font-mono" style="color:var(--dim)"><span>'+new Date(v.t).toLocaleString('zh-CN')+'</span><span class="truncate">'+esc(v.page||'/')+'</span></div>'+
    '</div>';
  }).join('') : '<div class="text-sm" style="color:var(--dim)">没有符合条件的记录</div>';
  const pg=document.getElementById('vs-page');
  if(pg){
    const cur=d.page, all=d.pages, st='padding:6px 12px;font-size:12px';
    let h='';
    h+= cur>1 ? '<button class="btn btn-ghost" style="'+st+'" onclick="vsGo('+(cur-1)+')">‹ 上一页</button>'
              : '<button class="btn btn-ghost" disabled style="opacity:.4;'+st+'">‹ 上一页</button>';
    h+= '<span class="text-[12px] font-mono px-1" style="color:var(--dim)">'+cur+' / '+all+'</span>';
    h+= cur<all ? '<button class="btn btn-ghost" style="'+st+'" onclick="vsGo('+(cur+1)+')">下一页 ›</button>'
                : '<button class="btn btn-ghost" disabled style="opacity:.4;'+st+'">下一页 ›</button>';
    pg.innerHTML=h;
  }
}
async function vsExport(){
  vsRead(); const s=window._vs;
  const out=[]; let page=1, pages=1;
  do{
    const qs='action=visits&page='+page+'&size=200'+
      '&q='+encodeURIComponent(s.q)+'&cc='+encodeURIComponent(s.cc)+
      '&path='+encodeURIComponent(s.path)+'&from='+encodeURIComponent(s.from)+
      '&to='+encodeURIComponent(s.to)+(s.hideAdmin?'&hideAdmin=1':'');
    const r=await fetch(API+'?'+qs,{headers:{'Authorization':'Bearer '+token}});
    const d=await r.json();
    if(d.error){ alert(d.error); return; }
    out.push.apply(out,d.rows||[]);
    pages=d.pages||1; page++;
  }while(page<=pages && page<=20);
  if(!out.length){ alert('没有数据'); return; }
  const cell=function(x){ return '"'+String(x==null?'':x).replace(/"/g,'""')+'"'; };
  const lines=[['时间','IP','国家','页面'].join(',')].concat(out.map(function(v){
    return [cell(new Date(v.t).toLocaleString('zh-CN')),cell(v.ip),cell(v.cc),cell(v.page)].join(',');
  }));
  const blob=new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='visits-'+new Date().toISOString().slice(0,10)+'.csv';
  a.click();
}


/* ===== IP 封禁 =====
   数据存在 KV `ipban:*`，真正执行拦截的是 functions/_middleware.js（每个请求先查）。
   ★ 生效有延迟：KV 最终一致 + isolate 内 30 秒缓存，最长约 1 分钟，别以为没保存上。
   ★ 封 IPv6 建议封整段（/64）—— 单个地址换个后缀就绕开了。
   ★ 管理员自己的会话会被后端放行；但「强制」勾选仍然要慎用（换浏览器就进不来了）。 */
function ipbFmt(ms){
  const n=Number(ms)||0;
  if(!n) return '—';
  return new Date(n).toLocaleString('zh-CN',{hour12:false});
}
/* 侧栏高亮 + 切面板：从访客记录 / 活跃 IP 跳过来时用，避免左侧选中项对不上 */
function ipbSwitch(m){
  document.querySelectorAll('#navs [data-m]').forEach(function(x){ x.classList.toggle('on', x.dataset.m===m); });
  nav(m);
}
function ipbanView(){
  if(!window._ib) window._ib={ip:'',reason:''};
  const s=window._ib;
  panel('<h3 class="text-lg font-semibold mb-1">IP 封禁</h3>'+
    '<div class="text-xs mb-4" style="color:var(--dim)">命中即整站拦截（页面 / 接口 / 静态资源）· 管理员登录状态自动放行 · 保存后最多 1 分钟生效（KV 边缘缓存）</div>'+
    '<div class="list-item col mb-5">'+
      '<div class="field"><label>IP / 网段</label><input id="ib-ip" class="input" placeholder="1.2.3.4 或 1.2.3.0/24 或 2001:db8::/64" value="'+esc(s.ip||'')+'" onkeydown="if(event.key===\'Enter\')ipbBan()"></div>'+
      '<div class="grid gap-2" style="grid-template-columns:1fr 1fr">'+
        '<div class="field"><label>原因（选填，会显示在被拦页面上）</label><input id="ib-reason" class="input" maxlength="120" value="'+esc(s.reason||'')+'" placeholder="例如：刷评论 / 恶意扫描"></div>'+
        '<div class="field"><label>时长</label><select id="ib-days" class="input"><option value="0">永久</option><option value="1">1 天</option><option value="7">7 天</option><option value="30">30 天</option></select></div>'+
      '</div>'+
      '<label class="flex items-center gap-2 text-xs" style="color:var(--dim)"><input id="ib-force" type="checkbox"> 强制（允许连自己当前的 IP 一起封，慎用）</label>'+
      '<div class="row-actions"><span id="ib-msg" class="text-sm" style="color:var(--dim)"></span><button class="btn btn-danger" onclick="ipbBan()">封禁此 IP</button></div>'+
    '</div>'+
    '<div class="flex items-center justify-between mb-2"><h4 class="text-sm font-semibold">已封禁</h4><button class="btn btn-ghost" style="padding:5px 10px;font-size:12px" onclick="ipbLoad()">刷新</button></div>'+
    '<div id="ib-sum" class="text-[11px] font-mono mb-3" style="color:var(--dim)">加载中…</div>'+
    '<div id="ib-list"></div>'+
    '<h4 class="text-sm font-semibold mt-6 mb-1">最近 7 天最活跃 IP（前 20）</h4>'+
    '<div class="text-[11px] mb-3" style="color:var(--dim)">按访问次数排序，用来快速找异常来源</div>'+
    '<div id="ib-active"></div>');
  ipbLoad();
}
/* 面板内的乐观状态：KV 是最终一致，刚封/刚解封时立刻回查可能还是旧清单。
   这里把「刚写进去的」「刚删掉的」记在当前页面会话里，跟服务端结果合并显示；
   服务端追上以后按 rule 去重，不会重复。 */
function ipbViewState(){
  if(!window._ibSeen) window._ibSeen={bans:[],removed:{}};
  return window._ibSeen;
}
async function ipbLoad(){
  const box=document.getElementById('ib-list'); if(!box) return;
  box.innerHTML='<div class="text-sm" style="color:var(--dim)">加载中…</div>';
  let d;
  try{
    const r=await fetch(API+'?action=ipbans',{headers:{'Authorization':'Bearer '+token}});
    d=await r.json();
  }catch(e){
    box.innerHTML='<div class="text-sm text-red-400">读取失败：'+esc(e.message||e)+'</div>';
    return;
  }
  if(d.error){ box.innerHTML='<div class="text-sm text-red-400">'+esc(d.error)+'</div>'; return; }

  window._ibList=d.list||[];
  /* 合并本地乐观状态（见 ipbViewState 的注释） */
  const st=ipbViewState();
  st.bans.forEach(function(b){
    if(st.removed[b.rule]) return;
    if(!window._ibList.some(function(x){ return x.rule===b.rule; })) window._ibList.push(b);
  });
  window._ibList=window._ibList.filter(function(x){ return !st.removed[x.rule]; });
  window._ibList.sort(function(a,b){ return (Number(b.at)||0)-(Number(a.at)||0); });
  const sum=document.getElementById('ib-sum');
  if(sum) sum.textContent='已封禁 '+window._ibList.length+' 条'+(d.me?(' · 当前管理端 IP '+d.me):'');

  box.innerHTML=window._ibList.length? window._ibList.map(function(b){
    const until=Number(b.until)||0;
    return '<div class="list-item col">'+
      '<div class="flex justify-between items-center gap-3"><span class="text-sm font-mono truncate">'+esc(b.rule||b.ip)+'</span>'+
        '<span class="tag" style="'+(until?'':'color:#ef4444')+'">'+(until?('到 '+ipbFmt(until)):'永久')+'</span></div>'+
      '<div class="flex justify-between text-[11px] font-mono gap-3" style="color:var(--dim)"><span class="truncate">'+esc(b.reason||'（未填原因）')+'</span><span class="flex-shrink-0">'+ipbFmt(b.at)+'</span></div>'+
      '<div class="row-actions">'+
        '<button class="btn btn-ghost" onclick="ipbVisit(\''+jq(b.rule||b.ip)+'\')">查访问记录</button>'+
        '<button class="btn btn-ghost" style="color:#10b981" onclick="ipbUnban(\''+jq(b.rule||b.ip)+'\')">解封</button>'+
      '</div></div>';
  }).join('') : '<div class="list-item text-sm" style="color:var(--dim)">当前没有封禁记录</div>';

  const act=document.getElementById('ib-active');
  if(!act) return;
  const rows=d.active||[];
  act.innerHTML=rows.length? rows.map(function(v){
    return '<div class="list-item">'+
      '<div class="min-w-0"><div class="text-sm font-mono truncate">'+esc(v.ip)+'</div>'+
      '<div class="text-[11px] font-mono" style="color:var(--dim)">'+esc(v.cc||'?')+' · '+Number(v.cnt||0)+' 次 · 最近 '+ipbFmt(v.last)+'</div></div>'+
      '<div class="flex gap-2 flex-shrink-0">'+
        '<button class="btn btn-ghost" style="padding:5px 10px;font-size:12px" onclick="ipbPrefill(\''+jq(v.ip)+'\')">填入</button>'+
        '<button class="btn btn-danger" style="padding:5px 10px;font-size:12px" onclick="ipbPrefill(\''+jq(v.ip)+'\',1)">封禁</button>'+
      '</div></div>';
  }).join('') : '<div class="list-item text-sm" style="color:var(--dim)">没有访问数据</div>';
}
function ipbPrefill(ip, focus){
  const el=document.getElementById('ib-ip');
  if(el) el.value=ip||'';
  window._ib={ip:ip||'',reason:(window._ib&&window._ib.reason)||''};
  if(!focus) return;
  const rs=document.getElementById('ib-reason');
  if(rs){
    try{ rs.scrollIntoView({block:'center',behavior:'smooth'}); }catch(e){}
    rs.focus();
  }
}
/* 访客记录里点「封禁」：只把 IP 带进面板，不直接提交（避免误点） */
function ipbQuick(ip){
  window._ib={ip:ip||'',reason:''};
  ipbSwitch('ipban');
}
/* 已封禁条目点「查访问记录」：带 IP 跳到访客记录 */
function ipbVisit(ip){
  window._vs={page:1,size:50,q:ip||'',cc:'',path:'',from:'',to:'',hideAdmin:true};
  ipbSwitch('visits');
}

async function ipbBan(){
  const msg=document.getElementById('ib-msg');
  const g=function(id){ const el=document.getElementById(id); return el?el.value:''; };
  const forceEl=document.getElementById('ib-force');
  const ip=String(g('ib-ip')||'').trim();
  if(!ip){ if(msg){ msg.style.color='#f87171'; msg.textContent='请填写 IP 或网段'; } return; }
  if(!confirm('确定封禁 '+ip+' ？\n封禁后该 IP 打开本站会直接看到 403 页面（保存后最多 1 分钟生效）。')) return;
  if(msg){ msg.style.color='var(--dim)'; msg.textContent='提交中…'; }
  try{
    const r=await fetch(API+'?action=ipban',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({ip:ip,reason:g('ib-reason'),days:parseInt(g('ib-days'),10)||0,force:forceEl?forceEl.checked:false})});
    const d=await r.json();
    if(d.ok){
      if(msg){ msg.style.color='#10b981'; msg.textContent='已封禁 '+((d.ban&&d.ban.ip)||ip); }
      const st=ipbViewState();
      if(d.ban){
        st.bans=st.bans.filter(function(x){ return x.rule!==d.ban.rule; }).concat([d.ban]);
        delete st.removed[d.ban.rule];
      }
      window._ib={ip:'',reason:''};
      const ipEl=document.getElementById('ib-ip'); if(ipEl) ipEl.value='';
      const rsEl=document.getElementById('ib-reason'); if(rsEl) rsEl.value='';
      const fEl=document.getElementById('ib-force'); if(fEl) fEl.checked=false;
      ipbLoad();
    }else if(msg){ msg.style.color='#f87171'; msg.textContent=d.error||'封禁失败'; }
  }catch(e){ if(msg){ msg.style.color='#f87171'; msg.textContent='请求失败'; } }
}
async function ipbUnban(rule){
  if(!confirm('解除对 '+rule+' 的封禁？\n（同样有最多 1 分钟延迟）')) return;
  try{
    const r=await fetch(API+'?action=ipunban',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({ip:rule})});
    const d=await r.json();
    if(d.ok){
      const st=ipbViewState();
      st.removed[rule]=true;
      st.bans=st.bans.filter(function(x){ return x.rule!==rule; });
      ipbLoad();
    } else alert(d.error||'解封失败');
  }catch(e){ alert('请求失败'); }
}

(async function init(){ if(await check()) showMain(); })();
