import type { EditorState } from "@tiptap/pm/state";

// 只有明确标出编程语言时，才交给 TipTap 的 VS Code 插件生成代码块。
export function isVsCodeSource(event: ClipboardEvent): boolean {
  const raw = event.clipboardData?.getData?.("vscode-editor-data");
  if (!raw) return false;
  try {
    const mode = JSON.parse(raw)?.mode;
    return typeof mode === "string" && !!mode && !/^(markdown|plaintext)$/i.test(mode);
  } catch {
    return false;
  }
}

export function inInlineCode({ schema, selection, storedMarks, doc }: EditorState): boolean {
  const { empty, $from, $to, from, to, ranges } = selection;
  const code = schema.marks.code;
  if (!code || ranges.length !== 1 || !$from.sameParent($to)) return false;
  if (empty) return !!code.isInSet(storedMarks ?? $from.marks());
  // 选区刚好贴住代码两端时，端点的 marks 可能来自旁边的普通文字。
  let allCode = true;
  doc.nodesBetween(from, to, (node) => {
    if (!node.isInline) return true;
    if (!node.isText || !code.isInSet(node.marks)) allCode = false;
    return false;
  });
  return allCode && $from.parent.inlineContent;
}
