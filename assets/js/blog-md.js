/* ===== Markdown ⇄ HTML ===== */
var markdownToHtml = (function () {
  function escM(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function inline(s) {
    var t = escM(s);
    t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
    t = t.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return t;
  }
  /* ---- 网易云播放器条：直接产出最终 HTML ----
     ★ 为什么在这里就转，而不是等文章页的 article-media.js 再转：
       这里产出的是「真实 iframe」，保存进 D1 的就是成品；
       不依赖前端脚本的执行时机，富文本⇄文本来回切也不会丢。 */
  var M163_TYPE = { song: 2, album: 1, playlist: 0, djradio: 3, program: 4 };
  var M163_CN   = { '单曲': 2, '歌曲': 2, '专辑': 1, '歌单': 0, '电台': 3, '节目': 4 };
  function m163Code(v) {
    var s = String(v || '').trim();
    if (/^\d+$/.test(s)) return Number(s);
    var c = M163_TYPE[s.toLowerCase()];
    if (c == null) c = M163_CN[s];
    return c == null ? 2 : c;
  }
  function m163Html(raw) {
    var s = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/&amp;/gi, '&').trim();
    if (!s) return '';
    var type = 2, id = '';
    var fm = s.match(/<iframe[^>]*\ssrc\s*=\s*["']?([^"'\s>]+)/i);
    var u = fm ? fm[1] : (s.match(/^https?:\/\/[^\s"'<>|]+/i) || [''])[0];
    if (u && /music\.163\.com/i.test(u)) {
      var mi = u.match(/[?&]id=(\d+)/);
      var mt = u.match(/[?&]type=(\d+)/);
      var mk = u.match(/(?:[?&#/])(song|album|playlist|djradio|program)/i);
      if (mi) { type = mt ? Number(mt[1]) : (mk ? m163Code(mk[1]) : 2); id = mi[1]; }
      else {
        var mp = u.match(/\/(song|album|playlist|djradio|program)\/(\d{3,})/i);
        if (!mp) return '';
        type = m163Code(mp[1]); id = mp[2];
      }
    } else {
      var pm = s.match(/^([^\s:：]{1,8})\s*[:：]\s*(\d{3,})$/);
      if (pm) { type = m163Code(pm[1]); id = pm[2]; }
      else if (/^\d{3,}$/.test(s)) { id = s; }
      else return '';
    }
    return '<div class="embed m163" style="position:relative;aspect-ratio:auto;height:86px;overflow:hidden;margin:1.7rem 0">'
         + '<iframe src="https://music.163.com/outchain/player?type=' + type + '&amp;id=' + id + '&amp;auto=0&amp;height=66"'
         + ' style="position:absolute;inset:0;width:100%;height:100%;border:0;display:block"></iframe></div>';
  }
  /* ===== 表格：表头行 + 分隔行（|---|---|）→ <table> =====
     ★ 以前没有这段：正文里的 markdown 表格会被当成普通文字，
       整行原样显示成「| 姓名 | 年龄 | / |---|---|」。 */
  function splitCells(l) {
    var c = String(l).trim().split('|');
    if (c.length && !c[0].trim()) c.shift();
    if (c.length && !c[c.length - 1].trim()) c.pop();
    return c.map(function (x) { return x.trim(); });
  }
  function isSepRow(l) {
    return /^[\s:|-]+$/.test(String(l).trim()) && /-{2,}/.test(String(l));
  }
  /* 表头行 + 分隔行，且列数必须一致 —— 不然「a | b」后面跟一行「----」
     会被误当成表格，把用户想要的分隔线吃掉。 */
  function isTableRow(l, next) {
    return String(l).indexOf('|') >= 0 && isSepRow(next)
        && splitCells(l).length === splitCells(next).length;
  }
  function alignOf(sep) {
    var s = String(sep || '').trim();
    if (/^:-+:$/.test(s)) return 'center';
    if (/^:-+$/.test(s)) return 'left';
    if (/^-+:$/.test(s)) return 'right';
    return '';
  }
  var MDTD = 'border:1px solid currentColor;padding:6px 10px';
  function tableView(rows) {
    var head = splitCells(rows[0]), sep = splitCells(rows[1] || '');
    var h = '<div style="overflow-x:auto;margin:1.2rem 0"><table style="border-collapse:collapse;width:100%;font-size:.94em"><thead><tr>';
    for (var i = 0; i < head.length; i++) {
      var al = alignOf(sep[i]);
      h += '<th style="' + MDTD + ';font-weight:700;background:rgba(59,130,246,.08)' + (al ? ';text-align:' + al : '') + '">' + inline(head[i]) + '</th>';
    }
    h += '</tr></thead><tbody>';
    for (var r = 2; r < rows.length; r++) {
      var cs = splitCells(rows[r]);
      if (!cs.length || (cs.length === 1 && !cs[0])) continue;
      h += '<tr>';
      for (var j = 0; j < head.length; j++) {
        var a2 = alignOf(sep[j]);
        h += '<td style="' + MDTD + (a2 ? ';text-align:' + a2 : '') + '">' + inline(cs[j] || '') + '</td>';
      }
      h += '</tr>';
    }
    return h + '</tbody></table></div>';
  }

  return function (md) {
    if (!md) return '';
    var lines = String(md).split(/\r?\n/);
    var out = [], ulOpen = false, olOpen = false;
    function closeLists() {
      if (ulOpen) { out.push('</ul>'); ulOpen = false; }
      if (olOpen) { out.push('</ol>'); olOpen = false; }
    }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      /* ===== 媒体行 =====
         ★ 短写法 i: / v: / a: / l: 与旧写法「图: / 视频: / 音乐: / live:」都认。
         ★ live 行**故意留在 <p> 里当纯文本**：wangEditor 会把 <figure> 拆成
           「图: + 视频: + LIVE + 悬停播放实况」，一保存结构就散了（用户反馈过）。
           文章页交给 article-live.js 扫文本行渲染组件。 */
      /* ===== 堆叠照片 =====
         ★ 和 live 行同一个道理：只输出 <p>s: …</p> 纯文本，
           组件由文章页的 article-stack.js 组装（提前造 DOM 会被 wangEditor 拆散）。
         要求至少有一个「|」且首段确实是 URL，免得把普通句子当成图集。 */
      var sm = line.match(/^(?:s|stk|stack|堆叠|相册|图集)[:：]\s*(.+)$/i);
      if (sm && /^(?:https?:\/\/|\/)\S*\s*[|｜]/.test(sm[1].trim())) {
        closeLists(); out.push('<p>s: ' + escM(sm[1].trim()) + '</p>'); continue;
      }
      var lm = line.match(/^(?:l|lp|live|lives|实况)[:：]\s*((?:https?:\/\/|\/)\S+)\s*[|｜]\s*((?:https?:\/\/|\/)\S+)\s*$/i);
      if (lm) { closeLists(); out.push('<p>l: ' + escM(lm[1]) + ' | ' + escM(lm[2]) + '</p>'); continue; }
      var im = line.match(/^(?:i|图)[:：]\s*((?:https?:\/\/|\/)\S.*)$/);
      if (im) { closeLists(); out.push('<figure><img src="' + escM(im[1].trim()) + '" alt="" loading="lazy" style="max-width:100%;border-radius:12px"></figure>'); continue; }
      var vm = line.match(/^(?:v|视频|影片|video)[:：]\s*((?:https?:\/\/|\/)\S.*)$/i);
      if (vm) {
        /* 行尾写 ` #mv` = 这个视频要在歌曲全屏里当 MV；不写就只是正文里的独立视频 */
        var vMv = /\s#mv\s*$/i.test(vm[1]);
        var vSrc = vm[1].replace(/\s#mv\s*$/i, '').trim();
        closeLists();
        out.push('<figure' + (vMv ? ' data-mv="1"' : '') + '><video src="' + escM(vSrc) + '" controls playsinline style="max-width:100%;border-radius:12px;background:#000"></video></figure>');
        continue;
      }
      var am = line.match(/^(?:a|音乐|audio)[:：]\s*((?:https?:\/\/|\/)\S.*)$/i);
      if (am) { closeLists(); out.push('<figure><audio src="' + escM(am[1].trim()) + '" controls preload="metadata" style="width:100%"></audio></figure>'); continue; }
      var bm = line.match(/^bili(?:bili)?:\s*(BV[a-zA-Z0-9]+|av\d+)/i);
      if (bm) {
        closeLists();
        var id = bm[1], isBvid = /^BV/i.test(id);
        var q = isBvid ? 'bvid=' + id : 'aid=' + id.replace(/^av/i, '');
        /* 行尾 ` #mv` = 这个 B站视频当全屏 MV；不写就是正文里的独立嵌入（不进全屏） */
        var bMv = /\s#mv\s*$/i.test(line) ? ' data-mv="1"' : '';
        out.push('<div' + bMv + ' style="margin:1.5rem 0"><iframe src="https://player.bilibili.com/player.html?' + q + '&page=1&high_quality=1&danmaku=0&autoplay=0" scrolling="no" frameborder="no" allowfullscreen="true" style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px;display:block;background:#000"></iframe></div>');
        continue;
      }
      /* 网易云：网易云: 186016 / 网易云: 歌单:24381616 / 分享链接 / 官方整段 iframe */
      var nm = line.match(/^(?:网易云音乐|网易云|music163|netease)[:：]\s*(.+)$/i);
      if (nm) {
        closeLists();
        var m163 = m163Html(nm[1]);
        if (m163) { out.push(m163); continue; }
      }
      /* 表格：本行含 | 且下一行是分隔行（|---|---|） */
      if (i + 1 < lines.length && isTableRow(line, lines[i + 1])) {
        closeLists();
        var rows = [line]; i++;
        while (i < lines.length && lines[i].indexOf('|') >= 0) { rows.push(lines[i]); i++; }
        i--;                     /* 多走了一行，交还给外层循环 */
        out.push(tableView(rows));
        continue;
      }
      /* 围栏代码块 ```lang ... ``` */
      if (/^\s*```/.test(line)) {
        closeLists();
        var codeBuf = []; i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { codeBuf.push(lines[i]); i++; }
        out.push('<pre><code>' + escM(codeBuf.join('\n')) + '</code></pre>');
        continue;                /* i 指向收尾的 ```，交给外层 i++ 跳过 */
      }
      var h = line.match(/^(#{1,6})\s+(.*)/);
      if (h) { closeLists(); out.push('<h' + h[1].length + '>' + inline(line.slice(h[1].length).trim()) + '</h' + h[1].length + '>'); continue; }
      var qm = line.match(/^>\s?(.*)/);
      if (qm) { closeLists(); out.push('<blockquote>' + inline(qm[1]) + '</blockquote>'); continue; }
      var om = line.match(/^\d+[.、]\s+(.*)/);
      if (om) { if (!olOpen) { out.push('<ol>'); olOpen = true; } out.push('<li>' + inline(om[1]) + '</li>'); continue; }
      var um = line.match(/^\s*[-*]\s+(.*)/);
      if (um) { if (!ulOpen) { out.push('<ul>'); ulOpen = true; } out.push('<li>' + inline(um[1]) + '</li>'); continue; }
      if (/^\s*[-*_]{3,}\s*$/.test(line.trim())) { closeLists(); out.push('<hr>'); continue; }
      if (/^\s*$/.test(line)) { closeLists(); out.push('<p><br></p>'); continue; }
      closeLists();
      out.push('<p>' + inline(line) + '</p>');
    }
    closeLists();
    return out.join('');
  };
})();

var htmlToMarkdown = (function () {
  var lines = [];

  function inlineMarkdown(node) {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType === 1) {
      var tag = node.tagName.toLowerCase();
      var inner = '';
      for (var i = 0; i < node.childNodes.length; i++) inner += inlineMarkdown(node.childNodes[i]);
      if (tag === 'strong' || tag === 'b') return '**' + inner + '**';
      if (tag === 'em' || tag === 'i') return '*' + inner + '*';
      if (tag === 'code') return '`' + inner + '`';
      if (tag === 'del') return '~~' + inner + '~~';
      if (tag === 'a') {
        var href = String(node.getAttribute('href') || '');
        /* 富文本会把裸 URL 自动包成 <a href="URL">URL</a>；
           这类链接原样吐回 URL，别变成 [URL](URL)（否则 live / 视频行会认不出来） */
        if (href && inner.trim() === href) return href;
        return '[' + inner + '](' + href + ')';
      }
      if (tag === 'br') return '\n';
      return inner;
    }
    return '';
  }

  /* ---------- 实况照片组件 → 一行 live 语法 ----------
     ★ 文章页上的实况图是 <figure class="lp"><img><video><span.lp-tag>LIVE</span><span.lp-hint>…</span></figure>。
       用户把渲染好的图复制进编辑器、或旧版本存过这种结构时，以前的 htmlToMarkdown 会把它拆成
       「图: / 视频: / LIVE / 悬停播放实况」好几行 —— 保存后结构就散了（用户反馈「live 图编辑时散架」）。
       现在只要容器里同时有 img + video，就折回一行 `l: 图片 | 视频`，装饰文字丢掉。 */
  function liveLine(el) {
    if (!el || !el.querySelector) return '';
    var im = el.querySelector('img'), vd = el.querySelector('video');
    if (!im || !vd) return '';
    var iu = String(im.getAttribute('src') || '').trim();
    var vu = String(vd.getAttribute('src') || '').trim();
    if (!iu || !vu) return '';
    var cls = String(el.className || '');
    var tagged = /(^|\s)lp(\s|$)/.test(cls) || !!el.querySelector('.lp-tag, .lp-hint');
    if (!tagged) {
      /* 兜底：容器里只剩「LIVE / 悬停播放实况」这类装饰文字时，也当成实况组件 */
      var txt = String(el.textContent || '').replace(/\s+/g, '');
      if (/^(?:LIVE)?(?:长按|悬停|点击|轻点|按下)?播放实况$/i.test(txt) || /^LIVE$/i.test(txt)) tagged = true;
    }
    return tagged ? 'l: ' + iu + ' | ' + vu : '';
  }
  var LIVE_NOISE = /^(?:LIVE)?(?:长按|悬停|点击|轻点|按下)?播放实况$|^LIVE$/i;
  function isLiveNoise(s) {
    return LIVE_NOISE.test(String(s == null ? '' : s).replace(/\s+/g, ''));
  }

  /* ---------- 堆叠照片组件 → 一行 s: 语法 ----------
     <div class="stk"><div class="stk-deck" data-items="…">…</div>…</div>
     数据在 data-items（encodeURIComponent(JSON)）里，不靠从 DOM 反推图片顺序。 */
  function stackLine(el) {
    if (!el || !el.getAttribute) return '';
    if (!/(^|\s)stk(\s|$)/.test(String(el.className || ''))) return '';
    var deck = el.querySelector('.stk-deck') || el;
    var items;
    try { items = JSON.parse(decodeURIComponent(deck.getAttribute('data-items') || '')); }
    catch (e) { return ''; }
    if (!items || !items.length) return '';
    var parts = [];
    for (var i = 0; i < items.length; i++) {
      var img = String(items[i].img || '').trim();
      var vid = String(items[i].vid || '').trim();
      if (!img && !vid) continue;
      parts.push(vid ? (img ? img + '~' + vid : vid) : img);
    }
    return parts.length ? 's: ' + parts.join(' | ') : '';
  }

  /* 兜底：已经被拆平的 live（i: / v: 中间夹着 LIVE、悬停提示）重新拼回一行 */
  function mergeFlatLive(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var im = String(list[i]).trim().match(/^i[:：]\s*(\S+)$/);
      if (!im) { out.push(list[i]); continue; }
      var j = i + 1, noise = 0;
      while (j < list.length && isLiveNoise(list[j])) { j++; noise++; }
      var v1 = (j < list.length) ? String(list[j]).trim().match(/^v[:：]\s*(\S+)$/) : null;
      if (v1 && noise) {
        out.push('l: ' + im[1] + ' | ' + v1[1]);
        i = j;
        while (i + 1 < list.length && isLiveNoise(list[i + 1])) i++;
        continue;
      }
      /* 另一种顺序：i: / v: / LIVE / 悬停播放实况（wangEditor 拆 figure 时常见） */
      if (!noise && i + 1 < list.length) {
        var v2 = String(list[i + 1]).trim().match(/^v[:：]\s*(\S+)$/);
        if (v2) {
          var k = i + 2, n2 = 0;
          while (k < list.length && isLiveNoise(list[k])) { k++; n2++; }
          if (n2) { out.push('l: ' + im[1] + ' | ' + v2[1]); i = k - 1; continue; }
        }
      }
      out.push(list[i]);
    }
    return out;
  }

  /* ===== iframe → 一行 Markdown 语法 =====
     ★ 以前的版本在「富文本 → 文本」时会把整段 <iframe> 直接丢掉（inlineMarkdown 对它返回空串），
       所以富文本里粘进来的网易云 / B 站 / 网页嵌入一切模式就消失了。这里补上。 */
  function iframeLine(el) {
    var src = String(el.getAttribute('src') || '').trim();
    if (!src) return '';
    if (/music\.163\.com\/outchain/i.test(src)) {
      var id = (src.match(/[?&]id=(\d+)/) || [])[1];
      if (id) {
        var t = (src.match(/[?&]type=(\d+)/) || [])[1];
        var code = t ? Number(t) : 2;
        return '网易云: ' + (code === 2 ? id : code + ':' + id);
      }
    }
    var b = src.match(/[?&]bvid=([^&]+)/i), a = src.match(/[?&]aid=([^&]+)/i);
    var mv = (el.closest && el.closest('[data-mv]')) ? ' #mv' : '';   /* 反向：带 data-mv 的还原标记 */
    if (b) return 'bili: ' + b[1] + mv;
    if (a) return 'bili: av' + a[1] + mv;
    return 'iframe: ' + src;      /* 其它网页嵌入：保留，别再丢 */
  }

  /* ===== <table> → markdown 表格 =====
     ★ 以前没有这段：富文本里的表格切到「文本模式」会被 walk 整块丢掉。
     现在还原成标准 markdown，来回切换不丢内容。 */
  function tableToMd(el) {
    var trs = [], list = el.getElementsByTagName('tr');
    for (var i = 0; i < list.length; i++) trs.push(list[i]);
    if (!trs.length) return '';
    function rowCells(tr) {
      var cs = [], kids = tr.children, j;
      for (j = 0; j < kids.length; j++) {
        cs.push(String(inlineMarkdown(kids[j])).replace(/\s*\n\s*/g, ' ').trim());
      }
      return cs;
    }
    var head = rowCells(trs[0]), out = [];
    out.push('| ' + head.join(' | ') + ' |');
    out.push('| ' + head.map(function () { return '---'; }).join(' | ') + ' |');
    for (var r = 1; r < trs.length; r++) out.push('| ' + rowCells(trs[r]).join(' | ') + ' |');
    return out.join('\n');
  }

  /* ===== <pre> → ``` 代码块 ===== */
  function codeToMd(el) {
    var t = String(el.textContent || '').replace(/\n+$/, '');
    return t ? '```\n' + t + '\n```' : '';
  }

  function walk(el) {
    for (var i = 0; i < el.childNodes.length; i++) {
      var node = el.childNodes[i];
      if (node.nodeType !== 1) continue;
      var tag = node.tagName.toLowerCase();
      if (tag === 'p' || tag === 'div' || tag === 'span') {
        /* 整块就是堆叠相册时先折回一行 s:（数据在 data-items 里） */
        var skLine = stackLine(node);
        if (skLine) { lines.push(skLine); continue; }
        /* 整块就是实况组件时先折回一行，别把它拆成图 + 视频 */
        var lpLine = liveLine(node);
        if (lpLine) { lines.push(lpLine); continue; }
        var txt = '', buf = '';
        for (var j = 0; j < node.childNodes.length; j++) {
          var cn = node.childNodes[j];
          if (cn.nodeType === 3) { buf += cn.textContent; }
          else if (cn.nodeType === 1) {
            var ct = cn.tagName.toLowerCase();
            /* LIVE 角标 / 悬停提示是实况组件的装饰文字，不是正文 */
            if (/(^|\s)lp-(tag|hint)(\s|$)/.test(String(cn.className || ''))) continue;
            if (ct === 'img') { var s = cn.getAttribute('src'); if (s) { if (buf.trim()) { txt += buf.trim(); buf = ''; } lines.push('i:' + s); } }
            else if (ct === 'video') { var v = cn.getAttribute('src'); if (v) { if (buf.trim()) { txt += buf.trim(); buf = ''; } lines.push('v:' + v + ((cn.closest && cn.closest('[data-mv]')) ? ' #mv' : '')); } }
            else if (ct === 'audio') { var a = cn.getAttribute('src'); if (a) { if (buf.trim()) { txt += buf.trim(); buf = ''; } lines.push('a:' + a); } }
            else if (ct === 'iframe') { var ifr = iframeLine(cn); if (ifr) { if (buf.trim()) { txt += buf.trim(); buf = ''; } lines.push(ifr); } }
            else if (ct === 'table') {
              var tmd = tableToMd(cn);
              if (buf.trim()) { txt += buf.trim(); buf = ''; }
              if (txt.trim()) { lines.push(txt.trim()); txt = ''; }
              if (tmd) lines.push(tmd);
            }
            else if (ct === 'hr') { if (buf.trim()) { txt += buf.trim(); buf = ''; } lines.push('---'); }
            else if (ct === 'pre') {
              var pcd = codeToMd(cn);
              if (buf.trim()) { txt += buf.trim(); buf = ''; }
              if (txt.trim()) { lines.push(txt.trim()); txt = ''; }
              if (pcd) lines.push(pcd);
            }
            else { buf += inlineMarkdown(cn); }
          }
        }
        if (buf.trim()) txt += buf.trim();
        if (txt.trim()) lines.push(txt.trim());
      }
      else if (tag === 'figure') {
        /* figure.lp（文章页的实况组件）→ 一行 live；普通 figure 继续往下走 */
        var figLp = liveLine(node);
        if (figLp) lines.push(figLp);
        else walk(node);
      }
      else if (tag === 'img') { var src = node.getAttribute('src'); if (src) lines.push('i:' + src); }
      else if (tag === 'video') { var vsrc = node.getAttribute('src'); if (vsrc) lines.push('v:' + vsrc + ((node.closest && node.closest('[data-mv]')) ? ' #mv' : '')); }
      else if (tag === 'audio') { var asrc = node.getAttribute('src'); if (asrc) lines.push('a:' + asrc); }
      else if (tag === 'iframe') { var iline = iframeLine(node); if (iline) lines.push(iline); }
      else if (tag === 'table') { var tmd0 = tableToMd(node); if (tmd0) lines.push(tmd0); }
      /* h1~h6 统一处理：以前只认 h1~h3，h4~h6 的整段文字会在切换模式时被丢掉 */
      else if (/^h[1-6]$/.test(tag)) lines.push(new Array(Number(tag.slice(1)) + 1).join('#') + ' ' + inlineMarkdown(node).trim());
      /* 代码块：以前没有这条，<pre> 里的代码切回文本模式会整块消失 */
      else if (tag === 'pre') { var pcode = codeToMd(node); if (pcode) lines.push(pcode); }
      /* 分隔线：以前没有这条，<hr> 切回文本模式会整块消失 */
      else if (tag === 'hr') lines.push('---');
      else if (tag === 'li') lines.push('- ' + inlineMarkdown(node).trim());
      else if (tag === 'blockquote') lines.push('> ' + inlineMarkdown(node).trim());
      else { walk(node); }
    }
  }

  return function (html) {
    if (!html) return '';
    var el = document.createElement('div');
    el.innerHTML = html;
    lines = [];
    walk(el);
    return mergeFlatLive(lines).join('\n').replace(/\n{3,}/g, '\n\n');
  };
})();
