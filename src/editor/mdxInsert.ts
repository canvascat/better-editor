// MDX 内置组件快捷插入：供斜杠菜单 (/) 与命令面板 (Ctrl/Cmd+K) 共用

import type { Editor, JSONContent, Range } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Selection, TextSelection } from "@tiptap/pm/state";
import { t, type MessageKey } from "../i18n";
import type { IconName } from "../utils/icons";
import { inTableCell } from "./mermaidInsert";

export type MdxComponentId =
  | "callout"
  | "tabs"
  | "card"
  | "details"
  | "steps"
  | "qrcode"
  | "mdx-block"
  | "badge"
  | "kbd"
  | "expr";

export interface MdxComponentItem {
  id: MdxComponentId;
  title: string;
  desc: string;
  kbd: string;
  icon: IconName;
  keywords: string;
  inline: boolean;
}

export const MDX_COMPONENT_ITEMS: readonly MdxComponentItem[] = [
  {
    id: "callout",
    title: "MDX 提示框",
    desc: "包裹正文的可编辑 <Callout> 提示块",
    kbd: "<Callout>",
    icon: "callout",
    keywords: "mdx callout tip note warning 提示框 tishi",
    inline: false,
  },
  {
    id: "tabs",
    title: "MDX 选项卡",
    desc: "多页签切换 <Tabs> 组件",
    kbd: "<Tabs>",
    icon: "layout",
    keywords: "mdx tabs tab 选项卡 页签 xuanxiangka yeqian",
    inline: false,
  },
  {
    id: "card",
    title: "MDX 卡片",
    desc: "带标题与简介的 <Card /> 信息卡片",
    kbd: "<Card />",
    icon: "card",
    keywords: "mdx card 卡片 kapian",
    inline: false,
  },
  {
    id: "details",
    title: "MDX 折叠面板",
    desc: "点击展开收起的 <Details> 折叠块",
    kbd: "<Details>",
    icon: "chevronDown",
    keywords: "mdx details accordion 折叠 展开 zhedie",
    inline: false,
  },
  {
    id: "steps",
    title: "MDX 步骤条",
    desc: "带编号圆点的 <Steps> 步骤列表",
    kbd: "<Steps>",
    icon: "task",
    keywords: "mdx steps 步骤 buzhou",
    inline: false,
  },
  {
    id: "qrcode",
    title: "MDX 二维码",
    desc: "生成微信可用高清二维码卡片 <QRCode />",
    kbd: "<QRCode />",
    icon: "mobile",
    keywords: "mdx qr qrcode 二维码 微信 扫码 erweima saoma",
    inline: false,
  },
  {
    id: "mdx-block",
    title: "MDX 自定义组件块",
    desc: "插入空白组件块并立即编辑源码",
    kbd: "<JSX>",
    icon: "edit",
    keywords: "mdx jsx component block 自定义 组件块 zidingyi",
    inline: false,
  },
  {
    id: "badge",
    title: "MDX 行内徽章",
    desc: "行内状态标签 <Badge>（选中文字可直接包裹）",
    kbd: "<Badge>",
    icon: "star",
    keywords: "mdx badge tag 徽章 标签 huizhang biaoqian",
    inline: true,
  },
  {
    id: "kbd",
    title: "MDX 按键标签",
    desc: "键盘快捷键样式 <Kbd>（选中文字可直接包裹）",
    kbd: "<Kbd>",
    icon: "keyboard",
    keywords: "mdx kbd key shortcut 按键 快捷键 anjian",
    inline: true,
  },
  {
    id: "expr",
    title: "MDX 行内表达式",
    desc: "静态变量或表达式 {expr}",
    kbd: "{expr}",
    icon: "code",
    keywords: "mdx expr expression 表达式 变量 biaodashi bianliang",
    inline: true,
  },
];

export function getMdxComponentTitle(id: MdxComponentId): string {
  return t(`editor.mdx.${id}.title` as MessageKey);
}

export function getMdxComponentDesc(id: MdxComponentId): string {
  return t(`editor.mdx.${id}.desc` as MessageKey);
}

export function isInlineMdxComponent(id: MdxComponentId): id is "badge" | "kbd" | "expr" {
  return id === "badge" || id === "kbd" || id === "expr";
}

export function buildMdxInlineRaw(id: "badge" | "kbd" | "expr", selectedText?: string): string {
  const clean = selectedText && !selectedText.includes("\n") ? selectedText.trim() : "";
  if (id === "badge") {
    return `<Badge type="info">${clean || "标签"}</Badge>`;
  }
  if (id === "kbd") {
    return `<Kbd>${clean || "Ctrl + K"}</Kbd>`;
  }
  return `{${clean || "variable"}}`;
}

export function buildMdxSourceSnippet(id: MdxComponentId, selectedText?: string): string {
  if (isInlineMdxComponent(id)) {
    return buildMdxInlineRaw(id, selectedText);
  }
  switch (id) {
    case "callout":
      return '<Callout type="tip" title="提示">\n\n在这里填写提示内容。\n\n</Callout>\n';
    case "tabs":
      return '<Tabs>\n  <Tab title="标签一">\n    在这里填写第一页内容。\n  </Tab>\n  <Tab title="标签二">\n    在这里填写第二页内容。\n  </Tab>\n</Tabs>\n';
    case "card":
      return '<Card title="卡片标题" description="在这里填写卡片简介说明。" />\n';
    case "details":
      return '<Details title="点击展开详情">\n  在这里填写折叠内容，支持 **Markdown** 排版。\n</Details>\n';
    case "steps":
      return '<Steps title="操作步骤">\n\n1. 第一步\n2. 第二步\n\n</Steps>\n';
    case "qrcode":
      return '<QRCode value="https://github.com/canvascat/better-editor" title="扫码查看详情" description="微信内无法直接跳转外链，长按或扫码即可打开。" />\n';
    case "mdx-block":
      return "<Component>\n  \n</Component>\n";
  }
}

function buildMdxBlockNodes(id: Exclude<MdxComponentId, "badge" | "kbd" | "expr">): JSONContent[] {
  if (id === "callout") {
    return [
      {
        type: "mdxBlock",
        attrs: { kind: "jsx-open", raw: '<Callout type="tip" title="提示">' },
      },
      { type: "paragraph" },
      {
        type: "mdxBlock",
        attrs: { kind: "jsx-close", raw: "</Callout>" },
      },
    ];
  }
  if (id === "steps") {
    return [
      {
        type: "mdxBlock",
        attrs: { kind: "jsx-open", raw: '<Steps title="操作步骤">' },
      },
      {
        type: "orderedList",
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "第一步" }] }],
          },
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "第二步" }] }],
          },
        ],
      },
      {
        type: "mdxBlock",
        attrs: { kind: "jsx-close", raw: "</Steps>" },
      },
    ];
  }
  const kind = id === "card" || id === "qrcode" ? "jsx-self" : "jsx-block";
  const raw = buildMdxSourceSnippet(id).trimEnd();
  return [
    {
      type: "mdxBlock",
      attrs: { kind, raw },
    },
  ];
}

export function insertMdxComponent(
  editor: Editor,
  id: MdxComponentId,
  range?: Range,
  opts?: { onToast?: (msg: string) => void },
): boolean {
  if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return false;
  const { doc, selection, schema } = editor.state;

  // 行内组件：Badge / Kbd / {expr}
  if (isInlineMdxComponent(id)) {
    if (!schema.nodes.mdxInline) return false;
    const from = range ? range.from : selection.from;
    const to = range ? range.to : selection.to;
    if (from < 0 || from > to || to > doc.content.size) return false;

    const selected = !range && !selection.empty ? doc.textBetween(from, to, "\n", "") : "";
    const kind = id === "expr" ? "expression" : "jsx";
    const raw = buildMdxInlineRaw(id, selected);
    const nodeJson: JSONContent = { type: "mdxInline", attrs: { kind, raw } };

    const ok = editor.commands.command(({ commands, tr }) => {
      closeHistory(tr).setTime(0);
      if (
        !commands.insertContentAt({ from, to }, nodeJson, { updateSelection: false }) ||
        !tr.docChanged
      ) {
        tr.setMeta("preventDispatch", true);
        return false;
      }
      const afterPos = Math.min(tr.doc.content.size, from + 1);
      tr.setSelection(TextSelection.near(tr.doc.resolve(afterPos), 1));
      return true;
    });
    if (!ok) return false;
    editor.view.focus();
    return true;
  }

  // 块级组件：Callout / Tabs / Card / Details / Steps / 自定义组件块
  if (!schema.nodes.mdxBlock) return false;
  let { from, to } = range ?? { from: selection.from, to: selection.to };
  if (from < 0 || from > to || to > doc.content.size) return false;

  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  if (
    inTableCell(selection.$from) ||
    inTableCell(selection.$to) ||
    (range && (inTableCell($from) || inTableCell($to)))
  ) {
    opts?.onToast?.("表格单元格里不能插入块级组件，请先移出表格");
    return false;
  }

  const block = $to.parent;
  if (block.isTextblock) {
    if (block.type.name === "codeBlock") {
      from = to = $to.after();
    } else if (range) {
      const start = $to.start();
      if (from < start) return false;
      const left = block.cut(0, from - start);
      const right = block.cut($to.parentOffset);
      if (!left.content.size && !right.content.size) {
        from = $to.before();
        to = $to.after();
      }
    } else if (!block.content.size) {
      from = $to.before();
      to = $to.after();
    } else {
      from = to = $to.after();
    }
  }

  const nodes = buildMdxBlockNodes(id);
  const insertedSize = nodes.reduce((sum, n) => sum + schema.nodeFromJSON(n).nodeSize, 0);
  let placedPos = -1;

  const ok = editor.commands.command(({ commands, tr }) => {
    closeHistory(tr).setTime(0);
    if (
      !commands.insertContentAt({ from, to }, nodes, { updateSelection: false }) ||
      !tr.docChanged
    ) {
      tr.setMeta("preventDispatch", true);
      return false;
    }

    // 定位实际插入的第一个 mdxBlock 起始位置（段落中间拆分时可能偏移 +1）
    let pos = -1;
    const scanEnd = Math.min(tr.doc.content.size, from + 8);
    for (let p = from; p <= scanEnd; p++) {
      if (tr.doc.nodeAt(p)?.type.name === "mdxBlock") {
        pos = p;
        break;
      }
    }
    if (pos < 0) pos = Math.min(from, tr.doc.content.size);
    placedPos = pos;

    if (id === "callout") {
      const openNode = tr.doc.nodeAt(pos);
      if (openNode) {
        const innerPos = Math.min(tr.doc.content.size, pos + openNode.nodeSize + 1);
        tr.setSelection(Selection.near(tr.doc.resolve(innerPos), 1));
      }
    } else if (id === "steps") {
      const openNode = tr.doc.nodeAt(pos);
      if (openNode) {
        const inner = Selection.findFrom(tr.doc.resolve(pos + openNode.nodeSize), 1, true);
        if (inner) tr.setSelection(inner);
      }
    } else if (id !== "mdx-block") {
      const afterPos = Math.min(tr.doc.content.size, pos + insertedSize);
      tr.setSelection(Selection.near(tr.doc.resolve(afterPos), 1));
    }
    return true;
  });

  if (!ok) return false;

  if (id === "mdx-block" && placedPos >= 0) {
    const dom = editor.view.nodeDOM(placedPos);
    const editBtn =
      dom instanceof HTMLElement ? dom.querySelector<HTMLButtonElement>(".mdx-edit-btn") : null;
    if (editBtn) {
      editBtn.click();
      return true;
    }
  }

  editor.view.focus();
  return true;
}

/** 在源码视图 / 分屏源码 textarea 中插入 MDX 组件模板 */
export function insertMdxSource(
  src: HTMLTextAreaElement,
  id: MdxComponentId,
  start: number,
  end: number,
): void {
  const value = src.value;
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const selected = value.slice(from, to);

  let text: string;
  if (isInlineMdxComponent(id)) {
    text = buildMdxInlineRaw(id, selected);
  } else {
    const snippet = buildMdxSourceSnippet(id);
    const before = value.slice(0, from);
    const after = value.slice(to);
    const prefix = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const suffix = !after || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
    text = prefix + snippet.trimEnd() + suffix;
  }

  src.focus({ preventScroll: true });
  src.setSelectionRange(from, to);
  let notified = false;
  const received = () => {
    notified = true;
  };
  src.addEventListener("input", received);
  try {
    document.execCommand?.("insertText", false, text);
  } catch {
    /* 部分 WebView 不支持原生插入，下面按实际内容补写。 */
  } finally {
    src.removeEventListener("input", received);
  }
  if (src.value === value) src.setRangeText(text, from, to, "end");
  if (!notified) src.dispatchEvent(new Event("input", { bubbles: true }));
}
