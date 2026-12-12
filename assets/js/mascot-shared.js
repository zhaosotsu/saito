// ==================== 通用看板娘（排行榜等子页面用）====================
(function() {
  'use strict';

  window.MASCOT = {
    init(options = {}) {
      const page = options.page || '通用';
      const container = document.getElementById('mascot-container');
      if (!container) return;

      const mascotImg = container.querySelector('img');
      const bubbleText = container.querySelector('.bubble');
      const socialMenu = document.getElementById('social-menu');
      if (!mascotImg) return;

      let isMenuOpen = false;

      // 社交菜单从 COMPONENTS 获取
      if (socialMenu && window.COMPONENTS?.data?.social_links) {
        socialMenu.innerHTML = window.COMPONENTS.renderSocialMenu();
      }

      function getRandomQuote() {
        const all = window.COMPONENTS?.getQuotes?.(page) || ['今日もいい日だ。'];
        return all[Math.floor(Math.random() * all.length)];
      }

      mascotImg.addEventListener('click', (e) => {
        e.stopPropagation();
        mascotImg.style.transform = 'scale(0.9)';
        setTimeout(() => { mascotImg.style.transform = ''; }, 150);

        isMenuOpen = !isMenuOpen;

        if (isMenuOpen) {
          if (socialMenu) {
            socialMenu.classList.remove('hidden');
            void socialMenu.offsetWidth;
            socialMenu.classList.remove('scale-0', 'opacity-0');
            socialMenu.classList.add('scale-100', 'opacity-100');
          }
          if (bubbleText) bubbleText.style.display = 'none';
        } else {
          if (socialMenu) {
            socialMenu.classList.remove('scale-100', 'opacity-100');
            socialMenu.classList.add('scale-0', 'opacity-0');
            setTimeout(() => {
              if (!isMenuOpen) socialMenu.classList.add('hidden');
            }, 300);
          }
          if (bubbleText) {
            bubbleText.style.display = '';
            bubbleText.innerText = getRandomQuote();
            bubbleText.style.opacity = '1';
            bubbleText.style.transform = 'translateY(0) scale(1)';
            setTimeout(() => {
              bubbleText.style.opacity = '';
              bubbleText.style.transform = '';
            }, 2500);
          }
        }
      });

      document.addEventListener('click', (e) => {
        if (isMenuOpen && !container.contains(e.target)) {
          isMenuOpen = false;
          if (socialMenu) {
            socialMenu.classList.remove('scale-100', 'opacity-100');
            socialMenu.classList.add('scale-0', 'opacity-0');
            setTimeout(() => {
              if (!isMenuOpen) socialMenu.classList.add('hidden');
            }, 300);
          }
          if (bubbleText) bubbleText.style.display = '';
        }
      });
    }
  };
})();
