# Better Editor 开发协作规范

## 一、项目核心底线
- **体积克制**：离线预缓存资源长期控制在约 2 MB 左右，能用现有依赖或 Web 标准 API 解决的，不随意新增运行时第三方依赖；依赖统一使用 `pnpm` 管理（`vite` 与 `vite-plus` 通过 `pnpm-workspace.yaml` 的 `catalog:` 和 `overrides` 锁定）。
- **Chromium 桌面端工作区与单文件模式**：
  - 仅支持桌面端 Chromium（Chrome / Edge）的 File System Access API，以**打开本地文件夹**为主要工作区入口；同时支持通过 PWA `file_handlers`（`.md` / `.markdown` / `.mdown` / `.mdx`，不含 `.txt`）及无工作区拖放打开单文件编辑与原地保存（无工作区单文件时自动收起侧边栏并切至「大纲」页签，不覆盖持久化设置）；
  - 所有文件读写与相对图片解析必须严格限制在当前授权的工作区目录内，禁止越界访问；单文件模式下无法引用的相对图片或加载失败图片统一显示占位提示卡片，绝不改写 Markdown 源码；
  - 本地图片通过 `blob:` URL 异步加载与缓存，绝不把 `blob:` 地址写回 Markdown 源码；
  - 为易被浏览器抢占的快捷键保留备选组合（`Alt+O` / `Alt+N` / `Alt+W` / `Alt+Shift+T`）；PDF 导出统一走 `window.print()`。
- **任意子路径部署与离线缓存**：PWA 基于 `vite-plugin-pwa`（Workbox），构建默认使用 `./` 相对路径，并支持通过 `VITE_BASE`（或 `BASE_PATH`）配置任意部署子路径；涉及资源路径、Manifest、SW 注册或分块配置改动时，必须同时验证默认 `./` 与子路径两种构建。
- **配置与数据安全**：设置存 `localStorage`，遇到损坏配置只兜底运行、绝不清空覆盖原值；工作区句柄、版本时光机快照（上限 50 份，重命名时迁移索引）和崩溃草稿存 IndexedDB（`better-editor-pwa`）；多标签页会话归属通过 `navigator.locks` 互斥控制；本地文件写入前须核对 SHA-1 指纹防覆盖。
- **界面克制**：保持「开卷」书页感与简洁设置中心，不轻易加低频开关或下拉框，不在页面暴露内部字段名或技术黑话。
- **组件优先用 shadcn/ui**：通用交互组件（弹窗、右键菜单、Toast / Sonner、气泡浮层、开关、输入框、页签等）优先采用 `shadcn/ui`（基于项目已有的 Radix + Tailwind v4 体系，通过 `pnpm dlx shadcn@latest` 查询与引入，并桥接到项目皮肤变量），避免重复手写同质自定义 DOM 浮层或提示控件；布局与外观尽量使用 Tailwind 原子类。
- **Git 提交规范**：提交信息统一使用 `:<gitmoji>: <type>(<scope>): <简体中文描述>` 格式（例如 `:sparkles: feat(pwa): 支持工作区文件夹权限恢复`、`:bug: fix(editor): 修复分屏预览图片异步加载`、`:memo: docs(agents): 更新协作与提交规范`）。每完成一个独立功能，或修好一个独立问题，并通过自动化校验后，立即创建对应 Git 提交，不必再等用户另行说「请提交」。一次提交只包含一个功能或一个修复。未获用户要求不主动 `git push`。
- **分支与 PR 流程**：新功能与修复一律从 `dev` 切出独立分支，完成后先提 PR 合并到 `dev` 进行集成验收；确认可发版后再由 `dev` 合并到 `main` 触发正式发版与静态站点部署，不直接从功能分支向 `main` 提 PR。PR 合并统一采用 rebase（`gh pr merge --rebase`），保持线性提交历史。
- **更新日志与 Release 格式**：版本号以 `package.json` 的 `version` 为唯一事实来源，从 `v1.0.0` 起按标准语义化版本（`MAJOR.MINOR.PATCH`）独立递增；`CHANGELOG.md` 的每个版本节标题固定写为 `## vX.Y.Z (YYYY-MM-DD) — 一句话中文核心摘要`（中文全角破折号 `—`，左右各留一个半角空格），供 `.github/scripts/extract-release-notes.mjs` 自动抽取。`CHANGELOG.md` 与 Release 的标题和正文一律写普通用户一眼能看懂的大白话，不搞抽象、不堆程序员行话或生硬缩略词（直接说“文档保存不变形”“改名后图片不裂”）；Git Tag 统一用小写 `vX.Y.Z`（如 `v1.0.0`）轻量标签，不加后缀也不带空格；GitHub Release 标题必须统一为 `Better Editor vX.Y.Z — 一句话中文核心摘要`，严禁留成光秃秃的 `vX.Y.Z`；正文先列与 `CHANGELOG.md` 一致的大白话更新条目和 `Full Changelog` 链接，再附带 `### 更新与使用方式`（说明已安装 PWA 在应用内刷新更新、离线缓存特性及静态子路径部署说明）。

## 二、工具链与常用命令（Vite+ + pnpm）
- 安装依赖：`pnpm install`（或 `vp install`）
- 开发调试：`pnpm dev`（调试 Service Worker 时用 `VITE_PWA_DEV=true pnpm dev`）
- 全量测试：`pnpm test`（底层执行 `vp test run`；监听模式用 `pnpm test:watch`）
- 类型检查与构建：`pnpm build`（底层执行 `tsc --noEmit && vp build`）
- 子路径构建验证：`VITE_BASE=/better-editor/ pnpm build`
- 预览生产构建：`pnpm preview`
- 代码检查与格式化：`pnpm lint`（`vp lint`）、`pnpm lint:fix`、`pnpm fmt`（`vp fmt`）、`pnpm fmt:check`
- 一站式检查：`pnpm check`（`vp check`）、`pnpm check:fix`（`vp check --fix`）
- **配置收口**：构建（Rolldown `codeSplitting.groups`）、测试（`test`）、代码检查（`lint`）、格式化（`fmt`）、暂存区检查（`staged`）与 `VitePWA` 全部统一放在 `vite.config.ts`，不再拆分 `vitest.config.ts`；所有测试文件统一从 `vite-plus/test` 导入，禁止新增 `from 'vitest'` 导入。
- **Git Commit Hooks（`.vite-hooks/`）**：通过 `pnpm prepare`（`vp hooks enable`）启用 Vite+ 钩子调度器——`pre-commit` 自动对暂存文件执行 `vp staged`（`vp check --fix`），`commit-msg` 校验 `:<gitmoji>: <type>(<scope>): <简体中文描述>` 格式。

## 三、日常开发与发版验收流程
1. **先摸底现状**：只读排查相关模块、入口与隐藏边界（尤其是工作区路径隔离、异步图片缓存与 IndexedDB 快照），不凭记忆假设实现。
2. **动手前先审方案**：涉及跨模块状态、文件系统读写、SW 更新生命周期或构建配置时，先写出清晰方案，排查竞态、权限失效与子路径边界后再动工。
3. **分步施工与收口**：核心逻辑与 UI 改动保持最小必要范围，同步更新或补充对应的 Vitest 单测（注意 `pnpm` 严格依赖隔离，测试或虚拟模块直接引用的依赖须显式声明在 `devDependencies`）。
4. **全量自动化校验**：提交前必须跑通以下检查：
   - `pnpm test`
   - `pnpm build`
   - `VITE_BASE=/better-editor/ pnpm build`（改动涉及路径、图标、Manifest、SW 或分块时必跑，跑完可重新 `pnpm build` 恢复默认 `./` 产物）
   - 如使用 `vp check` / `vp lint`，留意当前 `tsconfig.json` 未开启 `strictNullChecks` 带来的既有警告与 `tsrs` 类型检查结果，不顺手做无关的大面积格式化。
   - **按功能点及时提交**：每完成一个独立功能，或修好一个独立问题，且校验通过后，立即按 `:<gitmoji>: <type>(<scope>): <简体中文描述>` 格式创建 Git 提交，不必再等用户另行要求。一次提交只包含一个功能或一个修复。未获用户要求不主动 `git push`。
5. **Chromium PWA 真机实测**：凡涉及工作区授权、文件夹/文件增删改、图片粘贴与异步预览、拖放导入、快捷键、版本时光机、发布导出或 SW 更新提示，单测全绿后需运行 `pnpm preview`，在桌面版 Chrome / Edge 打开 `localhost` 实测：
   - 安装为独立 PWA 窗口，断网刷新后仍可正常打开与编辑；
   - 打开本地文件夹 → 读写/新建/重命名文件与文件夹 → 粘贴图片 → 刷新页面后一键恢复授权；
   - 公众号/知乎复制、金句卡片、`.docx` / 单文件 HTML / Markdown 副本导出与 `window.print()` PDF 导出。
6. **发版收尾**：
   - 日常新功能与修复先合并到 `dev` 完成集成验收；
   - 经用户确认发版后，在 `dev`（或临时发版分支）上升级 `package.json` 的 `version`、更新 `CHANGELOG.md`，运行 `node .github/scripts/extract-release-notes.mjs vX.Y.Z` 预检 Release 标题与正文，并跑通 `pnpm test`、`pnpm build`、`VITE_BASE=/better-editor/ pnpm build`，按 `:bookmark: chore(release): 发布 vX.Y.Z` 提交；
   - 将 `dev` 合并到 `main` 并推送，触发 `.github/workflows/ci.yml` 自动校验并一次性部署最新 GitHub Pages 产物；
   - 待 `main` 校验与部署通过后，在 `main` 最新提交上打小写轻量标签并推送（`git tag vX.Y.Z && git push origin vX.Y.Z`），由 `.github/workflows/release.yml` 自动校验标签/分支/版本号并创建或更新 GitHub Release。
