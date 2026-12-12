/* ===== 后台令牌校验（/api/admin、/api/moderation、/api/study、/api/digest、/api/user 共用）=====

   ★ 2026-10-30 安全改造：令牌从 localStorage 挪进 HttpOnly cookie。

   以前：登录接口回 `{ok:true, token}` → 前端 `localStorage['admin_token']` → 每个请求带
         `Authorization: Bearer <token>`。问题是 localStorage 对 JS 完全可读：
         任何一处 XSS（哪怕只是评论里一条能执行的链接）都能把令牌读走，
         而它 12 小时内就等同于后台钥匙。

   现在：登录时用 Set-Cookie 下发 `admin_auth`（HttpOnly + SameSite=Strict，
         线上再加 Secure）。JS 读不到，跨站请求也带不出去。
         为了平滑过渡，`adminTokenOf()` **仍然认 Authorization 头** ——
         老的 curl 脚本、还没刷新的后台页面不会立刻失效。

   ★ 用法：`import { adminAuthOk, adminCookieHeader, clearAdminCookie, adminTokenOf } from '../../src/adminauth.js'`
      （共享模块放 functions/ 之外，跟 src/moderation.js 同一套写法，不会被当成路由） */

export const ADMIN_COOKIE = 'admin_auth';

export function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  const m = c.split(';').map(function (x) { return x.trim(); })
    .find(function (x) { return x.indexOf(name + '=') === 0; });
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}

/* 取令牌：cookie 优先，其次 Authorization: Bearer */
export function adminTokenOf(request) {
  let t = '';
  try { t = cookieOf(request, ADMIN_COOKIE); } catch (e) {}
  if (!t) {
    t = String(request.headers.get('Authorization') || '').replace(/^Bearer\s*/i, '').trim();
  }
  return t;
}

/* 校验：KV 里存的 admin_token + admin_exp，跟当前令牌对比 */
export async function adminAuthOk(env, request) {
  const t = adminTokenOf(request);
  if (!t || !env || !env.BLOG_KV) return false;
  try {
    const saved = await env.BLOG_KV.get('admin_token');
    const exp = Number((await env.BLOG_KV.get('admin_exp')) || '0');
    return !!(saved && t === saved && Date.now() < exp);
  } catch (e) {
    return false;
  }
}

function secureFlag(request) {
  try { return new URL(request.url).protocol === 'https:' ? '; Secure' : ''; } catch (e) { return ''; }
}

/* 登录成功时下发的 Set-Cookie。
   SameSite=Strict：跨站发起的请求一律不带这个 cookie（顺带把 CSRF 也挡了）；
   后台是站内页面，同站导航 / fetch 不受影响。
   Secure：只在 https 下加，本地 wrangler dev（http://localhost）也能正常登录。 */
export function adminCookieHeader(request, token, maxAge) {
  return ADMIN_COOKIE + '=' + encodeURIComponent(token)
    + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + (maxAge || 43200) + secureFlag(request);
}

/* 退出登录：把 cookie 立刻作废（值清空 + Max-Age=0） */
export function clearAdminCookie(request) {
  return ADMIN_COOKIE + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' + secureFlag(request);
}
