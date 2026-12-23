/* 首帧防闪：在样式与主脚本生效前，按上次启动缓存先隐藏侧边栏。
   同步加载、零依赖；任何异常都直接忽略，不能影响后续启动。 */
(function () {
  try {
    var storage = window.localStorage;
    if (!storage) return;
    var root = document.documentElement;
    if (storage.getItem(root.dataset.app + ":boot-sidebar") === "0")
      root.classList.add("boot-sidebar-hidden");
  } catch {
    // 无痕模式或本地存储被禁用时跳过首帧防闪
  }
})();
