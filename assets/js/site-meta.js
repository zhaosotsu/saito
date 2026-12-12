/* ===== assets/js/site-meta.js —— 站点设置（KV site_settings）全站生效 =====
   后台「站点设置」写进 KV，由 functions/api/site.js 读出来。
   以前只有 index.html 自己内联了一段脚本在读它，于是：
     · 博客列表页 / 文章页 / 用户主页… 的 robots、统计代码全都不生效；
     · 首页那段统计代码用 innerHTML 拼进 DOM —— 这样塞进去的 <script> 是
       「已启动」状态，浏览器永远不会执行它，等于统计代码从来没生效过。
   本文件由 functions/_middleware.js 全站注入，负责把站点级配置补齐。

   ★ 两条约定：
   1) 只补「页面自己没写」的字段。各页自己的 title / description / robots 一律不动，
      所以 admin.html 的 noindex 不会被站点设置冲掉，文章页的标题也不会被覆盖。
   2) 统计代码用 Range.createContextualFragment 插入（插入的 <script> 会正常执行），
      失败才退回 innerHTML。 */
(function () {
  if (window.__xaSiteMeta) return;
  window.__xaSiteMeta = 1;

  function hasMeta(name) { return !!document.querySelector('meta[name="' + name + '"]'); }
  function hasProp(prop) { return !!document.querySelector('meta[property="' + prop + '"]'); }
  function setMeta(name, content) {
    if (!content || hasMeta(name)) return;
    var m = document.createElement('meta');
    m.setAttribute('name', name);
    m.setAttribute('content', content);
    document.head.appendChild(m);
  }
  function setProp(prop, content) {
    if (!content || hasProp(prop)) return;
    var m = document.createElement('meta');
    m.setAttribute('property', prop);
    m.setAttribute('content', content);
    document.head.appendChild(m);
  }

  /* ★ 统计代码（GA / Umami / 自建脚本…）必须真的执行 */
  function inject(html) {
    if (!html) return;
    try {
      var box = document.createElement('div');
      box.setAttribute('data-xa-analytics', '1');
      box.style.display = 'none';
      document.body.appendChild(box);
      box.appendChild(document.createRange().createContextualFragment(html));
    } catch (e) {
      try {
        var d = document.createElement('div');
        d.innerHTML = html;
        while (d.firstChild) document.body.appendChild(d.firstChild);
      } catch (e2) {}
    }
  }

  fetch('/api/site')
    .then(function (r) { return r.json(); })
    .then(function (s) {
      if (!s || !s.name) return;
      setMeta('description', s.desc);
      setMeta('keywords', s.keywords);
      setMeta('robots', s.robots);
      setProp('og:site_name', s.name);
      inject(s.analytics);
    })
    .catch(function () {});
})();
