<p align="center">
  <img src="public/icons/icon.svg" width="64" alt="Blue Editor">
</p>

<h1 align="center">Blue Editor</h1>

<p align="center">
  轻快的 Markdown 编辑器，所见即所得，写完就能排版发布<br>
  Chromium 桌面端 PWA（Chrome / Edge）· 本地文件夹与云端笔记仓库 · 离线可用
</p>

<p align="center">
  <img src="https://img.shields.io/badge/PWA-Chrome%20%7C%20Edge%20Desktop-2f5bd6?style=flat-square" alt="Chrome and Edge Desktop PWA">
  <img src="https://img.shields.io/badge/License-GPL%20v3-2f5bd6?style=flat-square" alt="GPL-3.0 License">
</p>

<p align="center">
  <a href="#核心特性">核心特性</a> ·
  <a href="#使用与安装">使用与安装</a> ·
  <a href="#常用快捷键">快捷键</a> ·
  <a href="#开发构建">开发构建</a> ·
  <a href="#致谢">致谢</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

## 核心特性

Blue Editor 是面向桌面端 Chromium 浏览器（Chrome / Edge）的 Markdown PWA 应用。它通过浏览器原生的 File System Access API 直接打开并读写本地文件夹，也可以连接 GitHub / Gitee / WebDAV 云端笔记仓库；无需注册，可一键安装为独立桌面窗口，断网也能写。

### 工作区

- **本地文件夹**：打开文件夹或直接拖入窗口即可开始写作，所有 Markdown 与相对路径图片都留在原目录内；左上角的工作区菜单可以快速切换最近使用过的工作区。
- **云端笔记仓库**：支持连接 GitHub、Gitee 与 WebDAV，可设为只读；默认手动保存，也可以在设置里改成按间隔自动保存。
- **侧栏**：多级文件树、全工作区搜索与可折叠的文章大纲，文件树支持右键菜单与拖放。

### 写作体验

- **所见即所得**：输入 `/` 插入内容块，选中文字即可加链接，支持粘贴或插入本地图片；KaTeX 公式实时预览，代码块语法高亮，支持 Mermaid 图表。
- **分屏与源码**：`Ctrl+/` 切换所见即所得与 Markdown 源码，`Ctrl+\` 左右分屏对照并同步滚动。
- **专注、打字机与沉浸模式**：专注与打字机模式可分别开关，`F11` 进入沉浸模式，侧栏收起、纸页居中，接着写就好。
- **大纲目录**：`Ctrl+J` 随时呼出，点标题跳转；没有标题的随手记按段首原句跳转。
- **中文排版**：中文标点和空格一键整理，`Ctrl+Z` 整批撤回。
- **版心与行距**：右下角「写作偏好」可调字号、行距与版心宽度。

### 六套东方文房皮肤

浅色有青瓷、笺纸和刊物；暗色有深靛、玄石和松烟。可预览切换、跟随系统明暗，也支持导入或编写自定义 CSS 主题。

### 从草稿到发布

- **本地时光机**：自动保存草稿，最多保留 50 份历史快照，恢复前可逐行对比；也会留意其他程序对文件的修改。
- **一稿多发**：在 375 px 手机视图里检查排版，一键复制到微信公众号、知乎或掘金（公众号版会把外链转成脚注）；选中一段话还能生成 2× 高清 PNG 金句卡片。
- **导出文件**：无需安装 Office 或 Pandoc，直接导出 Word（`.docx`）、单文件 HTML 和 Markdown 副本，也可通过浏览器打印对话框导出 PDF。

### 可自定义的快捷键

设置中心的「快捷键」页集中展示全部快捷键，常用的视图、搜索与发布类操作都可以按自己的习惯重新绑定；按 `F1` 可随时查看功能说明与速查。

## 使用与安装

### 浏览器要求

请使用桌面端最新版 Chromium 内核浏览器（Chrome / Edge），需要支持 File System Access API 才能直接读写本地工作区文件夹。

### 安装为桌面应用（推荐）

打开部署好的站点（或本地运行 `pnpm preview`），点击浏览器地址栏右侧的「安装」图标，即可安装为独立的桌面 PWA 窗口。静态资源会缓存在本地，断网刷新也能继续打开和写作；有新版本时，应用内会提示一键刷新更新。

### 工作区说明

- 点击「打开文件夹」（`Ctrl+O` / `Alt+O`）或把本地文件夹拖入窗口开启工作区。
- 浏览器刷新或重启后，在侧栏点一下即可恢复目录读写权限。
- 将 `.md` 文件拖入编辑器窗口，会自动导入到当前工作区。
- 云端仓库通过左上角工作区菜单中的「连接云端仓库…」接入；GitHub 与 Gitee 需要填写访问令牌，令牌只保存在本机浏览器中。

### 自行部署（支持任意子路径）

默认 `pnpm build` 会生成使用 `./` 相对路径的静态产物 `dist/`，可直接托管到站点根目录或任意子路径。需要固定子路径时（例如 `/blue-editor/`）：

```bash
VITE_BASE=/blue-editor/ pnpm build
```

（同样支持 `BASE_PATH` 环境变量。）

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+O` / `Alt+O` | 打开本地文件夹作为工作区 |
| `F11` | 切换沉浸模式 |
| `Ctrl+J` / `Cmd+J` | 打开大纲目录 |
| `Ctrl+B` | 在正文编辑区外切换侧栏，在正文内加粗 |
| `/` | 打开内容块插入菜单 |
| `Ctrl+K` / `Ctrl+Shift+P` | 打开命令面板 |
| `Ctrl+,` | 打开设置中心 |
| `F1` | 功能说明与快捷键速查 |
| `Ctrl+Shift+C` | 发布 / 导出工作台 |
| `Ctrl+Shift+T` / `Alt+Shift+T` | 中文排版一键修正 |
| `Ctrl+/` | 所见即所得 ↔ Markdown 源码 |
| `Ctrl+\` | 左右分屏对照 |
| `Ctrl+Shift+F` | 搜索整个工作区 |
| `Ctrl+Shift+D` | 一键切换浅色 / 深色模式 |
| `Ctrl+滚轮` | 放大 / 缩小正文字号（`Ctrl+0` 恢复默认） |
| `Ctrl+N` / `Ctrl+W`（备选 `Alt+N` / `Alt+W`） | 新建 / 关闭标签页 |

macOS 上 `Ctrl` 对应 `Cmd`。完整列表可在设置中心的「快捷键」页查看与修改。

<a id="开发构建"></a>
<details>
<summary><b>本地开发、构建与持续集成</b></summary>

技术栈：React 19 · Tiptap / ProseMirror · Tailwind CSS v4 · shadcn/ui · Vite+ · pnpm。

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

仓库内置 `.vite-hooks/` Git 钩子：`pre-commit` 对暂存文件自动执行 `vp staged`，`commit-msg` 校验提交信息格式（`:<gitmoji>: <type>(<scope>): <简体中文描述>`）。GitHub Actions（`.github/workflows/ci.yml`）会运行 lint、测试与构建验证，并在推送到 `main` 且校验通过后自动部署到 GitHub Pages。

</details>
<details>
<summary><b>安全设计与本地数据存储</b></summary>

- **工作区目录沙箱与防覆盖**：所有文件读写与相对图片解析严格限制在当前授权的工作区目录内；写入文件前会核对 SHA-1 内容指纹，防止覆盖外部程序的新改动。
- **图片安全加载**：本地图片通过 `blob:` URL 异步加载并缓存，绝不把 `blob:` 地址写回 Markdown 源码。
- **无账号、无埋点**：文档与图片留在本地工作区或你自己连接的云端仓库；设置与自定义主题存于 `localStorage`，工作区句柄、最多 50 份版本快照与崩溃草稿存于浏览器 IndexedDB；多标签页会话归属通过 `navigator.locks` 协调。

</details>

## 致谢

- 感谢 [betterblueblue/blue-editor](https://github.com/betterblueblue/blue-editor) 及作者 betterblue：本项目基于它二次开发，原项目以 MIT 协议开源，其版权与许可声明保留在 [NOTICE](NOTICE) 中。
- 感谢 [Tiptap](https://tiptap.dev/) 与 [ProseMirror](https://prosemirror.net/) 提供的编辑器内核。
- 感谢 [shadcn/ui](https://ui.shadcn.com/)、[Radix UI](https://www.radix-ui.com/) 与 [Tailwind CSS](https://tailwindcss.com/) 提供的界面基础。
- 感谢 [Lucide](https://lucide.dev/) 与 [Icônes](https://icones.js.org/) 提供的图标。
- 感谢 [KaTeX](https://katex.org/)、[Mermaid](https://mermaid.js.org/)、[docx](https://docx.js.org/)、[markdown-it](https://github.com/markdown-it/markdown-it) 与 [Vite+](https://viteplus.dev/) 等开源项目。

## License

以 [GNU General Public License v3.0](LICENSE) 发布。原项目的 MIT 声明见 [NOTICE](NOTICE)。
