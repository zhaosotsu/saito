/**
 * kareshi.js — 合格男朋友养成计划
 * 全局命名空间: KARESHI
 * 
 * 【上段】配置 + 主题 + 数据
 */
var KARESHI = KARESHI || {};

(function() {
    'use strict';

    // ==================== 配置 ====================
    var CFG = {
        prefix: 'ks_',
        theme: 'dark',
        petDecayInterval: 30000,
        confettiCount: 80
    };

    // ==================== 存储工具 ====================
    var Store = {
        key: function(k) { return CFG.prefix + k; },
        get: function(k, fb) {
            try { var v = localStorage.getItem(this.key(k)); return v !== null ? JSON.parse(v) : fb; }
            catch(e) { return fb; }
        },
        set: function(k, v) { localStorage.setItem(this.key(k), JSON.stringify(v)); },
        getStr: function(k, fb) { return localStorage.getItem(this.key(k)) || fb; },
        setStr: function(k, v) { localStorage.setItem(this.key(k), v); }
    };

    // ==================== 主题 ====================
    function initTheme() {
        var theme = Store.getStr('theme', CFG.theme);
        document.documentElement.className = theme;
        var icon = document.getElementById('themeIcon');
        if (icon) icon.className = 'fa-solid ' + (theme === 'dark' ? 'fa-moon' : 'fa-sun');
        var btn = document.getElementById('themeToggle');
        if (btn) {
            btn.addEventListener('click', function() {
                var cur = document.documentElement.className;
                var next = cur === 'dark' ? 'light' : 'dark';
                document.documentElement.className = next;
                Store.setStr('theme', next);
                var ic = document.getElementById('themeIcon');
                if (ic) ic.className = 'fa-solid ' + (next === 'dark' ? 'fa-moon' : 'fa-sun');
            });
        }
    }

    // ==================== 数据 ====================
    // 示例数据：开源版换成了虚构人物，原页面里是真实公众人物简介，不适合随代码公开。
    // 换成自己的名单只要保持字段一致：name / color / title / info / tip
    var MENTORS = [
        { name:'示例人物甲', color:'from-purple-500 to-purple-700', title:'示例头衔 · 一句定位',
          info:'这里放一段 80–150 字的简介，写清楚这个人为什么值得被当作「男友力」的参考。开源版保留的是排版和交互，内容请自行替换。',
          tip:'真正的男友力不是花言巧语，而是在对方需要的时候坚定地站在身边。' },
        { name:'示例人物乙', color:'from-blue-500 to-blue-700', title:'示例头衔 · 一句定位',
          info:'第二段简介。原页面这里放的是广播主持人、内容创作者的公开履历，开源版一并换成了占位文字。',
          tip:'恋爱中最动听的情话不是「我爱你」，而是「有我在」。' },
        { name:'示例人物丙', color:'from-pink-500 to-pink-700', title:'示例头衔 · 一句定位',
          info:'第三段简介。保留三条是为了让卡片横滑的布局有足够内容，两条也行。',
          tip:'爱在细节里——记得他随口说想喝奶茶就买回去。' }
    ];

    var QUIZ = [
        { q:'他加班到很晚回家，情绪明显很低落，你会？',
          o:[{ t:'不问原因，先给他一个拥抱，泡杯热茶', s:10 },{ t:'主动问他发生什么事了，想帮他分析', s:7 },{ t:'告诉他"别想太多，早点睡就好了"', s:3 },{ t:'继续做自己的事，等他愿意说再说', s:5 }]},
        { q:'你们对"开放式关系"的看法有分歧，你会？',
          o:[{ t:'坦诚说出自己的想法，也尊重他的边界，一起找共识', s:10 },{ t:'先顺着他的意思，但心里保留自己的看法', s:4 },{ t:'觉得这是原则问题，无法妥协就考虑分开', s:6 },{ t:'回避这个话题，不提就好了', s:2 }]},
        { q:'他和你父母第一次见面，气氛有些尴尬，你会？',
          o:[{ t:'主动在中间调节话题，私下安抚他', s:10 },{ t:'提前和父母沟通好，让他们做好准备', s:9 },{ t:'觉得尴尬很正常，时间久了就好', s:4 },{ t:'让他自己表现，我不插手', s:2 }]},
        { q:'他在社交软件上被我发现还在用，他说只是看看，你会？',
          o:[{ t:'告诉他这让我不舒服，一起商量彼此的边界和底线', s:10 },{ t:'我也会偷偷上去看他有没有更新', s:3 },{ t:'大吵一架，让他删掉', s:4 },{ t:'假装没看到，但心里一直不舒服', s:2 }]},
        { q:'我们出去旅游，他做的攻略我不满意，我会？',
          o:[{ t:'先肯定他的用心，再温柔提出想调整的部分', s:9 },{ t:'自己重新做一份更详细的攻略', s:7 },{ t:'直接说"这不行，换我来安排"', s:3 },{ t:'跟着走但全程不开心', s:1 }]},
        { q:'他在朋友面前开了一个让我不舒服的玩笑，我会？',
          o:[{ t:'当场给面子笑一下，回家后再认真和他说', s:10 },{ t:'立刻纠正他，让他知道我不高兴', s:6 },{ t:'忍了，但以后会翻旧账说出来', s:2 },{ t:'在他朋友面前也开一个类似的玩笑回击', s:1 }]},
        { q:'我们对"要不要在朋友圈公开关系"有不同想法，你会？',
          o:[{ t:'理解他的顾虑，商量一个双方都能接受的公开程度', s:10 },{ t:'坚持要公开，不然觉得不被重视', s:5 },{ t:'完全尊重他的选择，不公开也没关系', s:7 },{ t:'先发了再说，逼他表态', s:1 }]},
        { q:'他最近工作压力很大，性方面兴致不高，你会？',
          o:[{ t:'主动说"没关系"，抱抱他就好', s:10 },{ t:'尝试制造浪漫氛围帮他放松', s:8 },{ t:'觉得是不是自己吸引力不够了', s:3 },{ t:'直接问他"你是不是不爱我了"', s:1 }]},
        { q:'我发现他有一个很好的朋友，但我有点吃醋，我会？',
          o:[{ t:'先理清自己为什么不安，再和他坦诚沟通', s:9 },{ t:'要求他也让我认识那个朋友', s:7 },{ t:'偷偷看他们的聊天记录', s:1 },{ t:'直接让他少和那个人来往', s:3 }]},
        { q:'你认为一段长期稳定的同性关系，最核心的是什么？',
          o:[{ t:'两个人能持续沟通、共同成长、彼此支持', s:10 },{ t:'有共同的兴趣爱好和生活节奏', s:7 },{ t:'经济稳定、社会身份匹配', s:5 },{ t:'性方面契合', s:4 }]}
    ];

    var DATE_IDEAS = ['日落天台野餐','一起画油画','城市骑行探索','家庭影院之夜','一起做蛋糕','植物园漫步','逛创意市集','LGBTQ+书店','露天音乐节','古镇一日游','看话剧','温泉放松之旅','深夜拉面','看星星','双人游戏夜','情侣写真','烛光晚餐','KTV包厢','屋顶帐篷','彩虹骄傲巡游'];

    var PICKUP_LINES = [
        '你知道我的缺点是什么吗？是缺点你。','我超喜欢你——这算超能力吗？','你最近是不是吃糖了？不然怎么这么甜？',
        '从遇见你那天起，我的人生只剩一件事——爱你。','你的眼睛里有星辰大海，还有我。','我迷路了，需要你亲一下才能找到方向。',
        '你知道你和星星的区别吗？星星在天上，你在我心里。','我想买一块地——你的死心塌地。','我的世界本来在下雨，直到遇见你。',
        '你是我最想留住的幸运。','你是我的小确幸——确定以及肯定的幸福。'
    ];

    var SONGS = [
        { n:'Love Story - Taylor Swift', m:'浪漫' },{ n:'Perfect - Ed Sheeran', m:'温馨' },{ n:'小幸运 - 田馥甄', m:'甜蜜' },
        { n:'告白气球 - 周杰伦', m:'浪漫' },{ n:'修炼爱情 - 林俊杰', m:'成长' },{ n:'想见你想见你想见你 - 八三夭', m:'思念' },
        { n:'Mojito - 周杰伦', m:'微醺' },{ n:'无条件 - 陈奕迅', m:'感动' },{ n:'往后余生 - 马良', m:'承诺' },
        { n:'Rainbow - 蔡健雅', m:'彩虹' },{ n:'玫瑰少年 - 蔡依林', m:'勇气' }
    ];

    var WISDOM = [
        { t:'爱不是彼此凝视，而是一起朝着同一个方向看。', a:'圣埃克苏佩里' },{ t:'真正的爱情不是完美无缺，而是看到不完美后依然选择在一起。', a:'阿塔尔' },
        { t:'最好的爱情是：我是爱你的，而你是自由的。', a:'高嵩' },{ t:'陪伴是最长情的告白，相守是最温暖的承诺。', a:'佚名' },
        { t:'爱情里最动人的不是"我爱你"，而是"我在这里"。', a:'高嵩' },{ t:'好的爱情让人成长，成为更温柔、更勇敢的人。', a:'杭宝' },
        { t:'爱不需要躲藏，阳光下牵手才是最自然的事。', a:'Rainbow' },{ t:'做真实的自己，才能遇见真正爱你的人。', a:'阿塔尔' }
    ];

    var CHECKLIST = [
        { id:'c1', l:'早上说早安', p:5 },{ id:'c2', l:'问他今天忙不忙', p:5 },{ id:'c3', l:'分享一件有趣的事', p:5 },
        { id:'c4', l:'夸他今天好看', p:5 },{ id:'c5', l:'提醒他按时吃饭', p:5 },{ id:'c6', l:'一起听一首歌', p:5 },
        { id:'c7', l:'睡前说晚安', p:5 },{ id:'c8', l:'给他一个小惊喜', p:10 },{ id:'c9', l:'分享日常照片', p:5 },
        { id:'c10', l:'鼓励他今天的努力', p:5 },{ id:'c11', l:'说一句情话', p:5 },{ id:'c12', l:'帮他解决一个问题', p:10 }
    ];

    var BADGES = [
        { id:'b1', n:'早安使者', icon:'fa-sun', d:'完成7次任务', c:function(){return Store.get('done',[]).length>=7} },
        { id:'b2', n:'情话大王', icon:'fa-comment-dots', d:'累计10句情话', c:function(){return parseInt(Store.getStr('pickupC','0'))>=10} },
        { id:'b3', n:'心情达人', icon:'fa-face-smile', d:'记录10次心情', c:function(){return Store.get('moods',[]).length>=10} },
        { id:'b4', n:'满分男友', icon:'fa-trophy', d:'测试得分>=90', c:function(){return parseInt(Store.getStr('quiz','0'))>=90} },
        { id:'b5', n:'约会大师', icon:'fa-calendar-check', d:'转动轮盘10次', c:function(){return parseInt(Store.getStr('wheelC','0'))>=10} },
        { id:'b6', n:'宠物达人', icon:'fa-paw', d:'亲密度>=90', c:function(){return parseInt(Store.getStr('petH','0'))>=90} },
        { id:'b7', n:'彩虹骄傲', icon:'fa-rainbow', d:'勇敢做自己', c:function(){return true} }
    ];

    var FORTUNES = [
        { icon:'fa-circle', color:'#ec4899', t:'大吉 · 桃花满天', d:'今天你的魅力值爆表，适合约会与表白。' },
        { icon:'fa-circle', color:'#f97316', t:'吉 · 甜蜜温馨', d:'和男友的关系会更进一步，适合深度交流。' },
        { icon:'fa-circle', color:'#eab308', t:'中吉 · 阳光普照', d:'今天适合一起出门走走，享受阳光。' },
        { icon:'fa-circle', color:'#22c55e', t:'小吉 · 含苞待放', d:'需要一点点耐心，好事多磨。' },
        { icon:'fa-circle', color:'#3b82f6', t:'超吉 · 天降好运', d:'你可能会收到意想不到的惊喜！' },
        { icon:'fa-circle', color:'#a855f7', t:'大吉 · 心想事成', d:'你心里想的那件事，今天会有好消息。' }
    ];

    var LOVE_LETTERS = [
        '从遇见你的那天起，我的世界就变得不一样了。你的笑容像阳光一样温暖了我每一个平凡的日子。我想牵着你的手，走过春夏秋冬。有你在身边，就是最好的时光。',
        '有人说爱情是烟花，绚烂却短暂。但我想说，我对你的爱是细水长流，是每天早上的第一句早安，是深夜里的最后一声晚安。你是我想要用一生去珍惜的人。',
        '其实我有很多话想对你说，但见到你的时候，所有的语言都变得苍白。你就像一颗星星，点亮了我整个夜空。我只希望每个平凡的日子里都有你。',
        '认识你之前，我以为生活就是按部就班。认识你之后，每一天都变成了惊喜。在这个世界上，能勇敢地爱你，是我最骄傲的事。'
    ];

    var DICE_TASKS = ['今晚你洗碗','今晚他洗碗','你去做饭','他去做饭','你去倒垃圾','他去倒垃圾','你给他按摩','他给你按摩','一起做家务','出去吃大餐'];

    var MOODS = [
        { label:'超开心', icon:'fa-face-grin-hearts', score:5 },{ label:'开心', icon:'fa-face-smile', score:4 },
        { label:'一般', icon:'fa-face-meh', score:3 },{ label:'低落', icon:'fa-face-frown', score:2 },
        { label:'难过', icon:'fa-face-sad-tear', score:1 },{ label:'生气', icon:'fa-face-angry', score:1 },
        { label:'恋爱中', icon:'fa-heart', score:5 },{ label:'惊喜', icon:'fa-star', score:5 },
        { label:'疲惫', icon:'fa-face-tired', score:2 },{ label:'温暖', icon:'fa-hand-holding-heart', score:4 },
        { label:'庆祝', icon:'fa-champagne-glasses', score:5 },{ label:'加油', icon:'fa-dumbbell', score:4 }
    ];

    var PET_EMOJIS = ['fa-egg','fa-feather','fa-dove','fa-crow','fa-rainbow'];

    var TABS = [
        { id:'quiz', label:'资格测试', icon:'fa-clipboard-list' },{ id:'games', label:'游乐园', icon:'fa-gamepad' },
        { id:'checklist', label:'每日任务', icon:'fa-check-double' },{ id:'love', label:'爱情运势', icon:'fa-wand-magic-sparkles' },
        { id:'mood', label:'心情日记', icon:'fa-face-smile' },{ id:'pet', label:'恋爱宠物', icon:'fa-paw' },
        { id:'badge', label:'成就勋章', icon:'fa-trophy' }
    ];

    // ==================== 状态 ====================
    var quizState = { idx: 0, score: 0, sel: null };
    var challengeTimer = null;
  // ==================== 导航渲染 ====================
function renderNavTabs() {
    var c = document.getElementById('navTabs');
    if (!c) return;
    c.innerHTML = '';
    TABS.forEach(function(t) {
        var btn = document.createElement('button');
        btn.className = 'nav-tab';
        btn.setAttribute('data-tab', t.id);
        btn.innerHTML = '<i class="fa-solid ' + t.icon + '"></i>' + t.label;
        btn.addEventListener('click', function() { switchTab(t.id); });
        c.appendChild(btn);
    });
}

function switchTab(tabId) {
    document.querySelectorAll('.nav-tab').forEach(function(el) {
        el.classList.toggle('active', el.getAttribute('data-tab') === tabId);
    });
    var content = document.getElementById('tabContents');
    if (!content) return;
    var fns = {
        quiz: renderQuiz, games: renderGames, checklist: renderChecklist,
        love: renderLove, mood: renderMood, pet: renderPet, badge: renderBadges
    };
    if (fns[tabId]) fns[tabId](content);
}

// ==================== 导师 ====================
function renderMentors() {
    var c = document.getElementById('mentorSection');
    if (!c) return;
    c.innerHTML = '';
    MENTORS.forEach(function(m, i) {
        var div = document.createElement('div');
        div.className = 'mentor-card';
        div.innerHTML = '<div class="mentor-avatar bg-gradient-to-br ' + m.color + ' text-white"><i class="fa-solid fa-user"></i></div>'
            + '<div class="font-bold text-sm">' + m.name + '</div>'
            + '<div class="text-[10px] text-gray-400">' + m.title + '</div>'
            + '<div class="text-[11px] text-pink-400 italic mt-2 border-t border-gray-100 dark:border-gray-800 pt-2">"' + m.tip.split('。')[0] + '"</div>';
        div.addEventListener('click', function() { showMentor(i); });
        c.appendChild(div);
    });
}

function showMentor(idx) {
    var m = MENTORS[idx];
    openModal('<div class="text-center mb-4">'
        + '<div class="w-16 h-16 rounded-full bg-gradient-to-br ' + m.color + ' text-white flex items-center justify-center text-xl mx-auto mb-2"><i class="fa-solid fa-user"></i></div>'
        + '<h3 class="font-bold text-lg">' + m.name + '</h3><p class="text-xs text-gray-400">' + m.title + '</p></div>'
        + '<div class="text-sm leading-relaxed text-gray-600 dark:text-gray-300 mb-4">' + m.info + '</div>'
        + '<div class="bg-pink-50 dark:bg-pink-900/20 rounded-xl p-4 text-sm text-pink-700 dark:text-pink-300 italic"><i class="fa-solid fa-quote-left mr-2 opacity-50"></i>' + m.tip + '</div>'
        + '<button class="bf-btn bf-btn-primary w-full justify-center mt-4" onclick="KARESHI.closeModal()"><i class="fa-solid fa-xmark"></i> 关闭</button>');
}

// ==================== QUIZ ====================
function renderQuiz(container) {
    quizState.idx = 0; quizState.score = 0; quizState.sel = null;
    container.innerHTML = '<div class="bf-card">'
        + '<div class="flex items-center gap-2 mb-4"><i class="fa-solid fa-clipboard-list text-pink-500"></i><h3 class="font-bold text-sm">男友资格等级测试</h3></div>'
        + '<p class="text-xs text-gray-400 mb-4">由阿塔尔、高嵩、杭宝联合出题</p>'
        + '<div class="progress-bar mb-4"><div class="progress-fill" id="qBar" style="width:0%"></div></div>'
        + '<div id="qBody"></div></div>';
    renderQuestion();
}

function renderQuestion() {
    if (quizState.idx >= QUIZ.length) { finishQuiz(); return; }
    var q = QUIZ[quizState.idx];
    var bar = document.getElementById('qBar');
    if (bar) bar.style.width = (quizState.idx / QUIZ.length * 100) + '%';
    var body = document.getElementById('qBody');
    if (!body) return;
    var html = '<div class="font-medium text-sm mb-4 p-3 bg-gray-50 dark:bg-gray-900/30 rounded-xl">' + (quizState.idx + 1) + '. ' + q.q + '</div><div class="space-y-2">';
    q.o.forEach(function(o, i) {
        html += '<div class="quiz-option" data-s="' + o.s + '"><span class="text-xs text-gray-400 mr-2 w-5 inline-block">' + String.fromCharCode(65 + i) + '.</span>' + o.t + '</div>';
    });
    html += '</div><div class="flex justify-between items-center mt-5">'
        + '<span class="text-xs text-gray-400 font-mono">' + (quizState.idx + 1) + ' / ' + QUIZ.length + '</span>'
        + '<button class="bf-btn bf-btn-primary bf-btn-sm" id="qNext" disabled>下一题 <i class="fa-solid fa-arrow-right ml-1"></i></button></div>';
    body.innerHTML = html;

    body.querySelectorAll('.quiz-option').forEach(function(el) {
        el.addEventListener('click', function() {
            body.querySelectorAll('.quiz-option').forEach(function(e) { e.classList.remove('selected'); });
            this.classList.add('selected');
            quizState.sel = this;
            var btn = document.getElementById('qNext');
            if (btn) { btn.disabled = false; btn.style.opacity = '1'; }
        });
    });

    var nextBtn = document.getElementById('qNext');
    if (nextBtn) {
        nextBtn.addEventListener('click', function() {
            if (!quizState.sel) return;
            quizState.score += parseInt(quizState.sel.getAttribute('data-s'));
            document.querySelectorAll('.quiz-option').forEach(function(el) {
                el.style.pointerEvents = 'none';
                var s = parseInt(el.getAttribute('data-s'));
                if (s === 10) el.classList.add('correct');
                else if (el === quizState.sel && s < 10) el.classList.add('wrong');
            });
            setTimeout(function() { quizState.idx++; quizState.sel = null; renderQuestion(); }, 800);
        });
    }
}

function finishQuiz() {
    var p = Math.round(quizState.score / (QUIZ.length * 10) * 100);
    Store.setStr('quiz', p.toString());
    var rank, icon, desc;
    if (p >= 90) { rank = '传说级男友'; icon = 'fa-crown'; desc = '你就是男友界的标杆！'; launchConfetti(); }
    else if (p >= 70) { rank = '黄金男友'; icon = 'fa-gem'; desc = '相当优秀，继续保持！'; }
    else if (p >= 50) { rank = '白银男友'; icon = 'fa-leaf'; desc = '还不错，有些地方可以更好。'; }
    else if (p >= 30) { rank = '青铜男友'; icon = 'fa-wrench'; desc = '还需要多用心经营关系。'; }
    else { rank = '见习男友'; icon = 'fa-seedling'; desc = '恋爱是一门功课，慢慢学。'; }
    var bar = document.getElementById('qBar');
    if (bar) bar.style.width = '100%';
    var body = document.getElementById('qBody');
    if (body) {
        body.innerHTML = '<div class="text-center py-6">'
            + '<div class="text-5xl mb-3" style="color:#ec4899"><i class="fa-solid ' + icon + '"></i></div>'
            + '<div class="text-xl font-bold mb-1">' + rank + '</div><div class="text-sm text-gray-400 mb-5">' + desc + '</div>'
            + '<div class="inline-block p-4 bg-yellow-50 dark:bg-yellow-900/10 rounded-xl mb-4">'
            + '<div class="score-number text-3xl">' + p + '</div><div class="text-xs text-gray-400 mt-1">得分 / 100</div></div>'
            + '<div><button class="bf-btn bf-btn-primary" id="resetQuizBtn"><i class="fa-solid fa-rotate mr-1"></i> 重新测试</button></div></div>';
        var resetBtn = document.getElementById('resetQuizBtn');
        if (resetBtn) resetBtn.addEventListener('click', function() { switchTab('quiz'); });
    }
}

// ==================== GAMES ====================
function renderGames(container) {
    var games = [
        { icon:'fa-calendar-alt', name:'约会灵感', desc:'帮你解决今晚去哪', fn:'spinWheelGame' },
        { icon:'fa-heart', name:'契合度计算', desc:'测测你们的天命指数', fn:'openLoveCalc' },
        { icon:'fa-bolt', name:'心动挑战', desc:'10秒狂点测试男友力', fn:'startChallenge' },
        { icon:'fa-dice-d6', name:'情侣骰子', desc:'摇骰子决定谁洗碗', fn:'rollDiceGame' },
        { icon:'fa-comment-dots', name:'情话生成', desc:'一句击中他的心', fn:'genPickup' },
        { icon:'fa-music', name:'恋爱BGM', desc:'根据心情推荐歌曲', fn:'genSong' },
        { icon:'fa-cake-candles', name:'纪念日计算', desc:'在一起多少天了', fn:'openAnnivCalc' },
        { icon:'fa-envelope', name:'情书生成', desc:'替你写好一封信', fn:'genLetter' }
    ];
    container.innerHTML = '<div class="bf-card">'
        + '<div class="flex items-center gap-2 mb-4"><i class="fa-solid fa-gamepad text-purple-500"></i><h3 class="font-bold text-sm">趣味游乐园</h3></div>'
        + '<p class="text-xs text-gray-400 mb-4">点击任意卡片启动</p><div class="grid-2" id="gamesGrid"></div></div>'
        + '<div id="gameResultWrap" class="hidden"><div class="bf-card" id="gameResultContent"></div></div>';
    var grid = document.getElementById('gamesGrid');
    if (!grid) return;
    games.forEach(function(g) {
        var div = document.createElement('div');
        div.className = 'game-card';
        div.innerHTML = '<div class="game-icon"><i class="fa-solid ' + g.icon + '"></i></div>'
            + '<div class="font-semibold text-sm mb-1">' + g.name + '</div>'
            + '<div class="text-xs text-gray-400">' + g.desc + '</div>';
        div.addEventListener('click', function() {
            if (window[g.fn]) window[g.fn]();
        });
        grid.appendChild(div);
    });
}

function showGameResult(html) {
    var wrap = document.getElementById('gameResultWrap');
    if (wrap) { wrap.classList.remove('hidden'); document.getElementById('gameResultContent').innerHTML = html; }
}

// 游戏函数 - 暴露到全局
window.spinWheelGame = function() {
    var idea = DATE_IDEAS[Math.floor(Math.random() * DATE_IDEAS.length)];
    var c = parseInt(Store.getStr('wheelC','0')) + 1;
    Store.setStr('wheelC', c.toString());
    showGameResult('<div class="text-center"><div class="text-3xl mb-2 text-purple-500"><i class="fa-solid fa-calendar-alt"></i></div>'
        + '<div class="font-bold text-base mb-1">' + idea + '</div><div class="text-xs text-gray-400 mb-3">试试这个吧</div>'
        + '<button class="bf-btn bf-btn-primary bf-btn-sm" onclick="spinWheelGame()"><i class="fa-solid fa-rotate mr-1"></i> 换一个</button></div>');
};

window.openLoveCalc = function() {
    openModal('<h3 class="font-bold text-center mb-4"><i class="fa-solid fa-heart text-pink-500 mr-2"></i>爱情契合度</h3>'
        + '<div class="space-y-3">'
        + '<input type="text" id="lcName1" placeholder="你的名字" class="w-full bg-gray-100 dark:bg-[#222] border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-pink-500" maxlength="10">'
        + '<input type="text" id="lcName2" placeholder="他的名字" class="w-full bg-gray-100 dark:bg-[#222] border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-pink-500" maxlength="10">'
        + '<button class="bf-btn bf-btn-primary w-full justify-center" id="calcLoveBtn"><i class="fa-solid fa-heart mr-1"></i> 计算契合度</button>'
        + '<div class="text-center pt-3" id="lcResult"><div class="text-4xl font-bold text-gray-300 dark:text-gray-600">---</div>'
        + '<div class="rainbow-bar mt-3"><div class="rainbow-fill" id="lcBar" style="width:0%"></div></div>'
        + '<div class="text-sm text-gray-400 mt-2" id="lcMsg">输入两个人的名字开始测算</div></div>'
        + '<button class="bf-btn bf-btn-outline w-full justify-center mt-2" onclick="KARESHI.closeModal()">关闭</button></div>');
    setTimeout(function() {
        var btn = document.getElementById('calcLoveBtn');
        if (btn) {
            btn.addEventListener('click', function() {
                var n1 = document.getElementById('lcName1').value.trim() || '你';
                var n2 = document.getElementById('lcName2').value.trim() || '他';
                var h = 0, s = n1 + '\u2665' + n2;
                for (var i = 0; i < s.length; i++) { h = ((h << 5) - h) + s.charCodeAt(i); h |= 0; }
                var sc = Math.abs(h) % 100 + 1;
                var scEl = document.querySelector('#lcResult .text-4xl');
                if (scEl) { scEl.textContent = sc + '%'; scEl.style.color = sc >= 80 ? '#ec4899' : sc >= 50 ? '#eab308' : '#3b82f6'; }
                var bar = document.getElementById('lcBar');
                if (bar) bar.style.width = sc + '%';
                var msgEl = document.getElementById('lcMsg');
                if (msgEl) {
                    var msg = sc >= 90 ? '天生一对，命中注定！' : sc >= 75 ? '非常契合，好好珍惜！' : sc >= 50 ? '还不错，用心经营会更好。' : sc >= 30 ? '需要多磨合，给彼此时间。' : '可能更适合做朋友。';
                    msgEl.textContent = msg;
                }
            });
        }
    }, 100);
};

window.startChallenge = function() {
    var cnt = 0, tLeft = 10;
    if (challengeTimer) { clearInterval(challengeTimer); challengeTimer = null; }
    showGameResult('<div class="text-center"><div class="text-2xl mb-2 text-pink-500"><i class="fa-solid fa-bolt"></i></div>'
        + '<div class="font-bold text-sm mb-3">10秒心动挑战</div><div class="text-5xl font-bold text-pink-500 mb-3" id="chCnt">0</div>'
        + '<button class="bf-btn bf-btn-primary" id="chBtn"><i class="fa-solid fa-hand-pointer mr-1"></i> 狂点我！</button>'
        + '<div class="text-xs text-gray-400 mt-3" id="chTimer">剩余 10 秒</div></div>');
    setTimeout(function() {
        var btn = document.getElementById('chBtn');
        if (btn) {
            btn.addEventListener('click', function() {
                cnt++; var el = document.getElementById('chCnt');
                if (el) el.textContent = cnt;
                if (cnt % 15 === 0) launchConfetti();
            });
        }
    }, 50);
    challengeTimer = setInterval(function() {
        tLeft--;
        var timer = document.getElementById('chTimer');
        if (timer) timer.textContent = '剩余 ' + tLeft + ' 秒';
        if (tLeft <= 0) {
            clearInterval(challengeTimer); challengeTimer = null;
            var btn = document.getElementById('chBtn');
            if (btn) { btn.disabled = true; btn.style.opacity = '0.5'; }
            var msg = cnt >= 30 ? '超人男友！' + cnt + '次点击！' : cnt >= 20 ? '太厉害了！' + cnt + '次！' : cnt >= 10 ? '不错！' + cnt + '次！' : cnt + '次，再练练！';
            var timerEl = document.getElementById('chTimer');
            if (timerEl) timerEl.innerHTML = '<div class="text-yellow-500 font-bold mt-2">' + msg + '</div>';
        }
    }, 1000);
};

window.rollDiceGame = function() {
    var d1 = Math.floor(Math.random() * 6) + 1, d2 = Math.floor(Math.random() * 6) + 1;
    var emj = ['fa-dice-one','fa-dice-two','fa-dice-three','fa-dice-four','fa-dice-five','fa-dice-six'];
    var task = DICE_TASKS[(d1 + d2 - 2) % DICE_TASKS.length];
    showGameResult('<div class="text-center"><div class="flex justify-center items-center gap-3 text-2xl mb-3 text-purple-500">'
        + '<i class="fa-solid ' + emj[d1-1] + '"></i> <span class="text-gray-400">+</span> <i class="fa-solid ' + emj[d2-1] + '"></i> <span class="text-gray-400">=</span> <span class="text-3xl font-bold">' + (d1+d2) + '</span></div>'
        + '<div class="font-bold text-sm text-yellow-500 mb-3">' + task + '</div>'
        + '<button class="bf-btn bf-btn-primary bf-btn-sm" onclick="rollDiceGame()"><i class="fa-solid fa-rotate mr-1"></i> 再摇一次</button></div>');
};

window.genPickup = function() {
    var line = PICKUP_LINES[Math.floor(Math.random() * PICKUP_LINES.length)];
    var c = parseInt(Store.getStr('pickupC','0')) + 1;
    Store.setStr('pickupC', c.toString());
    showGameResult('<div class="text-center"><div class="text-pink-500 mb-2"><i class="fa-solid fa-quote-left fa-2x"></i></div>'
        + '<div class="text-sm italic mb-3 leading-relaxed px-2">"' + line + '"</div>'
        + '<div class="text-[10px] text-gray-400 mb-3">已生成 ' + c + ' 句情话</div>'
        + '<button class="bf-btn bf-btn-primary bf-btn-sm" onclick="genPickup()"><i class="fa-solid fa-rotate mr-1"></i> 再来一句</button></div>');
};

window.genSong = function() {
    var s = SONGS[Math.floor(Math.random() * SONGS.length)];
    showGameResult('<div class="text-center"><div class="text-2xl mb-2 text-purple-500"><i class="fa-solid fa-music"></i></div>'
        + '<div class="font-bold text-sm mb-1">' + s.n + '</div><div class="text-[11px] text-gray-400 mb-1">很适合 <span class="text-pink-400">' + s.m + '</span> 的时候听</div>'
        + '<button class="bf-btn bf-btn-primary bf-btn-sm mt-2" onclick="genSong()"><i class="fa-solid fa-rotate mr-1"></i> 换一首</button></div>');
};

window.genLetter = function() {
    var letter = LOVE_LETTERS[Math.floor(Math.random() * LOVE_LETTERS.length)];
    showGameResult('<div class="text-center"><div class="text-pink-500 mb-2"><i class="fa-solid fa-envelope fa-2x"></i></div>'
        + '<div class="text-xs italic mb-3 leading-relaxed text-gray-600 dark:text-gray-300 px-2">"' + letter + '"</div>'
        + '<div class="flex gap-2 justify-center">'
        + '<button class="bf-btn bf-btn-primary bf-btn-sm" onclick="copyLetter(\'' + letter.replace(/'/g,"\\'") + '\')"><i class="fa-regular fa-copy mr-1"></i> 复制</button>'
        + '<button class="bf-btn bf-btn-outline bf-btn-sm" onclick="genLetter()"><i class="fa-solid fa-rotate mr-1"></i> 换一封</button></div></div>');
    window.copyLetter = function(text) {
        if (navigator.clipboard) {
            navigator.clipboard.writeText(text).then(function() {
                showGameResult('<div class="text-center text-sm"><i class="fa-regular fa-circle-check text-green-500 mr-1"></i>已复制到剪贴板</div>');
                setTimeout(function() { var wrap = document.getElementById('gameResultWrap'); if (wrap) wrap.classList.add('hidden'); }, 2000);
            });
        }
    };
};

window.openAnnivCalc = function() {
    openModal('<h3 class="font-bold text-center mb-4"><i class="fa-solid fa-cake-candles text-pink-500 mr-2"></i>纪念日计算</h3>'
        + '<div class="text-center space-y-3"><p class="text-xs text-gray-400">输入你们在一起的日期</p>'
        + '<input type="date" id="annivDate" class="w-full bg-gray-100 dark:bg-[#222] border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-pink-500">'
        + '<button class="bf-btn bf-btn-primary w-full justify-center" id="calcAnnivBtn"><i class="fa-solid fa-calculator mr-1"></i> 计算</button>'
        + '<div id="annivResult" class="text-sm leading-relaxed py-2"></div>'
        + '<button class="bf-btn bf-btn-outline w-full justify-center" onclick="KARESHI.closeModal()">关闭</button></div>');
    setTimeout(function() {
        var btn = document.getElementById('calcAnnivBtn');
        if (btn) {
            btn.addEventListener('click', function() {
                var ds = document.getElementById('annivDate').value;
                if (!ds) { document.getElementById('annivResult').innerHTML = '<span class="text-pink-500 text-xs">请选择日期</span>'; return; }
                var start = new Date(ds), now = new Date();
                var diff = Math.floor((now - start) / (1000 * 60 * 60 * 24));
                if (diff < 0) { document.getElementById('annivResult').innerHTML = '<span class="text-xs">日期还没到呢</span>'; return; }
                var nextY = new Date(start);
                nextY.setFullYear(start.getFullYear() + 1);
                while (nextY <= now) nextY.setFullYear(nextY.getFullYear() + 1);
                var d2a = Math.floor((nextY - now) / (1000 * 60 * 60 * 24));
                document.getElementById('annivResult').innerHTML = '<div class="space-y-1">'
                    + '<div>已经在一起 <strong class="text-pink-500 text-lg">' + diff + '</strong> 天</div>'
                    + '<div>距离周年纪念还有 <strong class="text-yellow-500">' + d2a + '</strong> 天</div>'
                    + '<div class="text-[10px] text-gray-400 mt-2">' + (diff > 365 ? '走过一年以上了，不容易！' : '还在热恋期，好好珍惜~') + '</div></div>';
            });
        }
    }, 100);
};

    // ==================== CHECKLIST ====================
    function renderChecklist(container) {
        var done = Store.get('done', []), score = 0;
        done.forEach(function(id) {
            var task = CHECKLIST.find(function(t) { return t.id === id; });
            if (task) score += task.p;
        });
        var lv = score >= 50 ? '钻石男友' : score >= 30 ? '黄金男友' : score >= 15 ? '白银男友' : '见习男友';
        var lvIcon = score >= 50 ? 'fa-gem' : score >= 30 ? 'fa-star' : score >= 15 ? 'fa-medal' : 'fa-seedling';
        container.innerHTML = '<div class="bf-card">'
            + '<div class="flex items-center gap-2 mb-4"><i class="fa-solid fa-check-double text-green-500"></i><h3 class="font-bold text-sm">每日任务</h3></div>'
            + '<div class="flex items-center gap-4 p-3 bg-yellow-50/50 dark:bg-yellow-900/10 border border-yellow-200/50 dark:border-yellow-900/30 rounded-xl mb-4">'
            + '<div><div class="score-number">' + score + '</div><div class="text-[10px] text-gray-400">男友积分</div></div>'
            + '<div class="flex-1 text-right"><div class="text-[10px] text-gray-400">等级</div>'
            + '<div class="text-sm font-bold"><i class="fa-solid ' + lvIcon + ' text-yellow-500 mr-1"></i>' + lv + '</div></div></div>'
            + '<div class="space-y-1" id="clBody"></div>'
            + '<button class="bf-btn bf-btn-outline w-full justify-center mt-4" id="resetTasksBtn"><i class="fa-solid fa-rotate mr-1"></i> 重置所有任务</button></div>';
        var body = document.getElementById('clBody');
        if (body) {
            CHECKLIST.forEach(function(t) {
                var isDone = done.indexOf(t.id) >= 0;
                var div = document.createElement('div');
                div.className = 'chk-item' + (isDone ? ' done' : '');
                div.innerHTML = '<div class="box">' + (isDone ? '<i class="fa-solid fa-check text-[8px]"></i>' : '') + '</div>'
                    + '<div class="label text-sm flex-1">' + t.l + '</div>'
                    + '<div class="text-[11px] text-yellow-500 font-mono">+' + t.p + '</div>';
                div.addEventListener('click', function() {
                    var done2 = Store.get('done', []);
                    var idx = done2.indexOf(t.id);
                    if (idx >= 0) done2.splice(idx, 1); else done2.push(t.id);
                    Store.set('done', done2);
                    switchTab('checklist');
                });
                body.appendChild(div);
            });
        }
        var resetBtn = document.getElementById('resetTasksBtn');
        if (resetBtn) resetBtn.addEventListener('click', function() { if (confirm('确定要重置吗？')) { Store.set('done', []); switchTab('checklist'); } });
    }

    // ==================== LOVE ====================
    function renderLove(container) {
        var f = FORTUNES[Math.floor(Math.random() * FORTUNES.length)];
        var w = WISDOM[Math.floor(Math.random() * WISDOM.length)];
        var qs = parseInt(Store.getStr('quiz','0'));
        var dc = Store.get('done',[]).length;
        var mc = Store.get('moods',[]).length;
        var bf = Math.min(Math.round(qs * 0.4 + dc * 5 * 0.4 + Math.min(mc * 5, 50) * 0.2), 100);
        container.innerHTML = '<div class="grid-2">'
            + '<div class="bf-card"><div class="flex items-center gap-2 mb-3"><i class="fa-solid fa-wand-magic-sparkles text-pink-500"></i><h3 class="font-bold text-sm">今日爱情运势</h3></div>'
            + '<div class="text-center"><div class="flex justify-center mb-2"><i class="fa-solid ' + f.icon + '" style="color:' + f.color + ';font-size:2rem"></i></div>'
            + '<div class="font-bold text-sm">' + f.t + '</div><div class="text-xs text-gray-400 mt-1">' + f.d + '</div>'
            + '<button class="bf-btn bf-btn-primary bf-btn-sm mt-4" onclick="switchTab(\'love\')"><i class="fa-solid fa-rotate mr-1"></i> 换一个</button></div></div>'
            + '<div class="bf-card"><div class="flex items-center gap-2 mb-3"><i class="fa-solid fa-quote-right text-purple-500"></i><h3 class="font-bold text-sm">恋爱箴言</h3></div>'
            + '<div class="text-center"><div class="text-sm italic leading-relaxed text-gray-600 dark:text-gray-300 mb-2">"' + w.t + '"</div>'
            + '<div class="text-xs text-gray-400">—— ' + w.a + '</div>'
            + '<button class="bf-btn bf-btn-primary bf-btn-sm mt-4" onclick="switchTab(\'love\')"><i class="fa-solid fa-rotate mr-1"></i> 换一句</button></div></div></div>'
            + '<div class="bf-card"><div class="flex items-center gap-2 mb-3"><i class="fa-solid fa-chart-line text-yellow-500"></i><h3 class="font-bold text-sm">男友力综合评估</h3></div>'
            + '<div class="text-center"><div class="text-5xl font-bold mb-2" style="background:linear-gradient(135deg,#ec4899,#a855f7,#3b82f6);-webkit-background-clip:text;-webkit-text-fill-color:transparent">' + bf + '</div>'
            + '<div class="text-xs text-gray-400 mb-3">综合男友力评分</div>'
            + '<div class="rainbow-bar max-w-xs mx-auto"><div class="rainbow-fill" style="width:' + bf + '%"></div></div>'
            + '<button class="bf-btn bf-btn-gold bf-btn-sm mt-4" onclick="switchTab(\'love\')"><i class="fa-solid fa-rotate mr-1"></i> 重新评估</button></div></div>';
    }

    // ==================== MOOD ====================
    function renderMood(container) {
        var moods = Store.get('moods', []);
        var today = new Date().toISOString().split('T')[0];
        var todayMood = moods.find(function(m) { return m.date === today; });
        container.innerHTML = '<div class="bf-card">'
            + '<div class="flex items-center gap-2 mb-4"><i class="fa-solid fa-face-smile text-yellow-500"></i><h3 class="font-bold text-sm">心情日记</h3></div>'
            + '<p class="text-xs text-gray-400 mb-4">记录每天的心情，好心情会触发彩蛋</p>'
            + '<div class="grid-4" id="moodGrid"></div>'
            + '<div class="text-center mt-5"><div class="text-xs text-gray-400 mb-2">近期心情记录</div>'
            + '<div class="flex gap-2 justify-center flex-wrap" id="moodHistory">'
            + (moods.length === 0 ? '<span class="text-xs text-gray-400">还没有记录</span>'
                : moods.slice(-14).reverse().map(function(m) { return '<span class="text-sm opacity-60 hover:opacity-100 transition-opacity" title="' + m.date + ' ' + m.label + '"><i class="fa-solid ' + m.icon + '"></i></span>'; }).join(''))
            + '</div></div></div>';
        var grid = document.getElementById('moodGrid');
        if (grid) {
            MOODS.forEach(function(m) {
                var div = document.createElement('div');
                div.className = 'mood-btn' + (todayMood && todayMood.icon === m.icon ? ' active' : '');
                div.innerHTML = '<div class="text-lg mb-1"><i class="fa-solid ' + m.icon + '"></i></div><div class="text-[10px] text-gray-400">' + m.label + '</div>';
                div.addEventListener('click', function() {
                    var moods2 = Store.get('moods', []);
                    var today2 = new Date().toISOString().split('T')[0];
                    var tr = moods2.find(function(x) { return x.date === today2; });
                    if (tr) { tr.icon = m.icon; tr.score = m.score; tr.label = m.label; }
                    else { moods2.push({ date:today2, icon:m.icon, score:m.score, label:m.label }); }
                    Store.set('moods', moods2);
                    if (m.score >= 4) launchConfetti();
                    grid.querySelectorAll('.mood-btn').forEach(function(el) { el.classList.remove('active'); });
                    div.classList.add('active');
                    var hist = document.getElementById('moodHistory');
                    if (hist) {
                        var allMoods = Store.get('moods', []);
                        hist.innerHTML = allMoods.length === 0 ? '<span class="text-xs text-gray-400">还没有记录</span>'
                            : allMoods.slice(-14).reverse().map(function(x) { return '<span class="text-sm opacity-60 hover:opacity-100 transition-opacity" title="' + x.date + ' ' + x.label + '"><i class="fa-solid ' + x.icon + '"></i></span>'; }).join('');
                    }
                });
                grid.appendChild(div);
            });
        }
    }

    // ==================== PET ====================
    function renderPet(container) {
        var h = parseInt(Store.getStr('petH','60')), hu = parseInt(Store.getStr('petHu','50')), e = parseInt(Store.getStr('petE','70')), st = parseInt(Store.getStr('petSt','0'));
        container.innerHTML = '<div class="bf-card">'
            + '<div class="flex items-center gap-2 mb-4"><i class="fa-solid fa-paw text-pink-500"></i><h3 class="font-bold text-sm">恋爱宠物 · 小彩虹</h3></div>'
            + '<div class="text-center"><div class="pet-emoji text-purple-500" id="petEmoji"><i class="fa-solid ' + PET_EMOJIS[st] + '"></i></div>'
            + '<div class="font-bold text-sm mb-1">小彩虹</div><div class="text-[10px] text-gray-400 mb-4">点击它会开心</div>'
            + '<div class="flex justify-center gap-5 mb-4">'
            + '<div class="text-center"><div class="text-[11px]">亲密度</div><div class="pet-stat-bar"><div class="pet-stat-fill" id="petHBar" style="width:' + h + '%;background:linear-gradient(90deg,#ec4899,#a855f7)"></div></div></div>'
            + '<div class="text-center"><div class="text-[11px]">饱腹度</div><div class="pet-stat-bar"><div class="pet-stat-fill" id="petHuBar" style="width:' + hu + '%;background:linear-gradient(90deg,#eab308,#f97316)"></div></div></div>'
            + '<div class="text-center"><div class="text-[11px]">活力值</div><div class="pet-stat-bar"><div class="pet-stat-fill" id="petEBar" style="width:' + e + '%;background:linear-gradient(90deg,#3b82f6,#22c55e)"></div></div></div></div>'
            + '<div class="flex gap-2 justify-center flex-wrap" id="petActions"></div>'
            + '<div id="petMsg" class="text-xs text-pink-400 mt-3 min-h-[1.2em] transition-all"></div></div></div>';
        var actions = document.getElementById('petActions');
        if (actions) {
            var acts = [{ id:'feed', icon:'fa-utensils', label:'喂食' },{ id:'play', icon:'fa-baseball', label:'玩耍' },{ id:'sleep', icon:'fa-bed', label:'睡觉' },{ id:'clean', icon:'fa-soap', label:'清洁' }];
            acts.forEach(function(a) {
                var btn = document.createElement('button');
                btn.className = 'bf-btn bf-btn-primary bf-btn-sm';
                btn.innerHTML = '<i class="fa-solid ' + a.icon + ' mr-1"></i>' + a.label;
                btn.addEventListener('click', function() { petAction(a.id); });
                actions.appendChild(btn);
            });
        }
        var emoji = document.getElementById('petEmoji');
        if (emoji) emoji.addEventListener('click', function() { petAction('pet'); });
    }

    function petAction(act) {
        var h = parseInt(Store.getStr('petH','60')), hu = parseInt(Store.getStr('petHu','50')), e = parseInt(Store.getStr('petE','70')), st = parseInt(Store.getStr('petSt','0'));
        var em = document.getElementById('petEmoji'), msg = document.getElementById('petMsg');
        if (act === 'feed') {
            hu = Math.min(100, hu + 20); h = Math.min(100, h + 5); e = Math.min(100, e + 5);
            if (msg) msg.textContent = '小彩虹吃了一顿，好满足~';
            if (em) { em.className = 'pet-emoji eat text-purple-500'; }
        } else if (act === 'play') {
            h = Math.min(100, h + 15); e = Math.max(0, e - 10); hu = Math.max(0, hu - 5);
            if (msg) msg.textContent = '和小彩虹玩耍，它好开心！';
            if (em) { em.className = 'pet-emoji happy text-purple-500'; }
            if (h >= 80 && st < 4) { st++; Store.setStr('petSt', st.toString()); if (em) em.innerHTML = '<i class="fa-solid ' + PET_EMOJIS[st] + '"></i>'; }
        } else if (act === 'sleep') {
            e = Math.min(100, e + 25); h = Math.min(100, h + 3); hu = Math.max(0, hu - 3);
            if (msg) msg.textContent = '小彩虹睡着了~ zzz';
            if (em) { em.className = 'pet-emoji text-purple-500'; em.style.filter = 'grayscale(0.5)'; }
        } else if (act === 'clean') {
            h = Math.min(100, h + 8);
            if (msg) msg.textContent = '小彩虹变得干干净净！';
            if (em) { em.className = 'pet-emoji happy text-purple-500'; }
        } else if (act === 'pet') {
            h = Math.min(100, h + 3);
            if (msg) msg.textContent = '小彩虹蹭了蹭你的手~';
            if (em) { em.className = 'pet-emoji happy text-purple-500'; }
        }
        Store.setStr('petH', h.toString()); Store.setStr('petHu', hu.toString()); Store.setStr('petE', e.toString());
        var hBar = document.getElementById('petHBar'), huBar = document.getElementById('petHuBar'), eBar = document.getElementById('petEBar');
        if (hBar) hBar.style.width = h + '%'; if (huBar) huBar.style.width = hu + '%'; if (eBar) eBar.style.width = e + '%';
        setTimeout(function() { if (em) { em.className = 'pet-emoji text-purple-500'; em.style.filter = ''; } if (msg) msg.textContent = ''; }, 1200);
    }

    function decayPet() {
        var hu = parseInt(Store.getStr('petHu','50')), h = parseInt(Store.getStr('petH','60')), e = parseInt(Store.getStr('petE','70'));
        Store.setStr('petHu', Math.max(0, hu - 2).toString());
        Store.setStr('petH', Math.max(0, h - 1).toString());
        Store.setStr('petE', Math.max(0, e - 1).toString());
    }

    // ==================== BADGES ====================
    function renderBadges(container) {
        container.innerHTML = '<div class="bf-card">'
            + '<div class="flex items-center gap-2 mb-4"><i class="fa-solid fa-trophy text-yellow-500"></i><h3 class="font-bold text-sm">成就勋章</h3></div>'
            + '<p class="text-xs text-gray-400 mb-4">完成任务自动解锁</p>'
            + '<div class="flex gap-3 flex-wrap justify-center" id="badgeContainer"></div></div>';
        var bc = document.getElementById('badgeContainer');
        if (bc) {
            BADGES.forEach(function(b) {
                var ok = b.c();
                var div = document.createElement('div');
                div.className = 'badge-item ' + (ok ? 'unlocked' : 'locked');
                div.innerHTML = '<i class="fa-solid ' + b.icon + ' mr-1"></i>' + b.n + '<br><span class="text-[10px] opacity-60">' + b.d + '</span>';
                bc.appendChild(div);
            });
        }
    }

    // ==================== EVENTS ====================
    function renderEvents() {
        var list = document.getElementById('events-list');
        if (!list) return;
        var now = new Date();
        var events = [
            { name:'周末', date: nextDay(6) },
            { name:'月底', date: new Date(now.getFullYear(), now.getMonth() + 1, 0) },
            { name:'年底', date: new Date(now.getFullYear(), 11, 31) }
        ];
        list.innerHTML = '';
        events.forEach(function(ev) {
            var diff = Math.ceil((ev.date - now) / (1000 * 60 * 60 * 24));
            if (diff < 0) diff = 0;
            var cls = diff <= 1 ? 'urgent' : diff <= 7 ? 'soon' : diff <= 30 ? 'normal' : 'far';
            var div = document.createElement('div');
            div.className = 'event-item';
            div.innerHTML = '<span class="countdown-badge ' + cls + '">' + diff + '天</span>'
                + '<span class="countdown-event-name">' + ev.name + '</span>'
                + '<span class="countdown-date-label">' + (ev.date.getMonth()+1) + '/' + ev.date.getDate() + '</span>';
            list.appendChild(div);
        });
    }

    function nextDay(dow) {
        var now = new Date(), d = new Date(now);
        d.setDate(d.getDate() + (dow + 7 - d.getDay()) % 7);
        if (d <= now) d.setDate(d.getDate() + 7);
        return d;
    }

    // ==================== MODAL ====================
    function openModal(html) {
        var overlay = document.getElementById('modalOverlay');
        document.getElementById('modalContent').innerHTML = html;
        overlay.classList.remove('hidden');
        overlay.style.display = 'flex';
        setTimeout(function() { overlay.style.opacity = '1'; }, 10);
    }

    function closeModal() {
        var overlay = document.getElementById('modalOverlay');
        overlay.style.opacity = '0';
        setTimeout(function() { overlay.classList.add('hidden'); overlay.style.display = 'none'; }, 300);
    }

    // ==================== CONFETTI ====================
    function launchConfetti() {
        var c = document.createElement('div');
        c.className = 'confetti-container';
        document.body.appendChild(c);
        var colors = ['#ec4899','#a855f7','#3b82f6','#eab308','#22c55e','#f97316','#ef4444'];
        for (var i = 0; i < CFG.confettiCount; i++) {
            var p = document.createElement('div');
            p.className = 'confetti-piece';
            p.style.left = Math.random() * 100 + '%';
            p.style.background = colors[Math.floor(Math.random() * colors.length)];
            p.style.width = (6 + Math.random() * 6) + 'px';
            p.style.height = (6 + Math.random() * 6) + 'px';
            p.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
            p.style.animationDuration = (2 + Math.random() * 3) + 's';
            p.style.animationDelay = Math.random() * 0.5 + 's';
            c.appendChild(p);
        }
        setTimeout(function() { c.remove(); }, 5000);
    }

    // ==================== INIT ====================
    function init() {
        initTheme();
        renderNavTabs();
        renderMentors();
        switchTab('quiz');
        renderEvents();
        var mascotBtn = document.getElementById('mascotBtn');
        if (mascotBtn) mascotBtn.addEventListener('click', function() {
            var panel = document.getElementById('events-panel');
            if (!panel) return;
            panel.classList.toggle('hidden');
            panel.classList.toggle('scale-0');
            panel.classList.toggle('opacity-0');
            if (!panel.classList.contains('hidden')) renderEvents();
        });
        setInterval(decayPet, CFG.petDecayInterval);
    }

    // 暴露给全局
    KARESHI.closeModal = closeModal;

    // 启动
    document.addEventListener('DOMContentLoaded', init);

})();
