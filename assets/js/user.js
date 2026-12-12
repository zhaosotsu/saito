/* /assets/js/user.js —— 用户主页 */
(function () {
  'use strict';

  var qs = new URLSearchParams(location.search);
  var uid  = qs.get('uid')  || '';
  var nick = qs.get('nick') || '';
  var root = document.getElementById('u-root');

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  /* ===== 评论正文的 markdown（规则跟文章页评论区 comments.js 保持一致）=====
     ★ 以前这里只写 esc(c.content)，所以管道表格 / *** / ** 加粗 / 代码块
       在用户主页的评论列表里会原样显示。 */
  function mdInline(s) {
    var t = esc(s);
    t = t.replace(/\*\*\*([\s\S]+?)\*\*\*/g, '<strong><em>$1</em></strong>');
    t = t.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    t = t.replace(/`([^`]+)`/g, '<code style="background:rgba(127,127,127,.15);padding:1px 5px;border-radius:4px">$1</code>');
    t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (m0, m1, m2) {
      var u = String(m2).trim();
      /* ★ 2026-10-30 安全修复：黑名单 → 白名单（跟 comments.js 同一套）。
         `java\tscript:` 这类写法浏览器解析时会去掉 tab，黑名单挡不住。 */
      if (!/^(?:https?:\/\/|\/(?!\/)|#|mailto:)/i.test(u)) u = '#';
      return '<a href="' + u.replace(/"/g, '%22') + '" target="_blank" rel="noopener noreferrer" class="text-blue-500 hover:underline">' + m1 + '</a>';
    });
    t = t.replace(/\*\*/g, '');
    return t;
  }
  function mdCells(l) {
    var c = String(l).trim().split('|');
    if (c.length && !c[0].trim()) c.shift();
    if (c.length && !c[c.length - 1].trim()) c.pop();
    return c.map(function (x) { return x.trim(); });
  }
  function mdIsSep(l) { return /^[\s:|-]+$/.test(String(l).trim()) && /-{2,}/.test(String(l)); }
  /* 列数必须和分隔行一致，免得「a | b」+「----」被误判成表格 */
  function mdIsTableRow(l, next) {
    return String(l).indexOf('|') >= 0 && mdIsSep(next) && mdCells(l).length === mdCells(next).length;
  }
  var MD_TD = 'border:1px solid currentColor;padding:5px 9px';
  function mdText(text) {
    if (!text) return '';
    var lines = String(text).split('\n'), html = '', i = 0;
    while (i < lines.length) {
      var line = lines[i], t = line.trim();
      /* 表格：本行含 | 且下一行是分隔行（|---|---|） */
      if (i + 1 < lines.length && mdIsTableRow(line, lines[i + 1])) {
        var tbl = [line]; i++;
        while (i < lines.length && lines[i].indexOf('|') >= 0) { tbl.push(lines[i]); i++; }
        var head = mdCells(tbl[0]);
        html += '<div style="overflow-x:auto;margin:8px 0"><table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>';
        head.forEach(function (x) { html += '<th style="' + MD_TD + ';font-weight:700;background:rgba(59,130,246,.08);text-align:left">' + mdInline(x) + '</th>'; });
        html += '</tr></thead><tbody>';
        for (var k = 2; k < tbl.length; k++) {
          html += '<tr>';
          mdCells(tbl[k]).forEach(function (x) { html += '<td style="' + MD_TD + '">' + mdInline(x) + '</td>'; });
          html += '</tr>';
        }
        html += '</tbody></table></div>';
        continue;
      }
      /* 围栏代码块 ```lang ... ``` */
      if (/^\s*```/.test(t)) {
        var cbuf = []; i++;
        while (i < lines.length && !/^\s*```+\s*$/.test(lines[i])) { cbuf.push(lines[i]); i++; }
        html += '<pre style="background:rgba(127,127,127,.12);border-radius:8px;padding:9px 11px;margin:8px 0;overflow-x:auto;font-size:12px;line-height:1.65"><code>' + esc(cbuf.join('\n').replace(/\r/g, '')) + '</code></pre>';
        i++;
        continue;
      }
      var hm = t.match(/^(#{1,6})\s+(.*)$/);
      if (hm) { html += '<div style="font-weight:700;margin:8px 0 4px">' + mdInline(hm[2]) + '</div>'; i++; continue; }
      var qm = t.match(/^>\s?(.*)$/);
      if (qm) { html += '<blockquote style="border-left:3px solid rgba(59,130,246,.4);padding-left:10px;margin:8px 0">' + mdInline(qm[1]) + '</blockquote>'; i++; continue; }
      var um = t.match(/^[-*]\s+(.*)$/);
      if (um) { html += '<div style="margin:3px 0 3px 12px">• ' + mdInline(um[1]) + '</div>'; i++; continue; }
      var om = t.match(/^\d+[.、]\s+(.*)$/);
      if (om) { html += '<div style="margin:3px 0 3px 12px">' + t + '</div>'; i++; continue; }
      if (/^[-*_]{3,}$/.test(t)) { html += '<hr style="border:none;border-top:1px solid currentColor;margin:10px 0">'; i++; continue; }
      html += mdInline(line) + '<br>';
      i++;
    }
    return html;
  }

  function fmtDate(t) {
    /* ★ 2026-11-11：0 / 无效值一律「未知」。
       以前 firstLogin=0 会被 new Date(0) 渲染成 1970-01-01；
       现在后端拿不到加入时间（连文章日期都没有）就回 0。 */
    var n = Number(t);
    if (!n && !isNaN(n)) return '未知';
    var d = new Date(Number(t) || t);
    if (isNaN(d.getTime())) return '未知';
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function fmtTime(t) {
    var d = new Date(String(t).replace(' ', 'T'));
    if (isNaN(d.getTime())) d = new Date(Number(t) || 0);
    if (isNaN(d.getTime())) return String(t || '');
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function avatarOf(p) {
    return p.avatar || ('https://api.dicebear.com/9.x/notionists/svg?seed=' + encodeURIComponent(p.nick || 'x'));
  }

  /* ===== 骨架屏（等接口时先铺版式，别只留一行「加载中」） ===== */
  function skeleton() {
    root.innerHTML =
      '<section class="u-hero">' +
        '<div class="u-sk" style="height:156px;border-radius:0"></div>' +
        '<div class="u-hero-in">' +
          '<div class="u-hero-row">' +
            '<div class="u-sk" style="width:84px;height:84px;border-radius:50%;margin-top:-42px"></div>' +
            '<div class="u-sk" style="width:96px;height:34px;margin-top:12px"></div>' +
          '</div>' +
          '<div class="u-sk" style="width:150px;height:22px;margin-top:12px"></div>' +
          '<div class="u-sk" style="width:72%;height:13px;margin-top:12px"></div>' +
          '<div class="u-sk" style="width:210px;height:20px;margin-top:20px"></div>' +
          '<div class="u-sk" style="width:240px;height:6px;margin-top:16px"></div>' +
        '</div>' +
      '</section>' +
      '<div class="u-sk" style="width:140px;height:16px;margin:0 0 18px"></div>' +
      '<div class="u-sk" style="height:74px;margin-bottom:10px"></div>' +
      '<div class="u-sk" style="height:74px;margin-bottom:10px"></div>' +
      '<div class="u-sk" style="height:74px"></div>';
  }

  /* ===== 错误卡：网络抖动不用整页刷新，点「重试」重拉一次 ===== */
  function fail(msg, retry) {
    root.innerHTML =
      '<div class="rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 py-16 px-6 text-center">' +
        '<p class="text-xs font-mono text-gray-400 dark:text-gray-600 m-0">' + esc(msg) + '</p>' +
        (retry
          ? '<button type="button" class="u-more mt-5" data-retry="1" style="max-width:220px;margin-left:auto;margin-right:auto">重试</button>'
          : '') +
      '</div>';
  }

  /* ===== 评论条目 =====
     ★ 2026-11-07：
       · 楼层号 / 文章标题都指向 /blog/<slug>#cid-<id>，博客页 comments.js 会给
         .cmt / .cmt-sub 加同名 id 并高亮，实现「跳回原文楼层」。
       · 正文在接口里截到 400 字，truncated=true 时补一个「…查看全文」。 */
  function blogHref(c) {
    var h = '/blog/' + esc(c.slug);
    if (c.id) h += '#cid-' + encodeURIComponent(String(c.id));
    return h;
  }

  function commentItem(c, i) {
    var href = blogHref(c);
    var html =
      '<div class="u-item p-4 sm:p-5 mb-3 u-anim" style="animation-delay:' + Math.min((i % 20) * 25, 300) + 'ms">' +
        '<div class="flex items-center gap-2 text-[11px] font-mono text-gray-400 dark:text-gray-500 mb-2.5 flex-wrap">' +
          '<a href="' + href + '" class="text-blue-600 dark:text-blue-400 font-bold no-underline hover:underline" title="在原文中查看这条评论">#' + esc(c.floor || '-') + '</a>' +
          '<span>' + fmtTime(c.date) + '</span>';
    if (c.title) {
      html += '<span class="text-gray-300 dark:text-gray-700">·</span>' +
              '<a href="' + href + '" class="text-gray-500 dark:text-gray-400 hover:text-blue-500 no-underline truncate max-w-[200px] transition-colors" title="' + esc(c.title) + '">' + esc(c.title) + '</a>';
    }
    html += '</div>' +
      '<div class="u-cmt-body text-sm leading-relaxed text-gray-700 dark:text-gray-300 break-words">' + mdText(c.content) +
        (c.truncated ? '<a href="' + href + '" class="u-full ml-1">…查看全文 ›</a>' : '') +
      '</div>' +
      (c.reply
        ? '<div class="u-reply-body mt-3.5 pl-3.5 border-l-2 border-blue-500 bg-blue-50/60 dark:bg-blue-900/10 py-2.5 pr-3 rounded-r-lg text-xs text-blue-800 dark:text-blue-200 leading-relaxed">' +
            '<b class="block text-[10px] text-blue-500 mb-1 font-mono tracking-wide">站长回复</b>' + mdText(c.reply) +
          '</div>'
        : '') +
      '<div class="flex items-center gap-4 mt-3.5 text-[11px] font-mono text-gray-400 dark:text-gray-500">' +
        '<span>👍 ' + c.likes + '</span><span>👎 ' + c.dislikes + '</span>' +
        (c.truncated ? '<a href="' + href + '" class="u-full ml-auto no-underline hover:underline">原文 ›</a>' : '') +
      '</div>' +
    '</div>';
    return html;
  }

  function render(d, me) {
    var p = d.profile;
    var next = p.nextExp;
    var pct = 100;
    if (next != null) {
      var span = next - (p.floor || 0);
      pct = span > 0 ? Math.round(((p.exp - (p.floor || 0)) / span) * 100) : 100;
      pct = Math.max(0, Math.min(100, pct));
    }

    var html = '';

    var isMe = !!(me && me.loggedIn && p.uid && String(me.uid || '') === String(p.uid));
    /* 能不能收私信：users 表里有这一行才算（n: 昵称身份多数只是评论聚合，没有收件箱）。
       旧接口没有 inbox 字段时退回老规则（uid 不以 n: 开头）。 */
    var canInbox = (p.inbox === undefined)
      ? !!(p.uid && String(p.uid).indexOf('n:') !== 0)
      : !!p.inbox;

    /* ===== 资料卡（B 站个人空间版式：封面 + 圆形头像 + 数据条） ===== */
    var bg = p.bg ? String(p.bg) : '';
    html += '<section class="u-hero u-anim">';
    html +=   '<div class="u-cover"' + (bg ? (' style="background-image:url(&quot;' + esc(bg) + '&quot;)"') : '') + '></div>';
    html +=   '<div class="u-hero-in">';

    html +=     '<div class="u-hero-row">';
    html +=       '<img class="u-ava" src="' + esc(avatarOf(p)) + '" alt="">';
    html +=       '<div class="u-actions">';
    if (isMe) {
      html += '<button type="button" class="u-btn ghost" data-edit="1">编辑资料</button>';
    } else if (p.uid) {
      html += '<button type="button" class="u-btn primary" data-pm="' + esc(p.uid) + '" data-inbox="' + (canInbox ? '1' : '0') + '">发消息</button>';
    }
    html +=       '</div>';
    html +=     '</div>';

    html +=     '<div class="u-name-row">';
    html +=       '<h1 class="u-name">' + esc(p.nick) + '</h1>';
    if (p.verified) html += '<span class="u-vtag">已认证</span>';
    if (p.banned)   html += '<span class="u-btag">已封禁</span>';
    html +=       '<span class="u-lv">Lv.' + p.level + '</span>';
    html +=     '</div>';

    html +=     '<p class="u-bio' + (p.bio ? '' : ' empty') + '">' + (p.bio ? esc(p.bio) : '这个人很懒，什么都没写') + '</p>';

    /* 数据条：B 站是「关注 / 粉丝 / 获赞」，这里是「评论 / 文章 / 获赞」 */
    html +=     '<div class="u-stats">';
    [['评论', p.commentCount], ['文章', p.articleCount], ['获赞', p.likesReceived]].forEach(function (x) {
      html += '<div class="u-stat"><b>' + x[1] + '</b><span>' + x[0] + '</span></div>';
    });
    html +=     '</div>';

    /* 普通访客没有 username，就别显示「@n:昵称」这种内部 uid，只留加入时间 */
    var uname = p.username ? ('@' + esc(p.username) + ' · ') : '';
    html +=     '<div class="u-meta">' + uname + '加入于 ' + fmtDate(p.firstLogin) + '</div>';

    html +=     '<div class="u-exp">';
    html +=       '<div class="u-exp-bar"><i style="width:' + pct + '%"></i></div>';
    html +=       '<span class="u-exp-t">' + (next != null
                     ? ('经验 ' + p.exp + ' · 距 Lv.' + (p.level + 1) + ' 还差 ' + Math.max(0, next - p.exp) + ' 点')
                     : ('经验 ' + p.exp + ' · 已达最高等级')) + '</span>';
    html +=     '</div>';

    html +=   '</div>';
    html += '</section>';

    /* ===== Tab（B 站式下划线） =====
       ★ 2026-11-07：计数用接口给的真实总数（p.commentCount / p.articleCount）。
         以前用 d.comments.length，接口只回最近 120 条，评论多的人这里永远显示 120。 */
    html += '<div class="u-tabs u-anim" style="animation-delay:.12s">';
    html +=   '<button class="u-tab on" data-t="c">评论<em>' + (p.commentCount || 0) + '</em></button>';
    html +=   '<button class="u-tab" data-t="a">文章<em>' + (p.articleCount || 0) + '</em></button>';
    html += '</div>';

    html += '<div id="u-pane"></div>';

    root.innerHTML = html;

    /* ===== 面板内容 =====
       ★ 2026-11-07：评论先渲染 20 条，点「查看更多」再追加下一批。
         接口最多回 120 条（SQL LIMIT 120），超过时在列表底部说明一声，
         别让人以为「主页只有 120 条评论」。 */
    var CM_PAGE = 20;
    var shownC = Math.min(CM_PAGE, d.comments.length);

    function commentsHtml(from, to) {
      return d.comments.slice(from, to).map(function (c, k) { return commentItem(c, k); }).join('');
    }
    function moreHtml() {
      var left = d.comments.length - shownC;
      return left > 0
        ? '<button type="button" class="u-more" data-more="c">查看更多评论（还有 ' + left + ' 条）</button>'
        : '';
    }
    function capHtml() {
      var total = p.commentCount || 0, got = d.comments.length;
      return (total > got)
        ? '<p class="text-[11px] font-mono text-gray-400 dark:text-gray-600 text-center mt-4 mb-0">仅显示最近 ' + got + ' 条，共 ' + total + ' 条</p>'
        : '';
    }

    var paneC = d.comments.length
      ? '<div id="u-c-list">' + commentsHtml(0, shownC) + '</div>' +
        '<div id="u-c-more">' + moreHtml() + '</div>' + capHtml()
      : '<div class="rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 py-14 text-center">' +
          '<p class="text-xs font-mono text-gray-400 dark:text-gray-600 m-0">还没有评论</p>' +
          '<a href="/blog" class="u-full inline-block mt-3 no-underline">去文章里聊聊 ›</a>' +
        '</div>';

    var paneA = d.articles.length
      ? d.articles.map(function (a, i) {
          return '<a href="/blog/' + esc(a.slug) + '" class="u-item px-4 sm:px-5 py-3.5 mb-2.5 items-center gap-4 u-anim" style="animation-delay:' + Math.min(i * 25, 300) + 'ms">' +
            '<span class="u-no">' + (a.no ? ('NO.' + a.no) : '—') + '</span>' +
            '<span class="flex-1 text-sm font-semibold text-gray-800 dark:text-gray-100 truncate">' + esc(a.title) + '</span>' +
            '<span class="font-mono text-[11px] text-gray-400 dark:text-gray-600 flex-shrink-0 tabular-nums">' + String(a.date || '').slice(0, 10) + '</span>' +
          '</a>';
        }).join('')
      : '<div class="rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 py-14 text-center">' +
          '<p class="text-xs font-mono text-gray-400 dark:text-gray-600 m-0">还没有文章</p>' +
          '<a href="/blog" class="u-full inline-block mt-3 no-underline">去逛逛 ›</a>' +
        '</div>';

    /* ===== Tab 切换 ===== */
    var pane = document.getElementById('u-pane');
    function show(t) {
      /* 切回评论时重置到第一页（paneC 是首屏快照） */
      if (t === 'c') shownC = Math.min(CM_PAGE, d.comments.length);
      pane.innerHTML = (t === 'a') ? paneA : paneC;
      document.querySelectorAll('.u-tab').forEach(function (b) {
        b.classList.toggle('on', b.getAttribute('data-t') === t);
      });
      try {
        var u = new URL(location.href);
        if (t === 'a') u.searchParams.set('tab', 'a'); else u.searchParams.delete('tab');
        history.replaceState(null, '', u.toString());
      } catch (e) {}
    }
    document.querySelectorAll('.u-tab').forEach(function (b) {
      b.addEventListener('click', function () { show(b.getAttribute('data-t')); });
    });
    show(qs.get('tab') === 'a' ? 'a' : 'c');

    /* 评论「查看更多」：只 append 新一批，不整块重建（重建会把已渲染的动画重放一遍） */
    pane.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-more="c"]') : null;
      if (!b) return;
      var from = shownC;
      shownC = Math.min(shownC + CM_PAGE, d.comments.length);
      var box = document.getElementById('u-c-list');
      if (box) box.insertAdjacentHTML('beforeend', commentsHtml(from, shownC));
      var wrap = document.getElementById('u-c-more');
      if (wrap) wrap.innerHTML = moreHtml();
    });
  }

  /* ===== 私信 =====
     ★ 2026-11-07：
       · 入口从「只有真实账号才显示」改成「别人的主页一律显示『发消息』」，
         点下去再按 inbox 判断 —— 否则绝大多数普通访客的主页看起来没有私信入口。
       · n: 昵称身份只是评论聚合出来的，messages 表里没有任何人会去认领它，
         所以直接给一句人话提示，不要空跳转。 */
  function openPrivate(uid, inbox) {
    if (!uid) return;
    var to = '/messages?with=' + encodeURIComponent(uid);
    if (inbox === '0') {
      alert('TA 是访客身份，还没有注册账号，收不到私信。');
      return;
    }
    if (!me || !me.loggedIn) {
      location.href = '/login.html?back=' + encodeURIComponent(to);
      return;
    }
    if (String(me.uid || '') === String(uid)) { alert('这是你自己的主页呀'); return; }
    location.href = to;
  }

  /* ===== 登录态（只查一次）=====
     · 用来判断「这是不是我的主页」→ 决定显示「编辑资料」还是「私信」
     · 失败就当未登录，不影响公开主页的其余部分 */
  var me = null;
  var meP = fetch('/api/auth?action=me')
    .then(function (r) { return r.json(); })
    .catch(function () { return null; });

  /* ===== 加载 =====
     ★ 2026-11-09：fetchUser 把 HTTP 状态一起带回来。
       以前不管 404 / 400 / 500 都直接走 notFound()，接口一抽风（D1 报错、
       参数丢了）页面上就写「这个用户还没有主页」，看起来像「评论没生效」，
       其实只是请求失败 —— 排查时会被误导。 */
  function fetchUser(q) {
    return fetch('/api/user?' + q).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        return { status: r.status, data: d || {} };
      });
    });
  }

  /* 资料里带了可用的 uid（比如 n:<昵称>）时，把地址栏换成能长期分享的形式。
     ★ 2026-11-07：老链接 / 设备 id 只有本机能查；换成 n:<昵称> 后换设备也能打开。 */
  function tidyUrl(p) {
    try {
      if (!uid || !p || !p.uid) return;
      if (String(p.uid) === String(uid)) return;
      var u = new URL(location.href);
      u.searchParams.set('uid', p.uid);
      u.searchParams.delete('nick');
      history.replaceState(null, '', u.toString());
    } catch (e) {}
  }

  function notFound(who) {
    root.innerHTML =
      '<div class="rounded-2xl bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-800 shadow-sm py-16 px-6 text-center">' +
        '<p class="text-sm text-gray-500 dark:text-gray-400 m-0">' + (who ? ('「' + esc(who) + '」还没有主页') : '这个用户还没有主页') + '</p>' +
        '<p class="text-[11px] font-mono text-gray-400 dark:text-gray-600 mt-2 mb-0">在任意文章下评论过一次，主页就会自动生成</p>' +
        (me && me.loggedIn ? '<button type="button" class="u-more" data-edit="1" style="max-width:200px;margin:16px auto 0">设置我的资料</button>' : '') +
        '<a href="/blog" class="u-full inline-block mt-4 no-underline">去逛逛文章 ›</a>' +
      '</div>';
  }

  /* 非 404 的失败（参数错 / D1 报错 / 网关抽风）：把真实原因亮出来，并给「重试」 */
  function loadFail(res) {
    var d = (res && res.data) || {};
    var why = d.error ? ('：' + d.error) : '';
    fail('主页数据加载失败（HTTP ' + ((res && res.status) || '?') + why + '）', true);
  }

  function load() {
    skeleton();
    var q = uid ? ('uid=' + encodeURIComponent(uid)) : ('nick=' + encodeURIComponent(nick));
    Promise.all([fetchUser(q), meP]).then(function (arr) {
      var res = arr[0], d = res.data;
      me = arr[1];
      if (res.status === 200 && d && d.ok) {
        document.title = d.profile.nick + ' 的主页 | zhaosotsu.com';
        render(d, me);
        /* ★ 注意顺序：render() 里的 Tab 初始化也会 replaceState 一次，
           tidyUrl 必须放在它后面，否则地址会被覆盖回旧 uid。 */
        tidyUrl(d.profile);
        return;
      }

      /* 只有 404 才是真的「查不到这个人」（400 = 参数没传对，500 = 后端出错） */
      if (res.status !== 404) { loadFail(res); return; }

      /* ★ 2026-11-07：uid 查不到时用登录昵称再试一次。
         账户菜单「我的主页」只跳 /user，页面拿登录账号的 uid 去查；
         如果这个账号还没在 users 表落库，就会 404 —— 自己的主页就这么「没有」了。 */
      var myNick = (me && me.loggedIn) ? String(me.nick || me.name || '') : '';
      var mine = !!(me && me.loggedIn && uid && String(me.uid || '') === String(uid));
      if (mine && myNick) {
        return fetchUser('nick=' + encodeURIComponent(myNick)).then(function (res2) {
          var d2 = res2.data;
          if (res2.status === 200 && d2 && d2.ok) {
            document.title = d2.profile.nick + ' 的主页 | zhaosotsu.com';
            render(d2, me);
            tidyUrl(d2.profile);
            return;
          }
          if (res2.status !== 404) { loadFail(res2); return; }
          notFound(myNick);
        });
      }
      notFound('');
    }).catch(function () {
      fail('网络好像不太好，刷新一下试试？', true);
    });
  }

  /* ===== 事件委托 =====
     ★ 2026-11-07：只在启动时绑一次。以前挂在 render() 里，
       点「重试」重新 render 时会给同一个 root 叠加一层监听器。 */
  root.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var pm = t.closest('[data-pm]');
    if (pm) {
      openPrivate(pm.getAttribute('data-pm'), pm.getAttribute('data-inbox'));
      return;
    }

    if (t.closest('[data-edit]')) {
      if (window.openProfile) window.openProfile();
      else alert('资料编辑还没加载好，稍等一下再试');
      return;
    }

    if (t.closest('[data-retry]')) { load(); return; }
  });

  /* ★ 编辑资料保存后（profile.js 会在 500ms 后关弹窗）重新拉一次主页数据，
     否则头像 / 昵称 / 背景图要手动刷新才变。捕获阶段绑，赶在 profile.js 的 onclick 之前。 */
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'prof-save') setTimeout(load, 900);
  }, true);

  if (!uid && !nick) {
    skeleton();
    meP.then(function (d) {
      me = d;
      if (d && d.loggedIn && d.uid) {
        uid = d.uid;
        load();
        return;
      }
      root.innerHTML =
        '<div class="rounded-2xl bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-800 shadow-sm py-20 text-center">' +
          '<p class="text-sm text-gray-500 dark:text-gray-400 mb-6 mt-0">还没登录</p>' +
          '<a href="/login.html?back=/user" class="inline-block px-6 py-2.5 rounded-xl bg-blue-500 text-white text-sm font-semibold no-underline hover:bg-blue-600 transition-colors">去登录</a>' +
          '<a href="/blog" class="block text-[11px] font-mono text-gray-400 dark:text-gray-600 mt-6 no-underline hover:text-blue-500">先去看看文章 ›</a>' +
          '<p class="text-[11px] font-mono text-gray-400 dark:text-gray-600 mt-2 mb-0">或者用 ?uid=xxx / ?nick=xxx 看别人</p>' +
        '</div>';
    });
    return;
  }

  load();
})();
