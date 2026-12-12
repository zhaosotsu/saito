// ==================== 共用组件 components.js ====================

window.COMPONENTS = {

  // ---- 社交链接数据 ----
  socialLinks: [
    {
      name: 'Bilibili',
      url: 'https://space.bilibili.com/400838159',
      color: '#00AEEC',
      hoverClass: 'hover:bg-blue-50 dark:hover:bg-blue-900/30',
      icon: `<svg class="w-5 h-5 group-hover:scale-110 transition-transform" viewBox="0 0 24 24" fill="currentColor"><path d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.84-2.707c.267-.249.573-.373.92-.373.347 0 .662.124.92.373.267.249.391.551.391.907 0 .355-.124.658-.374.907l-1.15 1.106zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773H5.333zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Z"/></svg>`
    },
    {
      name: 'GitHub',
      url: 'https://github.com/zhaosotsu',
      color: '',
      hoverClass: 'hover:bg-gray-100 dark:hover:bg-gray-700',
      icon: `<svg class="w-5 h-5 text-gray-800 dark:text-white group-hover:scale-110 transition-transform" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.831.092-.646.35-1.086.636-1.336-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0112 6.836c.85.004 1.705.114 2.504.336 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.161 22 16.418 22 12c0-5.523-4.477-10-10-10z"/></svg>`
    },
    {
      name: 'Instagram',
      url: 'https://www.instagram.com/xchocolatex_0720',
      color: 'text-pink-500',
      hoverClass: 'hover:bg-pink-50 dark:hover:bg-pink-900/20',
      icon: `<svg class="w-5 h-5 text-pink-500 group-hover:scale-110 transition-transform" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/></svg>`
    },
    {
      name: 'Email',
      /* ★ 开源版改动：这里原本是 Cloudflare 混淆过的个人邮箱（/cdn-cgi/l/email-protection#…，
         一步就能解开），公开仓库里换成站内私信页。想收邮件就改成 'mailto:you@example.com'。 */
      url: '/messages',
      color: 'text-green-500',
      hoverClass: 'hover:bg-green-50 dark:hover:bg-green-900/20',
      icon: `<svg class="w-5 h-5 text-green-500 group-hover:scale-110 transition-transform" viewBox="0 0 24 24" fill="currentColor"><path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-.4 4.25l-7.07 4.42c-.32.2-.74.2-1.06 0L4.4 8.25a.85.85 0 11.9-1.44L12 11l6.7-4.19a.85.85 0 11.9 1.44z"/></svg>`
    }
  ],

  // ---- 生成社交菜单 HTML ----
  renderSocialMenu() {
    return this.socialLinks.map(link => `
      <a href="${link.url}" target="_blank" class="flex items-center gap-3 px-4 py-2.5 rounded-xl ${link.hoverClass} text-sm font-medium text-gray-700 dark:text-gray-200 transition-colors group">
        ${link.icon}${link.name}
      </a>
    `).join('');
  },

  // ---- 注入页脚到指定容器 ----
  injectFooter(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = `
      <div class="max-w-6xl mx-auto px-6 py-10">
        <div class="grid grid-cols-1 md:grid-cols-4 gap-8 mb-10 border-b border-gray-100 dark:border-gray-800/50 pb-10">
          <div class="col-span-1">
            <h4 class="text-sm font-bold text-gray-800 dark:text-gray-200 mb-4 flex items-center gap-2"><span class="w-1 h-3 bg-blue-500 rounded"></span> 关于本站</h4>
            <ul class="space-y-2.5 text-xs text-gray-500 dark:text-gray-400">
              <li><a href="/" class="hover:text-blue-500 transition-colors">返回首页</a></li>
              <li><a href="#" class="hover:text-blue-500 transition-colors">关于 本站（建设中）</a></li>
              <li><a href="#" class="hover:text-blue-500 transition-colors">OKITE 行为准则指引（建设中）</a></li>
              <li><a href="#" class="hover:text-blue-500 transition-colors">数字档案更新日志（建设中）</a></li>
            </ul>
          </div>
          <div class="col-span-1">
            <h4 class="text-sm font-bold text-gray-800 dark:text-gray-200 mb-4 flex items-center gap-2"><span class="w-1 h-3 bg-blue-500 rounded"></span> 协议与声明</h4>
            <ul class="space-y-2.5 text-xs text-gray-500 dark:text-gray-400">
              <li><a href="#" class="hover:text-blue-500 transition-colors">用户服务协议（建设中）</a></li>
              <li><a href="#" class="hover:text-blue-500 transition-colors">隐私保护政策（建设中）</a></li>
              <li><a href="#" class="hover:text-blue-500 transition-colors">免责声明与版权提示（建设中）</a></li>
            </ul>
          </div>
          <div class="col-span-1">
            <h4 class="text-sm font-bold text-gray-800 dark:text-gray-200 mb-4 flex items-center gap-2"><span class="w-1 h-3 bg-blue-500 rounded"></span> 传送门</h4>
            <ul class="space-y-2.5 text-xs text-gray-500 dark:text-gray-400">
              <li><a href="https://bili.zhaosotsu.com" target="_blank" class="hover:text-blue-500 transition-colors">Bilibili</a></li>
              <li><a href="https://github.com" target="_blank" class="hover:text-blue-500 transition-colors">GitHub</a></li>
              <li><a href="https://mail.zhaosotsu.com" target="_blank" class="hover:text-blue-500 transition-colors">联络邮箱 Mail</a></li>
            </ul>
          </div>
          <div class="col-span-1 border-l-0 md:border-l border-gray-100 dark:border-gray-800 md:pl-8">
            <h4 class="text-sm font-bold text-gray-800 dark:text-gray-200 mb-4">zhaosotsu.com</h4>
            <p class="text-[11px] text-gray-400 dark:text-gray-500 leading-relaxed">本网站严格遵守中国大陆相关互联网法律法规，站点处于コールドスリープ中。</p>
          </div>
        </div>
        <div class="flex flex-col items-center justify-center text-center space-y-3">
          <div class="flex flex-wrap justify-center gap-4 text-[11px] text-gray-500 dark:text-gray-400">
            <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-red-400 opacity-80"></span> 违法和不良信息举报</span>
            <span class="hidden md:inline text-gray-300 dark:text-gray-700">|</span>
            <a href="https://beian.miit.gov.cn/" target="_blank" class="hover:text-gray-800 dark:hover:text-gray-200 transition-colors">浙ICP备 2026xxxx 号-1</a>
            <span class="hidden md:inline text-gray-300 dark:text-gray-700">|</span>
            <a href="http://www.beian.gov.cn/portal/registerSystemInfo" target="_blank" class="hover:text-gray-800 dark:hover:text-gray-200 transition-colors">浙公网安备 330xxxxxxxxxx 号</a>
          </div>
          <div class="text-[10px] text-gray-400 dark:text-gray-600 font-mono tracking-wider mt-2">&copy; 2022 - 2026 ZHAOSOTSU. ALL RIGHTS RESERVED.</div>
        </div>
      </div>
    `;
  }
};
