<p align="center">
  <img src="public/icons/icon.svg" width="64" alt="Blue Editor">
</p>

<h1 align="center">Blue Editor</h1>

<p align="center">
  轻快的本地 Markdown 编辑器，所见即所得，写完就能排版发布<br>
  Chromium 桌面端 PWA（Chrome / Edge）· ProseMirror · 离线可用（约 2 MB 预缓存）
</p>

<p align="center">
  <a href="https://github.com/betterblueblue/blue-editor/releases/latest"><img src="https://img.shields.io/github/v/release/betterblueblue/blue-editor?style=flat-square&label=Latest%20Release&color=2f5bd6" alt="Latest Release"></a>
  <img src="https://img.shields.io/badge/PWA-Chrome%20%7C%20Edge%20Desktop-2f5bd6?style=flat-square" alt="Chrome and Edge Desktop PWA">
  <img src="https://img.shields.io/github/license/betterblueblue/blue-editor?style=flat-square&color=2f5bd6" alt="MIT License">
</p>

<div align="center">

简体中文 · [English](README.en.md)

</div>

<p align="center">
  <a href="#核心特性">核心特性</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#使用与安装">使用与安装</a> ·
  <a href="#常用快捷键">快捷键</a> ·
  <a href="#开发构建">开发构建</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

![Blue Editor v1.3.0 实机演示：「开卷」书页感界面、六套重绘皮肤切换、排版浮层与所见即所得写作](docs/screenshots/demo.gif)

## 核心特性

Blue Editor 是面向桌面端 Chromium 浏览器（Chrome / Edge）的本地 Markdown PWA 应用。它通过浏览器原生的 File System Access API 直接打开并读写本地文件夹，不用注册，文档也不会上传云端；离线预缓存约 2 MB，可一键安装为独立桌面窗口，断网也能写。

### 两种写作模式

在音乐播放器里，找歌、整理曲库时看歌单列表，想好好听一首歌，就切到黑胶唱片播放页。换了画面，歌还在接着放。Blue Editor 借了这个思路：整理资料时顺手的工具，写到兴头上，不必一直摆在眼前。

**日常工作台**就像歌单列表，适合边查边写。工具栏只留常用操作，侧栏顶部一行就能切换多级文件树、工作区搜索和可折叠的文章大纲。整理资料时可以直接搜笔记，改长文结构时点大纲里的标题就能跳到那一节。

右下角的「写作偏好」可以调行距、选版心（紧凑、适中、宽敞），也可以分别开关专注和打字机模式。按 `Ctrl+\` 并排查看正文和 Markdown 源码，两栏同步滚动。拖动中线可将左栏宽度调到 28%～72%，双击中线恢复左右等宽。

按 `F11` 进入**沉浸模式**，就像切到唱片播放页。侧栏收起，纸页缓缓移到中央，光标所在行还停在屏幕原来的高度，接着写就好。进出时，正文行宽和调好的分屏比例都不变，也不影响专注模式。

宽屏上，纸页两侧可选「晨雾」或「书案」。滚动时，两侧景色不动，只有文章在动。停下来，滚动条就会自动隐藏。遇到宽表格或代码块里特别长的行，它们会自动向两侧展开。暗色主题下，顶栏下沿洒下一道静止的柔光。

### 写到一半，翻回前文

- **大纲目录**：在任意模式按 `Ctrl+J`（macOS 用 `Cmd+J`），或在沉浸模式点左上角的「大纲目录」。点章节标题即可跳转，没有标题的随手记可以按段首原句跳转。也可以用 `↑` `↓` 选择，按 `Enter` 跳转，按 `Esc` 关闭。

### 六套东方文房皮肤

浅色有青瓷、笺纸和刊物。暗色从冷到暖，深靛用冷蓝，玄石用中性的哑光炭灰，新版松烟以茶褐色暖墨为底，点缀松脂般的琥珀色。将鼠标移到底栏调色盘上即可预览，也可以跟随系统切换明暗。

### 从草稿到发布

- **本地时光机**：自动保存草稿，最多保留 50 份历史快照。恢复前可以逐行对比增删内容。编辑器也会留意其他程序对文件的修改。
- **所见即所得**：输入 `/` 插入内容块，选中文字即可添加链接，也支持直接粘贴或插入本地图片到当前工作区。KaTeX 实时预览公式，代码块支持语法高亮。中文标点和空格可以一键整理，按 `Ctrl+Z` 整批撤回。
- **一稿多发**：先在 375 px 宽的手机视图里检查排版，再一键复制到微信公众号、知乎或掘金。公众号版会把外链转成脚注。选中一段话还能生成 2× 高清 PNG 金句卡片，方便发到小红书或朋友圈。
- **导出文件**：无需安装 Office 或 Pandoc，支持直接导出 Word（`.docx`）、单文件 HTML 和 Markdown 副本（`.md`），也可通过浏览器打印对话框（`window.print()`，建议取消勾选页眉页脚）导出 PDF。

## 界面预览

<table>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/hero-editor.png" alt="青瓷 Porcelain · 「开卷」书页感纸页、文章题头与单层顶栏"><br><sub>青瓷 Porcelain · 「开卷」书页感纸页、文章题头与单层顶栏</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/themes-gallery.png" alt="六套重绘皮肤 · 青瓷 / 笺纸 / 刊物 / 深靛 / 玄石 / 松烟与胶囊开关设置"><br><sub>六套重绘皮肤 · 青瓷 / 笺纸 / 刊物 / 深靛 / 玄石 / 松烟与胶囊开关设置</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/dark-split.png" alt="深靛 Midnight · 左右实时对照分屏"><br><sub>深靛 Midnight · 左右实时对照分屏</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/publish-workbench.png" alt="一稿多发 · 手机框 375px 实时预览与导出"><br><sub>一稿多发 · 手机框 375px 实时预览与导出</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/quote-card.png" alt="松烟 Pine Ink · 2× 高清 6 种风格金句卡片"><br><sub>松烟 Pine Ink · 2× 高清 6 种风格金句卡片</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/help-guide.png" alt="F1 · 交互式功能速查"><br><sub><code>F1</code> · 交互式功能速查</sub></td>
  </tr>
</table>

## 使用与安装

### 浏览器要求

请使用桌面端最新版 Chromium 内核浏览器（Chrome / Edge），需要支持 File System Access API 才能直接读写本地工作区文件夹。

### 安装为桌面应用（推荐）

打开部署好的站点（或本地运行 `pnpm preview`），点击浏览器地址栏右侧的「安装」图标，即可将 Blue Editor 安装为独立的桌面 PWA 窗口。静态资源会缓存在本地，断网刷新也能继续打开和写作；有新版本时，应用内会提示一键刷新更新。

### 纯工作区文件夹模式

- 点击「打开文件夹」（`Ctrl+O` / `Alt+O`）或直接将本地文件夹拖入窗口，即可开启写作工作区。所有 Markdown 文档与相对路径图片都会留在原文件夹内，不会离开你的电脑。
- 浏览器刷新或重启后，只需在侧栏恢复卡片点一下，就能一键续期目录读写权限。
- 将 `.md` 文件拖入编辑器窗口时，会自动导入到当前工作区。

### 自行部署（支持任意子路径）

默认执行 `pnpm build` 会生成使用 `./` 相对路径的静态产物 `dist/`，可直接托管到站点根目录或任意子路径。若需为固定子路径构建（例如 `/blue-editor/`），执行：

```bash
VITE_BASE=/blue-editor/ pnpm build
```

（同样支持 `BASE_PATH` 环境变量。）

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+O` / `Alt+O` | 打开本地文件夹作为工作区 |
| `F11` | 切换沉浸模式（独立于专注模式） |
| `Ctrl+J` / `Cmd+J` | 打开大纲目录 |
| `Ctrl+B` | 在正文编辑区外切换侧栏，在正文内加粗 |
| `/` | 打开内容块插入菜单 |
| `Ctrl+K` / `Ctrl+Shift+P` | 打开命令面板 |
| `Ctrl+,` | 打开设置，可导入 CSS 主题或编辑自定义样式 |
| `Ctrl+Alt+Shift+0` | 清除自定义主题和样式 |
| `F1` | 功能说明与快捷键速查 |
| `Ctrl+Shift+C` | 发布 / 导出工作台 |
| `Ctrl+Shift+T` / `Alt+Shift+T` | 中文排版一键修正（可 `Ctrl+Z` 撤回；`Alt+Shift+T` 防浏览器抢占） |
| `Ctrl+/` | 所见即所得 ↔ Markdown 源码 |
| `Ctrl+\` | 左右分屏对照 |
| `Ctrl+Shift+F` | 搜索整个工作区 |
| `Ctrl+Shift+D` | 一键切换浅色 / 深色模式 |
| `Ctrl+滚轮` | 独立放大 / 缩小正文字号（`Ctrl+0` 恢复默认） |
| `Ctrl+N` / `Ctrl+W`（备选 `Alt+N` / `Alt+W`） | 新建 / 关闭标签页（备选组合防浏览器抢占） |

更多快捷键与「试一下」演示，软件内按 `F1` 随时查看。

<a id="开发构建"></a>
<details>
<summary><b>本地开发、构建与持续集成</b></summary>

环境要求：Node.js 24+（或 22+）、`pnpm`（`packageManager` 锁定为 `pnpm@11.25.0`）、Vite+（`vp`）以及桌面端最新版 Chrome / Edge。

```bash
pnpm install                        # 安装依赖并启用 .vite-hooks/ Git 钩子
pnpm dev                            # 本地开发（调试 SW 用 VITE_PWA_DEV=true pnpm dev）
pnpm test                           # 运行全量回归测试（监听模式用 pnpm test:watch）
pnpm lint                           # 代码检查
pnpm fmt                            # 代码格式化
pnpm check                          # Vite+ 一站式检查
pnpm build                          # 类型检查 + 默认相对路径 ./ 生产构建
VITE_BASE=/blue-editor/ pnpm build  # 验证任意子路径部署构建
pnpm preview                        # 预览生产构建与离线 PWA
```

仓库内置 `.vite-hooks/` Git 钩子：`pre-commit` 会对暂存文件自动执行 `vp staged`，`commit-msg` 会校验提交信息格式（`:<gitmoji>: <type>(<scope>): <简体中文描述>`）。GitHub Actions CI（`.github/workflows/ci.yml`）使用 Vite+ 官方 `voidzero-dev/setup-vp` 自动运行 `vp lint`、`vp test run` 及默认 `./` 与子路径构建验证，并在推送到 `main` 且校验通过后自动部署到 GitHub Pages。

</details>
<details>
<summary><b>架构演进与性能对比</b></summary>

v1.0 从 `Electron + Vditor` 迁移至 `Tauri 2 + ProseMirror`：安装包由约 111 MB 降至不到 3 MB；175 KB 文档载入从约 5000 ms 降至 283–435 ms，单键延迟约 4 ms。当前版本在此基础上进一步移除原生壳与桌面安装包，演进为基于 Vite+ 与 ProseMirror 的纯 Chromium 桌面端 PWA（离线预缓存约 2 MB），打开浏览器即可写作。

![性能与体积对比](docs/benchmark-compare.svg)

![架构与核心体验跃迁](docs/capability-upgrade.svg)

旧版仍保留 Mermaid / ECharts / Pandoc 学术格式导入导出等重能力；当前版本聚焦核心写作速度、现代交互与免安装分发。

</details>
<details>
<summary><b>安全设计与本地数据存储</b></summary>

- **工作区目录沙箱与防覆盖**：基于 File System Access API，所有文件读写与相对图片解析严格限制在当前授权的工作区目录内（拒绝 `..` 越界访问，Chromium 同时阻止授权敏感系统根目录）；写入文件前会核对 SHA-1 内容指纹，防止覆盖外部程序的新改动。
- **图片安全加载**：本地图片通过 `blob:` URL 异步加载并缓存，绝不把 `blob:` 地址写回 Markdown 源码。
- **完全本地与离线**：无账号、无云端同步、无埋点遥测。文档与图片留在本地工作区目录；设置与自定义主题存于 `localStorage`（遇到损坏配置只兜底运行、不清空覆盖原值）；工作区句柄、最多 50 份版本快照与崩溃草稿存于浏览器 IndexedDB（`blue-editor-pwa`）；多标签页会话归属通过 `navigator.locks` 互斥协调。

</details>

## License

MIT © betterblue
