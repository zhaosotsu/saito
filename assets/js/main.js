// 入口：按依赖顺序初始化
(function() {
    // 1. 主题（立即执行，theme.js 已自执行）
    // 2. 搜索绑定（search.js 已自执行）
    // 3. 加载日历数据（完成后会自动触发看板娘按钮注入和日程渲染）
    initCloudCalendar();
})();
