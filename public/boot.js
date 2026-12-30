/* 首帧防闪：在样式与主脚本生效前，按上次启动缓存先隐藏侧边栏或为右侧大纲预留宽度。
   同步加载、零依赖；任何异常都直接忽略，不能影响后续启动。 */
(function () {
  try {
    var storage = window.localStorage;
    if (!storage) return;
    var root = document.documentElement;
    var app = root.dataset.app;
    var viewport = window.innerWidth || 0;
    var sidebarHidden =
      storage.getItem(app + ":boot-sidebar") === "0" || (viewport > 0 && viewport <= 610);
    if (sidebarHidden) root.classList.add("boot-sidebar-hidden");
    // 缓存宽度只接受已保存的 180–520 整数，非法或缺失时按默认 248
    var width = 248;
    var rawWidth = storage.getItem(app + ":boot-sidebar-width");
    if (rawWidth !== null && /^\d+$/.test(rawWidth)) {
      var parsed = parseInt(rawWidth, 10);
      if (parsed >= 180 && parsed <= 520) width = parsed;
    }
    // 左栏展开时先给出真实宽度，避免样式表在首帧退回默认值造成错位
    if (!sidebarHidden) root.style.setProperty("--boot-sidebar-width", width + "px");
    // 与 src/ui/sidebarState.ts 的 OUTLINE_DOCK_WIDTH + OUTLINE_MIN_STAGE_WIDTH 保持一致（208 + 760 = 968）
    if (storage.getItem(app + ":boot-outline-dock") === "right") {
      var left = sidebarHidden ? 0 : Math.min(width, 0.45 * viewport);
      if (viewport > 610 && viewport - left >= 968) root.classList.add("boot-outline-right");
    }
  } catch {
    // 无痕模式、本地存储被禁用或缓存损坏时跳过首帧防闪
  }
})();
