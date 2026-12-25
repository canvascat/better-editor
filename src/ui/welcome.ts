// 默认欢迎文档与独立 MDX 示例文档

import { APP_NAME } from "../appInfo";
import { PROJECT_REPO_URL } from "./projectShare";

export const WELCOME_MD_TITLE = "欢迎体验.md";

export const WELCOME_MD = `# 欢迎使用 ${APP_NAME}

极轻、极快、完全本地的**所见即所得**中文 Markdown 写作与发布台。

> [!TIP]
> 直接在任意空行输入 \`/\` 唤出斜杠块菜单；按 \`Ctrl+K\` 打开万能命令面板；选中一段文字即可一键生成「金句卡片」。

## 为什么你会离不开它

- **真·所见即所得内核**：大文档毫秒级打开，打字跟手零卡顿
- **专业多格式剪贴板**：代码块一键复制纯代码，选区复制绝不乱套反引号
- **一稿多发直出**：公众号 / 知乎 / 掘金一键复制、小红书金句卡片、免依赖直出 Word、单文件 HTML 与打印 PDF
- **中文隐形管家**：\`Alt+Shift+T\`（独立窗口亦可用 \`Ctrl+Shift+T\`）一键修正中英文空格与标点，且原生支持 \`Ctrl+Z\` 撤回
- **纯本地工作区**：打开任意本地文件夹即可直接读写文档与相对路径图片，离线安装到桌面断网照常写作

## 今日写作清单（点击方框勾选）

- [ ] 试试在下方空行敲 \`/\` 唤出斜杠块菜单
- [ ] 按 \`Ctrl+K\` 打开万能命令面板一键切皮肤
- [x] 纯前端极速架构，离线安装秒开

## 代码块体验（右上角一键纯代码复制）

\`\`\`typescript
const greet = (name: string) => \`Hello, \${name}!\`;
console.log(greet('${APP_NAME}'));
\`\`\`

## 所见即所得表格（点击表格任意单元格浮出操作条）

| 能力 | 老版本 (Electron + Vditor) | 新架构 |
| --- | --- | --- |
| 安装包体积 | 111 MB | 零安装 PWA |
| 大文档打开 | ~5000 ms | 几十毫秒 |
| 中文排版撤销 | 需菜单还原 | 原生 Ctrl+Z |

## 数学公式（点击公式原地编辑）

质能方程：$E = mc^2$

$$
\\int_{-\\infty}^{+\\infty} e^{-x^2} dx = \\sqrt{\\pi}
$$

---

> 如果觉得 ${APP_NAME} 顺手，欢迎到 [GitHub](${PROJECT_REPO_URL}) 点个 Star，或推荐给同样常用 Markdown 的朋友和同事。
`;

export const WELCOME_MDX_TITLE = "MDX 示例.mdx";

export const WELCOME_MDX = `---
title: MDX 组件示例
description: ${APP_NAME} 内置常用组件与无损语法演示
tags: [MDX, 组件, 示例]
---

# MDX 组件示例

这份示例文档展示了 \`.mdx\` 文档的常用写法与实时渲染效果。在任意空行输入 \`/\` 或按 \`Ctrl+K\` 即可快捷插入组件；不需要 MDX 时，可在「设置 → 写作与文件」中随时关闭。

import { Callout, Tabs, Tab, Card, Details, Steps, Badge, Kbd } from "./components";
export const mode = "MDX L2";

{/* 这条注释只在写作时可见，一稿多发、导出 Word 和打印时会自动隐藏 */}

支持在正文中直接渲染 <Badge type="success">MDX</Badge> 徽章、按键 <Kbd>Ctrl + K</Kbd> 与静态表达式 {mode}，修改周围文字不会破坏原语法。

<Callout type="tip" title="组件内照常所见即所得">

你可以直接修改这段**加粗文字**，或在这里插入列表、链接与公式，保存时外层的 \`<Callout>\` 标签一字不改。

</Callout>

<Tabs>
  <Tab title="本地写作">
    打开任意本地文件夹即可直接读写 \`.mdx\`，双击卡片或点右上角「编辑」可查看完整源码。
  </Tab>
  <Tab title="分屏预览">
    左侧所见即所得与右侧分屏预览都支持真实切换页签，未内置的自定义组件自动保留源码卡片。
  </Tab>
  <Tab title="一稿多发">
    导出公众号、知乎、Word 或打印 PDF 时自动隐藏导入声明与注释，保留正文可读内容。
  </Tab>
</Tabs>

<Card title="内置组件卡片" description="常见文档组件直接可视化渲染，未内置的自定义组件自动保留源码无损回写。" />

<Details title="点击展开折叠面板">
  折叠面板内部同样支持 **Markdown** 排版，点击上方标题即可展开或收起。
</Details>

<Steps title="三步上手 MDX 写作">

1. 在空行输入 \`/\` 选择 **MDX 选项卡**、**卡片** 或 **折叠面板**。
2. 双击任意组件卡片或点击右上角「编辑」修改源码，按 \`Esc\` 取消。
3. 选中文字后按 \`Ctrl+K\`，可直接包裹为 \`<Badge>\` 或 \`<Kbd>\`。

</Steps>

<QRCode
  value="${PROJECT_REPO_URL}"
  title="扫码查看项目源码"
  description="微信内无法直接点击外链，长按或扫码即可打开。"
/>
`;
