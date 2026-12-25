// 默认欢迎文档内容

import { APP_NAME } from "../appInfo";
import { PROJECT_REPO_URL } from "./projectShare";

export const WELCOME_MD = `---
title: 欢迎使用 ${APP_NAME}
description: 极轻、极快的本地 Markdown / MDX 写作与发布台
tags: [Markdown, MDX, 写作]
---

# 欢迎使用 ${APP_NAME}

极轻、极快、完全本地的**所见即所得**中文 Markdown 写作与发布台。

> [!TIP]
> 直接在任意空行输入 \`/\` 唤出斜杠块菜单；按 \`Ctrl+K\` 打开万能命令面板；选中一段文字即可一键生成「金句卡片」。

## 为什么你会离不开它

- **真·所见即所得内核**：大文档毫秒级打开，打字跟手零卡顿
- **专业多格式剪贴板**：代码块一键复制纯代码，选区复制绝不乱套反引号
- **一稿多发直出**：公众号 / 知乎 / 掘金一键复制、小红书金句卡片、免依赖直出 Word、单文件 HTML 与打印 PDF
- **中文隐形管家**：\`Alt+Shift+T\`（独立窗口亦可用 \`Ctrl+Shift+T\`）一键修正中英文空格与标点，且原生支持 \`Ctrl+Z\` 撤回
- **纯本地工作区**：打开任意本地文件夹即可直接读写文档与相对路径图片，离线安装到桌面断网照常写作
- **MDX 无损写作**：支持直接打开与编辑 \`.mdx\` 文档，文档属性、导入语句与组件标签原样保存不变形，组件内正文照常所见即所得，导出与发布自动隐藏代码声明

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

## MDX 文档体验（悬停卡片或点击行内胶囊即可编辑源码）

import { Callout, Tabs } from "./components";
export const mode = "MDX L1";

{/* 这条注释只在写作时可见，一稿多发、导出 Word 和打印时会自动隐藏 */}

支持在正文中保留行内组件 <Badge>MDX</Badge> 与表达式 {mode}，修改周围文字不会破坏原语法。

<Callout type="tip" title="组件内照常所见即所得">

你可以直接修改这段**加粗文字**，或在这里插入列表、链接与公式，保存时外层的 \`<Callout>\` 标签一字不改。

</Callout>

<Tabs>
  <Tab title="本地写作">
    双击这张卡片即可查看并编辑完整 JSX 源码。
  </Tab>
</Tabs>

---

> 如果觉得 ${APP_NAME} 顺手，欢迎到 [GitHub](${PROJECT_REPO_URL}) 点个 Star，或推荐给同样常用 Markdown 的朋友和同事。
`;
