// MDX L1 纯词法扫描、结构配对、摘要提取与安全预览工具（零第三方依赖、线性复杂度）

import {
  parseBuiltinCallout,
  parseBuiltinCard,
  parseBuiltinDetails,
  parseBuiltinQrCode,
  parseBuiltinTabs,
  type BuiltinQrCodeInfo,
} from "./mdxComponents";
import { encodeQrDataUrl } from "./qrcode";

export type MdxBlockKind =
  | "frontmatter"
  | "esm"
  | "jsx-self"
  | "jsx-open"
  | "jsx-close"
  | "jsx-block"
  | "expression"
  | "comment";

export type MdxInlineKind = "jsx" | "expression" | "comment";

export interface MdxBlockSpan {
  start: number;
  end: number;
  kind: MdxBlockKind;
  raw: string;
}

export interface MdxRegion {
  open: number;
  close: number;
  component: string;
}

export interface MdxBlockSummary {
  badge: string;
  title: string;
  detail?: string;
  component?: string;
}

export interface JsxTagInfo {
  /** 标签结束字符 `>` 的下标（含） */
  end: number;
  /** 组件名；Fragment `<>` / `</>` 为空串 `""` */
  name: string;
  kind: "open" | "close" | "self";
}

const COMPONENT_NAME_RE = /^[A-Z][A-Za-z0-9_$-]*(?:\.[A-Za-z_$][A-Za-z0-9_$-]*)*$/;
const CODE_SLOT_LINE_RE = /^[ \t]*@@BLUE_CODE_\d+@@[ \t]*$/;
const ESM_START_RE = /^(?:import|export)(?=[\s{*'"])/;
const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const ESM_CONTINUATION_RE = /(?:from|=>|=|,|&&|\|\||\?|:|\+)[ \t]*$/;

function isWs(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function isLineWs(ch: string | undefined): boolean {
  return ch === " " || ch === "\t";
}

function skipEscape(src: string, i: number): number {
  return src[i] === "\\" ? i + 2 : i + 1;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function truncateText(text: string, max = 64): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

function lineEndAt(src: string, pos: number): number {
  const idx = src.indexOf("\n", pos);
  return idx < 0 ? src.length : idx;
}

function onlyLineWs(src: string, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    if (!isLineWs(src[i])) return false;
  }
  return true;
}

function leadingSpacesCount(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === " ") count++;
    else if (line[i] === "\t") count += 4 - (count % 4);
    else break;
  }
  return count;
}

/** 跳过引号字符串，返回闭合引号后的下标；未闭合返回 -1 */
function skipQuotedString(src: string, start: number, allowNewline: boolean): number {
  const quote = src[start];
  const len = src.length;
  let i = start + 1;
  while (i < len) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < len) {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (!allowNewline && (ch === "\n" || ch === "\r")) return -1;
    i++;
  }
  return -1;
}

/** 跳过模板字符串（支持嵌套 `${...}`），返回闭合反引号后的下标；未闭合返回 -1 */
function skipTemplateLiteral(src: string, start: number, allowNewline: boolean): number {
  const len = src.length;
  let i = start + 1;
  while (i < len) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < len) {
      i += 2;
      continue;
    }
    if (ch === "`") return i + 1;
    if (ch === "$" && src[i + 1] === "{") {
      const close = findBalancedBraceEnd(src, i + 1, allowNewline);
      if (close < 0) return -1;
      i = close + 1;
      continue;
    }
    if (!allowNewline && (ch === "\n" || ch === "\r")) return -1;
    i++;
  }
  return -1;
}

/**
 * 从 `{` 开始查找匹配的 `}` 下标（含）。
 * 正确跳过单/双引号、模板字符串（含 `${...}` 嵌套）、`//` 行注释与 `/* ... *\/` 块注释。
 * 未闭合或在不允许换行时遇到换行则返回 -1。
 */
export function findBalancedBraceEnd(src: string, start: number, allowNewline: boolean): number {
  if (src[start] !== "{") return -1;
  const len = src.length;
  let depth = 0;
  let i = start;
  while (i < len) {
    const ch = src[i];
    if (!allowNewline && (ch === "\n" || ch === "\r")) return -1;
    if (ch === "'" || ch === '"') {
      const next = skipQuotedString(src, i, allowNewline);
      if (next < 0) return -1;
      i = next;
      continue;
    }
    if (ch === "`") {
      const next = skipTemplateLiteral(src, i, allowNewline);
      if (next < 0) return -1;
      i = next;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      if (end < 0) return -1;
      if (!allowNewline && src.slice(i + 2, end).includes("\n")) return -1;
      i = end + 2;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      if (!allowNewline) return -1;
      const nl = src.indexOf("\n", i + 2);
      i = nl < 0 ? len : nl + 1;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/**
 * 提取文档最开头的 YAML Frontmatter（`--- ... ---` 或 `--- ... ...`）。
 * 允许文档开头存在单个 UTF-8 BOM；未闭合则返回 null。
 */
export function extractFrontmatter(
  src: string,
): { raw: string; end: number; lineCount: number } | null {
  const offset = src.charCodeAt(0) === 0xfeff ? 1 : 0;
  const firstEnd = lineEndAt(src, offset);
  const firstLine = src.slice(offset, firstEnd);
  if (!/^---[ \t]*$/.test(firstLine)) return null;

  let pos = firstEnd < src.length ? firstEnd + 1 : src.length;
  let lineCount = 1;
  while (pos < src.length) {
    const end = lineEndAt(src, pos);
    const line = src.slice(pos, end);
    lineCount++;
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) {
      return { raw: src.slice(0, end), end, lineCount };
    }
    if (end >= src.length) break;
    pos = end + 1;
  }
  return null;
}

/**
 * 解析从 `<` 开始的 JSX 组件标签或 Fragment（`<>` / `</>`）。
 * 小写 HTML 标签一律返回 null，留给现有 HTML 解析链路。
 */
export function findJsxTagEnd(src: string, start: number): JsxTagInfo | null {
  if (src[start] !== "<") return null;
  const len = src.length;
  let i = start + 1;
  if (i >= len) return null;

  // Fragment: <> or </>
  if (src[i] === ">") {
    return { end: i, name: "", kind: "open" };
  }
  let closing = false;
  if (src[i] === "/") {
    closing = true;
    i++;
    if (src[i] === ">") return { end: i, name: "", kind: "close" };
  }

  // 组件名首字符必须是大写 ASCII 字母
  const firstCode = src.charCodeAt(i);
  if (!(firstCode >= 65 && firstCode <= 90)) return null;

  const nameStart = i;
  while (i < len) {
    const ch = src[i];
    if (
      (ch >= "A" && ch <= "Z") ||
      (ch >= "a" && ch <= "z") ||
      (ch >= "0" && ch <= "9") ||
      ch === "_" ||
      ch === "$" ||
      ch === "-" ||
      ch === "."
    ) {
      i++;
    } else break;
  }
  const name = src.slice(nameStart, i);
  if (!COMPONENT_NAME_RE.test(name)) return null;

  if (closing) {
    while (i < len && isWs(src[i])) i++;
    if (src[i] !== ">") return null;
    return { end: i, name, kind: "close" };
  }

  // 扫描属性区：正确跳过引号字符串与 JSX `{...}` 表达式
  while (i < len) {
    const ch = src[i];
    if (isWs(ch)) {
      i++;
      continue;
    }
    if (ch === ">") return { end: i, name, kind: "open" };
    if (ch === "/" && src[i + 1] === ">") return { end: i + 1, name, kind: "self" };
    if (ch === "{") {
      const close = findBalancedBraceEnd(src, i, true);
      if (close < 0) return null;
      i = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const next = skipQuotedString(src, i, true);
      if (next < 0) return null;
      i = next;
      continue;
    }
    if (ch === "<") return null;
    i++;
  }
  return null;
}

/** 扫描一条 ESM `import`/`export` 语句，返回结束下标（不含末尾换行） */
function scanEsmStatementEnd(src: string, start: number): number {
  const len = src.length;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let pos = start;
  let inBlockComment = false;

  while (pos < len) {
    const lineEnd = lineEndAt(src, pos);
    let i = pos;
    let codeEnd = lineEnd;
    let endsWithContinuation = false;

    while (i < lineEnd) {
      const ch = src[i];
      if (inBlockComment) {
        const end = src.indexOf("*/", i);
        if (end < 0 || end >= lineEnd) {
          i = lineEnd;
          break;
        }
        inBlockComment = false;
        i = end + 2;
        continue;
      }
      if (ch === "'" || ch === '"') {
        const next = skipQuotedString(src, i, false);
        i = next < 0 || next > lineEnd ? lineEnd : next;
        continue;
      }
      if (ch === "`") {
        const next = skipTemplateLiteral(src, i, true);
        if (next < 0) return len;
        if (next > lineEnd) {
          pos = lineEndAt(src, next) < len ? lineEndAt(src, next) + 1 : len;
          i = -1;
          break;
        }
        i = next;
        continue;
      }
      if (ch === "/" && src[i + 1] === "/") {
        codeEnd = i;
        break;
      }
      if (ch === "/" && src[i + 1] === "*") {
        const end = src.indexOf("*/", i + 2);
        if (end < 0 || end >= lineEnd) {
          inBlockComment = true;
          codeEnd = i;
          i = lineEnd;
          break;
        }
        i = end + 2;
        continue;
      }
      if (ch === "(") paren++;
      else if (ch === ")" && paren > 0) paren--;
      else if (ch === "{") brace++;
      else if (ch === "}" && brace > 0) brace--;
      else if (ch === "[") bracket++;
      else if (ch === "]" && bracket > 0) bracket--;
      i++;
    }

    if (i === -1) continue;

    // 去掉真实的词法行尾注释后判断是否以续行符结尾（避免误切引号内的 //）
    const lineText = src.slice(pos, codeEnd).trimEnd();
    if (lineText && !lineText.endsWith(";") && ESM_CONTINUATION_RE.test(lineText)) {
      endsWithContinuation = true;
    }

    if (!inBlockComment && paren === 0 && brace === 0 && bracket === 0 && !endsWithContinuation) {
      return lineEnd;
    }
    if (lineEnd >= len) return len;
    pos = lineEnd + 1;
  }
  return len;
}

/** 从指定开标签后向前栈式查找匹配的闭合标签 `</Name>` */
/** 跳过反引号代码片段（兼容内联 `...` / ``...`` 与多行围栏 ```...```），返回闭合后的下标 */
export function skipBacktickSpan(src: string, start: number): number {
  const len = src.length;
  let ticks = 0;
  while (start + ticks < len && src[start + ticks] === "`") ticks++;
  if (!ticks) return start;
  const isFence = ticks >= 3 && (start === 0 || src[start - 1] === "\n" || src[start - 1] === " ");
  let i = start + ticks;
  while (i < len) {
    if (src[i] === "`") {
      let close = 0;
      while (i + close < len && src[i + close] === "`") close++;
      if (
        isFence
          ? close >= ticks && (i === 0 || src[i - 1] === "\n" || src[i - 1] === " ")
          : close === ticks
      ) {
        return i + close;
      }
      i += close;
      continue;
    }
    i++;
  }
  return start + ticks;
}

function findMatchingJsxClose(
  src: string,
  afterOpen: number,
  name: string,
  requireStandaloneLine: boolean,
): { closeStart: number; closeEnd: number } | null {
  const len = src.length;
  let depth = 1;
  let pos = afterOpen;

  while (pos < len) {
    if (requireStandaloneLine) {
      const lineStart = pos;
      const lineEnd = lineEndAt(src, lineStart);
      const line = src.slice(lineStart, lineEnd);
      if (CODE_SLOT_LINE_RE.test(line)) {
        pos = lineEnd < len ? lineEnd + 1 : len;
        continue;
      }
      const lead = line.length - line.trimStart().length;
      if (leadingSpacesCount(line) < 4 && line[lead] === "<") {
        const tag = findJsxTagEnd(src, lineStart + lead);
        if (tag && tag.name === name) {
          const tagLineEnd = lineEndAt(src, tag.end + 1);
          if (onlyLineWs(src, tag.end + 1, tagLineEnd)) {
            if (tag.kind === "open") depth++;
            else if (tag.kind === "close") {
              depth--;
              if (depth === 0) return { closeStart: lineStart + lead, closeEnd: tag.end };
            }
            pos = tagLineEnd < len ? tagLineEnd + 1 : len;
            continue;
          }
        }
      }
      pos = lineEnd < len ? lineEnd + 1 : len;
      continue;
    }

    const ch = src[pos];
    if (ch === "`") {
      pos = skipBacktickSpan(src, pos);
      continue;
    }
    if (ch === "{") {
      const end = findBalancedBraceEnd(src, pos, true);
      pos = end < 0 ? pos + 1 : end + 1;
      continue;
    }
    if (ch === "<") {
      const tag = findJsxTagEnd(src, pos);
      if (tag && tag.name === name) {
        if (tag.kind === "open") depth++;
        else if (tag.kind === "close") {
          depth--;
          if (depth === 0) return { closeStart: pos, closeEnd: tag.end };
        }
        pos = tag.end + 1;
        continue;
      }
    }
    pos++;
  }
  return null;
}

/** 判断开闭标签内部是否包含缩进 JSX 子标签或缩进 ≥4 空格的非列表续行内容（跳过顶层完整子组件块） */
function interiorNeedsAtomicBlock(interior: string): boolean {
  const len = interior.length;
  let pos = 0;
  let listContentIndent = 0;

  while (pos < len) {
    const lineStart = pos;
    const lineEnd = lineEndAt(interior, lineStart);
    const line = interior.slice(lineStart, lineEnd);

    if (!line.trim() || CODE_SLOT_LINE_RE.test(line)) {
      pos = lineEnd < len ? lineEnd + 1 : len;
      continue;
    }

    const indent = leadingSpacesCount(line);
    const lead = line.length - line.trimStart().length;
    const trimmed = line.slice(lead);

    if (LIST_ITEM_RE.test(line)) {
      const marker = trimmed.match(/^(?:[-*+]|\d{1,9}[.)])[ \t]+/);
      listContentIndent = indent + (marker ? marker[0].length : 2);
      pos = lineEnd < len ? lineEnd + 1 : len;
      continue;
    }
    if (listContentIndent > 0 && indent < listContentIndent) {
      listContentIndent = 0;
    }

    // 顶层未缩进的完整子组件块（如 <Tabs>...</Tabs> 或多行 <QRCode\n  value="..."\n/>）交由 scanMdxBlocks 独立扫描
    if (indent < 2 && trimmed[0] === "<") {
      const tag = findJsxTagEnd(interior, lineStart + lead);
      if (tag) {
        const tagLineEnd = lineEndAt(interior, tag.end + 1);
        const trailingWs = onlyLineWs(interior, tag.end + 1, tagLineEnd);
        if (tag.kind === "self" && trailingWs) {
          pos = tagLineEnd < len ? tagLineEnd + 1 : len;
          continue;
        }
        if (tag.kind === "open") {
          const match = findMatchingJsxClose(
            interior,
            trailingWs ? (tagLineEnd < len ? tagLineEnd + 1 : len) : tag.end + 1,
            tag.name,
            trailingWs,
          );
          if (match) {
            const closeLineEnd = lineEndAt(interior, match.closeEnd + 1);
            if (onlyLineWs(interior, match.closeEnd + 1, closeLineEnd)) {
              pos = closeLineEnd < len ? closeLineEnd + 1 : len;
              continue;
            }
          }
        }
      }
    }

    if (indent >= 2 && trimmed[0] === "<") {
      const tag = findJsxTagEnd(trimmed, 0);
      if (tag) return true;
    }
    if (indent >= 4 && !(listContentIndent > 0 && indent >= listContentIndent)) {
      return true;
    }

    pos = lineEnd < len ? lineEnd + 1 : len;
  }
  return false;
}

/**
 * 线性扫描已剥离 Frontmatter 并保护代码占位符（`@@BLUE_CODE_n@@`）的 MDX 文档顶层结构。
 * 返回不重叠且按出现顺序排列的块区间列表。
 */
export function scanMdxBlocks(src: string): MdxBlockSpan[] {
  const spans: MdxBlockSpan[] = [];
  const len = src.length;
  let pos = 0;

  while (pos < len) {
    const lineStart = pos;
    const lineEnd = lineEndAt(src, lineStart);
    const line = src.slice(lineStart, lineEnd);

    // 跳过空行、代码占位符行和缩进 ≥ 4 空格的行
    if (!line.trim() || CODE_SLOT_LINE_RE.test(line) || leadingSpacesCount(line) >= 4) {
      pos = lineEnd < len ? lineEnd + 1 : len;
      continue;
    }

    const lead = line.length - line.trimStart().length;
    const trimmedStart = lineStart + lead;
    const ch = src[trimmedStart];

    // 1. 块级 JSX 注释：{/* ... */}
    if (src.startsWith("{/*", trimmedStart)) {
      const close = src.indexOf("*/}", trimmedStart + 3);
      if (close >= 0) {
        const after = close + 3;
        const closeLineEnd = lineEndAt(src, after);
        if (onlyLineWs(src, after, closeLineEnd)) {
          spans.push({
            start: lineStart,
            end: closeLineEnd,
            kind: "comment",
            raw: src.slice(lineStart, closeLineEnd),
          });
          pos = closeLineEnd < len ? closeLineEnd + 1 : len;
          continue;
        }
      }
    }

    // 2. 顶层 ESM import / export 声明（相邻无空行则合并为一个块）
    if (ESM_START_RE.test(line.slice(lead))) {
      let blockEnd = scanEsmStatementEnd(src, trimmedStart);
      let nextPos = blockEnd < len ? blockEnd + 1 : len;
      while (nextPos < len) {
        const nextLineEnd = lineEndAt(src, nextPos);
        const nextLine = src.slice(nextPos, nextLineEnd);
        if (
          !nextLine.trim() ||
          CODE_SLOT_LINE_RE.test(nextLine) ||
          leadingSpacesCount(nextLine) >= 4
        ) {
          break;
        }
        const nextLead = nextLine.length - nextLine.trimStart().length;
        if (!ESM_START_RE.test(nextLine.slice(nextLead))) break;
        blockEnd = scanEsmStatementEnd(src, nextPos + nextLead);
        nextPos = blockEnd < len ? blockEnd + 1 : len;
      }
      spans.push({
        start: lineStart,
        end: blockEnd,
        kind: "esm",
        raw: src.slice(lineStart, blockEnd),
      });
      pos = nextPos;
      continue;
    }

    // 3. 块级 JS 表达式：{...}
    if (ch === "{") {
      const close = findBalancedBraceEnd(src, trimmedStart, true);
      if (close >= 0) {
        const closeLineEnd = lineEndAt(src, close + 1);
        if (onlyLineWs(src, close + 1, closeLineEnd)) {
          spans.push({
            start: lineStart,
            end: closeLineEnd,
            kind: "expression",
            raw: src.slice(lineStart, closeLineEnd),
          });
          pos = closeLineEnd < len ? closeLineEnd + 1 : len;
          continue;
        }
      }
    }

    // 4. 块级 JSX 组件标签
    if (ch === "<") {
      const tag = findJsxTagEnd(src, trimmedStart);
      if (tag) {
        const tagLineEnd = lineEndAt(src, tag.end + 1);
        const trailingWs = onlyLineWs(src, tag.end + 1, tagLineEnd);

        if (tag.kind === "self" && trailingWs) {
          spans.push({
            start: lineStart,
            end: tagLineEnd,
            kind: "jsx-self",
            raw: src.slice(lineStart, tagLineEnd),
          });
          pos = tagLineEnd < len ? tagLineEnd + 1 : len;
          continue;
        }

        if (tag.kind === "close" && trailingWs) {
          spans.push({
            start: lineStart,
            end: tagLineEnd,
            kind: "jsx-close",
            raw: src.slice(lineStart, tagLineEnd),
          });
          pos = tagLineEnd < len ? tagLineEnd + 1 : len;
          continue;
        }

        if (tag.kind === "open") {
          if (!trailingWs) {
            // 情况 1：同行内有非空白内容 → 找匹配的闭合标签且闭合后仅空白才作为块级 jsx-block
            const match = findMatchingJsxClose(src, tag.end + 1, tag.name, false);
            if (match) {
              const closeLineEnd = lineEndAt(src, match.closeEnd + 1);
              if (onlyLineWs(src, match.closeEnd + 1, closeLineEnd)) {
                spans.push({
                  start: lineStart,
                  end: closeLineEnd,
                  kind: "jsx-block",
                  raw: src.slice(lineStart, closeLineEnd),
                });
                pos = closeLineEnd < len ? closeLineEnd + 1 : len;
                continue;
              }
            }
          } else {
            // 情况 2：开标签独占起止行
            const afterOpenLine = tagLineEnd < len ? tagLineEnd + 1 : len;
            const match = findMatchingJsxClose(src, afterOpenLine, tag.name, true);
            if (match) {
              const interior = src.slice(afterOpenLine, match.closeStart);
              const compactDetails =
                (tag.name.toLowerCase() === "details" || tag.name.toLowerCase() === "accordion") &&
                interior.trim().length > 0 &&
                !interior.includes("\n\n");
              if (compactDetails || interiorNeedsAtomicBlock(interior)) {
                const closeLineEnd = lineEndAt(src, match.closeEnd + 1);
                spans.push({
                  start: lineStart,
                  end: closeLineEnd,
                  kind: "jsx-block",
                  raw: src.slice(lineStart, closeLineEnd),
                });
                pos = closeLineEnd < len ? closeLineEnd + 1 : len;
                continue;
              }
            }
            // 包裹普通 Markdown 或未闭合 → 仅提取开标签本身，中间内容保持所见即所得
            spans.push({
              start: lineStart,
              end: tagLineEnd,
              kind: "jsx-open",
              raw: src.slice(lineStart, tagLineEnd),
            });
            pos = afterOpenLine;
            continue;
          }
        }
      }
    }

    pos = lineEnd < len ? lineEnd + 1 : len;
  }

  return spans;
}

/** 从 JSX 开标签文本里提取组件名和简洁属性摘要 */
function extractTagMeta(raw: string): { component: string; attrsSummary: string } {
  const trimmed = raw.trim();
  const tag = findJsxTagEnd(trimmed, 0);
  if (!tag) return { component: "组件", attrsSummary: "" };
  const component = tag.name || "Fragment";
  if (tag.kind === "close") return { component, attrsSummary: "" };

  const innerStart = 1 + tag.name.length;
  const innerEnd = tag.kind === "self" ? tag.end - 1 : tag.end;
  const rawAttrs = trimmed.slice(innerStart, innerEnd).trim();
  if (!rawAttrs) return { component, attrsSummary: "" };
  return { component, attrsSummary: truncateText(rawAttrs, 48) };
}

/** 生成克制、普通用户易懂的 MDX 块摘要（用于编辑器节点视图与分屏预览） */
export function parseMdxBlockSummary(kind: MdxBlockKind, raw: string): MdxBlockSummary {
  const trimmed = raw.trim();
  switch (kind) {
    case "frontmatter": {
      const lines = trimmed
        .replace(/^---[ \t]*\n?/, "")
        .replace(/\n?(?:---|\.\.\.)[ \t]*$/, "")
        .split("\n");
      const meta: Record<string, string> = {};
      let fieldCount = 0;
      for (const line of lines) {
        const m = line.match(/^([A-Za-z_][\w-]*):[ \t]*(.+)$/);
        if (!m) continue;
        fieldCount++;
        const key = m[1].toLowerCase();
        if (["title", "date", "description", "tags", "author"].includes(key) && !meta[key]) {
          meta[key] = m[2].trim().replace(/^['"]|['"]$/g, "");
        }
      }
      const title = meta.title
        ? truncateText(meta.title, 48)
        : fieldCount
          ? `共 ${fieldCount} 项属性`
          : "空属性区";
      const extras = [meta.date, meta.author, meta.tags].filter(Boolean).join(" · ");
      const detail = extras
        ? truncateText(extras, 52)
        : meta.description
          ? truncateText(meta.description, 52)
          : undefined;
      return { badge: "文档属性", title, detail };
    }
    case "esm": {
      const lines = trimmed.split("\n").filter((l) => l.trim());
      const first = lines[0] || "";
      const isExport = /^export\b/.test(first);
      const count = lines.filter((l) => ESM_START_RE.test(l.trimStart())).length || 1;
      return {
        badge: isExport ? "导出" : "导入",
        title: truncateText(first, 56),
        detail: count > 1 ? `共 ${count} 条声明` : undefined,
      };
    }
    case "jsx-open": {
      const { component, attrsSummary } = extractTagMeta(trimmed);
      return {
        badge: `<${component}>`,
        title: attrsSummary || "组件开始",
        component,
      };
    }
    case "jsx-close": {
      const { component } = extractTagMeta(trimmed);
      return {
        badge: `</${component}>`,
        title: "组件结束",
        component,
      };
    }
    case "jsx-self": {
      const { component, attrsSummary } = extractTagMeta(trimmed);
      return {
        badge: `<${component} />`,
        title: attrsSummary || "组件占位",
        component,
      };
    }
    case "jsx-block": {
      const { component, attrsSummary } = extractTagMeta(trimmed);
      const lineCount = trimmed.split("\n").length;
      return {
        badge: `<${component}>`,
        title: attrsSummary || (lineCount > 1 ? `组件块（${lineCount} 行）` : "组件块"),
        detail: attrsSummary && lineCount > 1 ? `${lineCount} 行` : undefined,
        component,
      };
    }
    case "comment": {
      const inner = trimmed
        .replace(/^\{\/\*/, "")
        .replace(/\*\/\}$/, "")
        .trim();
      return {
        badge: "注释",
        title: inner ? truncateText(inner, 56) : "空注释",
      };
    }
    case "expression": {
      const inner = trimmed.slice(1, -1).trim();
      return {
        badge: "表达式",
        title: inner ? truncateText(inner, 56) : "空表达式",
      };
    }
  }
}

/**
 * 栈式配对顶层 `jsx-open` 与 `jsx-close` 块，返回确认闭合的组件区域。
 * 未闭合标签不产生区域，避免误包裹后续正文。
 */
export function pairMdxRegions(
  blocks: ReadonlyArray<{ kind: MdxBlockKind; raw: string } | undefined>,
): MdxRegion[] {
  const regions: MdxRegion[] = [];
  const stack: Array<{ component: string; index: number }> = [];
  const positions = new Map<string, number[]>();

  const popAt = (component: string, pos: number) => {
    const list = positions.get(component);
    if (list?.length && list[list.length - 1] === pos) list.pop();
  };

  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    if (!block) continue;
    if (block.kind === "jsx-open") {
      const { component } = extractTagMeta(block.raw);
      const pos = stack.length;
      stack.push({ component, index });
      let list = positions.get(component);
      if (!list) positions.set(component, (list = []));
      list.push(pos);
      continue;
    }
    if (block.kind === "jsx-close") {
      const { component } = extractTagMeta(block.raw);
      const list = positions.get(component);
      if (!list?.length) continue;
      const pos = list.pop()!;
      const frame = stack[pos];
      while (stack.length > pos) {
        const dropped = stack.pop()!;
        popAt(dropped.component, stack.length);
      }
      regions.push({ open: frame.index, close: index, component: frame.component });
    }
  }

  return regions;
}

/** 剥离 JSX/HTML 标签与注释，仅保留可读纯文本（供发布/导出/Word 使用） */
function stripJsxMarkup(input: string): string {
  let out = "";
  const len = input.length;
  let i = 0;
  while (i < len) {
    if (input[i] === "`") {
      const end = skipBacktickSpan(input, i);
      out += input.slice(i, end);
      i = end;
      continue;
    }
    if (input.startsWith("{/*", i)) {
      const end = input.indexOf("*/}", i + 3);
      i = end < 0 ? len : end + 3;
      continue;
    }
    if (input[i] === "<") {
      const jsx = findJsxTagEnd(input, i);
      if (jsx) {
        i = jsx.end + 1;
        continue;
      }
      // 跳过简单 HTML 标签，避免输出裸标签源码
      const next = input[i + 1];
      if (next === "/" || (next && /[A-Za-z]/.test(next))) {
        let j = i + 1;
        while (j < len && input[j] !== ">") {
          if (input[j] === '"' || input[j] === "'") {
            const q = skipQuotedString(input, j, true);
            if (q < 0) break;
            j = q;
            continue;
          }
          j = skipEscape(input, j);
        }
        if (j < len && input[j] === ">") {
          i = j + 1;
          continue;
        }
      }
    }
    out += input[i++];
  }
  return out
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** 提取 MDX 块在导出/发布/纯文本统计中的可读文字（元信息与未知标签返回空串） */
export function extractMdxReadableText(kind: MdxBlockKind, raw: string): string {
  if (kind === "jsx-self") {
    const qr = parseBuiltinQrCode(raw, "jsx-self");
    if (qr) return [qr.title, qr.description, qr.value].filter(Boolean).join(" — ");
    const card = parseBuiltinCard(raw, "jsx-self");
    if (card) return [card.title, card.description].filter(Boolean).join(" — ");
    return "";
  }
  if (kind !== "jsx-block") return "";
  const qr = parseBuiltinQrCode(raw, "jsx-block");
  if (qr) return [qr.title, qr.description, qr.value].filter(Boolean).join(" — ");
  const tabs = parseBuiltinTabs(raw);
  if (tabs) {
    return tabs.tabs
      .map((t) => `${t.title}: ${stripJsxMarkup(t.body)}`.replace(/:\s*$/, ""))
      .filter(Boolean)
      .join(" ");
  }
  const card = parseBuiltinCard(raw, "jsx-block");
  if (card) {
    return [card.title, card.description, stripJsxMarkup(card.body ?? "")]
      .filter(Boolean)
      .join(" ");
  }
  return stripJsxMarkup(raw);
}

/** 提取 MDX 行内节点在导出/发布/纯文本统计中的可读文字 */
export function extractMdxInlineReadableText(kind: MdxInlineKind, raw: string): string {
  if (kind !== "jsx") return "";
  return stripJsxMarkup(raw);
}

function renderQrCodeHtml(qr: BuiltinQrCodeInfo): string {
  const dataUrl = encodeQrDataUrl(qr.value, {
    size: qr.size,
    color: qr.color,
    bg: qr.bg,
    ecc: qr.ecc,
  });
  const isCard = Boolean(qr.title || qr.description);
  const alt = escapeHtml(qr.title || "二维码");
  const mediaHtml = dataUrl
    ? `<div class="mdx-ui-qrcode-media"><img class="mdx-ui-qrcode-img" src="${dataUrl}" width="${qr.size}" height="${qr.size}" alt="${alt}" /></div>`
    : `<div class="mdx-ui-qrcode-error">二维码内容过长，请精简链接或文本</div>`;

  if (!isCard) {
    return `<div class="mdx-ui-qrcode is-compact" data-component="QRCode">${mediaHtml}</div>`;
  }
  const titleHtml = qr.title
    ? `<div class="mdx-ui-qrcode-title">${escapeHtml(qr.title)}</div>`
    : "";
  const descHtml = qr.description
    ? `<div class="mdx-ui-qrcode-desc">${escapeHtml(qr.description)}</div>`
    : "";
  const urlHtml = /^https?:\/\//i.test(qr.value)
    ? `<div class="mdx-ui-qrcode-url">${escapeHtml(qr.value)}</div>`
    : "";
  return `<div class="mdx-ui-qrcode is-card" data-component="QRCode"><div class="mdx-ui-qrcode-meta">${titleHtml}${descHtml}${urlHtml}</div>${mediaHtml}</div>`;
}

/** 生成完全转义的安全 MDX 预览/发布 HTML（支持 L2 内置组件；publish 模式展开全部页签与折叠且隐藏元信息） */
export function renderMdxPreviewHtml(
  kind: MdxBlockKind,
  raw: string,
  renderBody?: (markdownBody: string) => string,
  mode: "preview" | "publish" = "preview",
): string {
  const safeBody = (md: string) =>
    md.trim() ? (renderBody ? renderBody(md) : `<p>${escapeHtml(md)}</p>`) : "";

  if (kind === "jsx-block") {
    const tabs = parseBuiltinTabs(raw);
    if (tabs) {
      if (mode === "publish") {
        const sections = tabs.tabs
          .map(
            (tab) =>
              `<div class="mdx-ui-tab-section"><div class="mdx-ui-tab-section-head">${escapeHtml(tab.title)}</div><div class="mdx-ui-tab-section-body">${safeBody(tab.body)}</div></div>`,
          )
          .join("");
        return `<div class="mdx-ui-tabs-static" data-component="Tabs">${sections}</div>`;
      }
      const buttons = tabs.tabs
        .map((tab, idx) => {
          const active = idx === tabs.defaultIndex;
          return `<button type="button" class="mdx-ui-tab-btn${active ? " is-active" : ""}" role="tab" aria-selected="${active ? "true" : "false"}" data-tab-index="${idx}">${escapeHtml(tab.title)}</button>`;
        })
        .join("");
      const panels = tabs.tabs
        .map((tab, idx) => {
          const active = idx === tabs.defaultIndex;
          return `<div class="mdx-ui-tab-panel" role="tabpanel" data-tab-index="${idx}"${active ? "" : " hidden"}>${safeBody(tab.body)}</div>`;
        })
        .join("");
      return `<div class="mdx-ui-tabs" data-component="Tabs"><div class="mdx-ui-tabs-bar" role="tablist">${buttons}</div><div class="mdx-ui-tabs-body">${panels}</div></div>`;
    }

    const callout = parseBuiltinCallout(raw);
    if (callout && callout.body !== undefined) {
      return `<div class="mdx-ui-callout callout-box" data-tone="${escapeHtml(callout.tone)}" data-kind="${escapeHtml(callout.tone === "danger" ? "warning" : callout.tone)}"><div class="callout-head">${escapeHtml(callout.title)}</div><div class="mdx-ui-body">${safeBody(callout.body)}</div></div>`;
    }

    const details = parseBuiltinDetails(raw);
    if (details && details.body !== undefined) {
      if (mode === "publish") {
        return `<div class="mdx-ui-details-static"><div class="mdx-ui-details-title">${escapeHtml(details.summary)}</div><div class="mdx-ui-details-body">${safeBody(details.body)}</div></div>`;
      }
      return `<details class="mdx-ui-details"${details.open ? " open" : ""}><summary>${escapeHtml(details.summary)}</summary><div class="mdx-ui-details-body">${safeBody(details.body)}</div></details>`;
    }

    const qr = parseBuiltinQrCode(raw, "jsx-block");
    if (qr) return renderQrCodeHtml(qr);

    const card = parseBuiltinCard(raw, "jsx-block");
    if (card) {
      const titleHtml = card.href
        ? `<a class="mdx-ui-card-link" href="${escapeHtml(card.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(card.title)}</a>`
        : escapeHtml(card.title);
      const descHtml = card.description
        ? `<div class="mdx-ui-card-desc">${escapeHtml(card.description)}</div>`
        : "";
      const bodyHtml = card.body ? `<div class="mdx-ui-body">${safeBody(card.body)}</div>` : "";
      return `<div class="mdx-ui-card"><div class="mdx-ui-card-title">${titleHtml}</div>${descHtml}${bodyHtml}</div>`;
    }
  }

  if (kind === "jsx-self") {
    const qr = parseBuiltinQrCode(raw, "jsx-self");
    if (qr) return renderQrCodeHtml(qr);

    const card = parseBuiltinCard(raw, "jsx-self");
    if (card) {
      const titleHtml = card.href
        ? `<a class="mdx-ui-card-link" href="${escapeHtml(card.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(card.title)}</a>`
        : escapeHtml(card.title);
      const descHtml = card.description
        ? `<div class="mdx-ui-card-desc">${escapeHtml(card.description)}</div>`
        : "";
      return `<div class="mdx-ui-card"><div class="mdx-ui-card-title">${titleHtml}</div>${descHtml}</div>`;
    }
  }

  if (mode === "publish") {
    const text = extractMdxReadableText(kind, raw);
    return text ? `<p>${escapeHtml(text)}</p>` : "";
  }

  const summary = parseMdxBlockSummary(kind, raw);
  const badge = escapeHtml(summary.badge);
  const title = escapeHtml(summary.title);
  const detail = summary.detail
    ? `<span class="mdx-preview-detail">${escapeHtml(summary.detail)}</span>`
    : "";
  return `<div class="mdx-preview-card" data-kind="${escapeHtml(kind)}"><span class="mdx-preview-badge">${badge}</span><span class="mdx-preview-title">${title}</span>${detail}</div>`;
}
