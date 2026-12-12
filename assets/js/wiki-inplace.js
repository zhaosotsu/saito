/* ===== 百科条目「原位编辑」（2026-11-12）=====
   已认证用户：标题区多一颗「原位编辑」，点了正文直接变可编辑区，底部浮出保存条。
   未认证 / 未登录：不给编辑入口，把「编辑本页」换成「反馈」（邮件）。
   保存走 POST /api/blog?action=inplace，只替换正文，不动标题 / 日期 / 归属；
   失败时留在编辑态，不吞改动。 */
(function () {
  'use strict';

  /* ★ 反馈邮箱：改这里就行；留空则退化成「站内私信」 */
  var FEEDBACK_MAIL = '';  /* ← 想收邮件反馈就把邮箱填这里；留空则「反馈」按钮退回 /messages */

  var page = document.querySelector('.wiki-page');
  var body = document.querySelector('.wiki-body');
  var tools = document.querySelector('.wk-head-tools');
  if (!page || !body || !tools) return;

  var cr = document.querySelector('#comments-root');
  var slug = (cr && cr.getAttribute('data-slug')) || location.pathname.split('/').filter(Boolean).pop();
  var titleEl = document.querySelector('.wiki-head h1');
  var pageTitle = titleEl ? titleEl.textContent.trim() : document.title;

  var editEntry = null;
  Array.prototype.forEach.call(tools.querySelectorAll('a.wk-tool'), function (a) {
    if (!editEntry && (a.textContent || '').indexOf('编辑') > -1) editEntry = a;
  });

  var editing = false;
  var snapshot = '';
  var bar = null;
  var toastEl = null;

  fetch('/api/auth?action=me', { credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (me) {
      if (me && me.loggedIn && me.verified && !me.banned) addEditButton();
      else downgrade();
    })
    .catch(downgrade);

  /* ---------- 未认证：只给反馈 ---------- */
  function downgrade() {
    var mail = FEEDBACK_MAIL;
    if (editEntry) {
      editEntry.textContent = '反馈';
      if (mail) {
        editEntry.href = 'mailto:' + mail
          + '?subject=' + encodeURIComponent('[百科] ' + pageTitle)
          + '&body=' + encodeURIComponent('条目：' + location.href + '\n\n问题 / 建议：\n');
        editEntry.target = '_blank';
        editEntry.rel = 'noopener';
      } else {
        editEntry.href = '/messages';
      }
    }
    var hb = document.getElementById('hist-btn');
    if (hb) hb.style.display = 'none';
    /* 底部工具条里的编辑 / 历史入口一起收掉：访客点了也只会 401 */
    Array.prototype.forEach.call(
      document.querySelectorAll('.wk-footer-tools a[href*="edit="], .wk-footer-tools #wiki-hist-link'),
      function (el) { el.style.display = 'none'; }
    );
  }

  /* ---------- 已认证：加一颗原位编辑 ---------- */
  function addEditButton() {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'wk-tool wk-tool-primary';
    b.id = 'wk-inplace-btn';
    b.textContent = '原位编辑';
    b.addEventListener('click', enter);
    tools.insertBefore(b, tools.firstChild);
  }

  function enter() {
    if (editing) return;
    editing = true;
    snapshot = body.innerHTML;
    body.setAttribute('contenteditable', 'true');
    body.classList.add('wk-editing');
    body.addEventListener('click', blockLinks, true);
    document.addEventListener('keydown', onKey);
    showBar();
    body.focus();
  }

  function blockLinks(e) {
    var a = e.target.closest ? e.target.closest('a') : null;
    if (a) e.preventDefault();
  }

  function onKey(e) {
    if (!editing) return;
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 's') { e.preventDefault(); save(); }
  }

  function showBar() {
    bar = document.createElement('div');
    bar.className = 'wk-editbar';
    bar.innerHTML = '<span class="wk-editbar-t">原位编辑中</span>'
      + '<span class="wk-editbar-h">直接改文字 · Ctrl/⌘+S 保存 · Esc 取消</span>'
      + '<button type="button" class="wk-eb-save">保存</button>'
      + '<button type="button" class="wk-eb-cancel">取消</button>';
    document.body.appendChild(bar);
    bar.querySelector('.wk-eb-save').addEventListener('click', save);
    bar.querySelector('.wk-eb-cancel').addEventListener('click', cancel);
  }

  function exit() {
    editing = false;
    body.removeAttribute('contenteditable');
    body.classList.remove('wk-editing');
    body.removeEventListener('click', blockLinks, true);
    document.removeEventListener('keydown', onKey);
    if (bar) { bar.remove(); bar = null; }
  }

  function cancel() {
    if (!editing) return;
    if (body.innerHTML !== snapshot && !window.confirm('放弃这次修改？')) return;
    body.innerHTML = snapshot;
    exit();
  }

  /* ★ 保存前把「渲染期注入的东西」剥掉：章节 [编辑] 链接、兜底主图、图库、堆叠说明。
     这些东西每次渲染会重新生成，存进正文里只会越堆越多。 */
  function cleanForSave(html) {
    var box = document.createElement('div');
    box.innerHTML = html;
    box.querySelectorAll('.wiki-ed').forEach(function (n) { n.remove(); });
    box.querySelectorAll('figure.wiki-cover-fig, .wiki-gallery, .wiki-stack-note').forEach(function (n) { n.remove(); });
    /* 图库 / 历代写真是 wiki-article.js 从 /assets/img/wiki/<slug>.json 现场生成的，
       连标题和 `s:` 那行一起剥掉，否则它们会变成正文里真正的 <h2>图库</h2> */
    box.querySelectorAll('h2.wiki-gallery-title, p.wiki-stack-src').forEach(function (n) { n.remove(); });
    /* tts.js 往每个段落 / 标题里插的「朗读」按钮：运行时 UI，存进正文会越堆越多 */
    box.querySelectorAll('button.read-btn').forEach(function (n) { n.remove(); });
    box.querySelectorAll('[contenteditable]').forEach(function (n) { n.removeAttribute('contenteditable'); });
    box.querySelectorAll('.wk-ref-flash').forEach(function (n) { n.classList.remove('wk-ref-flash'); });
    return box.innerHTML;
  }

  /* ---------- 源码镜像（2026-11-12）----------
     页面里那条 <!--wk-src …--> 注释带着信息栏 / 分类的原文，这里先读出来，
     正文交给 html2wiki.js 转回 wikitext，拼成一份完整的源码存进 KV。
     两个模块都是动态加载的：加载失败就只存 HTML，服务端保留旧镜像，不会写半份坏源码。 */
  var modsP = null;
  function getMods() {
    if (!modsP) {
      modsP = Promise.all([import('/assets/js/html2wiki.js'), import('/assets/js/wiki-src.js')])
        .then(function (a) {
          return { h2w: (a[0] && a[0].htmlToWikitext) || null, src: a[1] || null };
        })
        .catch(function () { return { h2w: null, src: null }; });
    }
    return modsP;
  }

  var SRC_STRIP = /<!--\s*wk-src\s+[A-Za-z0-9%._~!*'()\-]+\s*-->/g;

  function buildMirror(html) {
    return getMods().then(function (mods) {
      if (!mods.h2w) return '';
      var payload = (mods.src && mods.src.readWikiSrc) ? mods.src.readWikiSrc(html) : '';
      var bodyPart = '';
      try { bodyPart = mods.h2w(html.replace(SRC_STRIP, '')); } catch (e) { return ''; }
      return '<!--wiki-->\n' + (payload ? payload + '\n\n' : '') + bodyPart;
    }).catch(function () { return ''; });
  }

  function save() {
    if (!editing) return;
    var btn = bar && bar.querySelector('.wk-eb-save');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    var html = cleanForSave(body.innerHTML);
    buildMirror(html).then(function (mirror) {
      return fetch('/api/blog?action=inplace', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug: slug, content: html, wikitext: mirror || '' })
      });
    })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        var d = res.d || {};
        if (!res.ok || !d.ok) throw new Error(d.error || '保存失败');
        snapshot = body.innerHTML;
        exit();
        toast(d.mirrored ? '已保存' : '已保存（源码镜像未更新）');
      })
      .catch(function (err) {
        if (btn) { btn.disabled = false; btn.textContent = '保存'; }
        toast(err && err.message ? err.message : '保存失败，改动还在页面里', true);
      });
  }

  function toast(text, bad) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'wk-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.toggle('bad', !!bad);
    toastEl.classList.add('on');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.classList.remove('on'); }, 3200);
  }
})();
