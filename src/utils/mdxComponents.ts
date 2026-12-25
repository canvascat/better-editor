// MDX L2 通用内置组件与静态属性解析层（不绑定特定框架、零第三方依赖、绝不执行任意 JS）

import { findBalancedBraceEnd, findJsxTagEnd, skipBacktickSpan } from "./mdx";
import type { QrEccLevel } from "./qrcode";

export type BuiltinCalloutTone = "note" | "tip" | "warning" | "important" | "danger";
export type BuiltinBadgeTone = "default" | "info" | "success" | "warning" | "danger" | "purple";

export type BuiltinRegionStyle =
  | { kind: "callout"; tone: BuiltinCalloutTone; title: string }
  | { kind: "card"; title: string; description?: string; href?: string; icon?: string }
  | { kind: "steps"; title?: string }
  | { kind: "details"; summary: string; open: boolean };

export type BuiltinInlineInfo =
  | { kind: "badge"; text: string; tone: BuiltinBadgeTone }
  | { kind: "kbd"; text: string };

export interface BuiltinTabPanel {
  title: string;
  value: string;
  body: string;
}

export interface BuiltinTabsInfo {
  tabs: BuiltinTabPanel[];
  defaultIndex: number;
}

export interface BuiltinCardInfo {
  title: string;
  description?: string;
  href?: string;
  icon?: string;
  body?: string;
}

export interface BuiltinDetailsInfo {
  summary: string;
  open: boolean;
  body?: string;
}

export interface BuiltinQrCodeInfo {
  value: string;
  title?: string;
  description?: string;
  size: number;
  color: string;
  bg: string;
  ecc: QrEccLevel;
}

const CALLOUT_NAME_TONES: Record<string, BuiltinCalloutTone> = {
  callout: "note",
  note: "note",
  info: "note",
  tip: "tip",
  warning: "warning",
  caution: "warning",
  important: "important",
  alert: "danger",
  danger: "danger",
};

const CALLOUT_DEFAULT_TITLES: Record<BuiltinCalloutTone, string> = {
  note: "说明",
  tip: "提示",
  warning: "注意",
  important: "重点",
  danger: "警示",
};

const BUILTIN_CLOSE_NAMES = new Set([
  ...Object.keys(CALLOUT_NAME_TONES),
  "card",
  "steps",
  "details",
  "accordion",
]);

const STATIC_PROP_PATH_RE = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const EXPORT_CONST_RE =
  /^[ \t]*export[ \t]+const[ \t]+([A-Za-z_$][\w$]*)[ \t]*=[ \t]*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|true|false|-?\d+(?:\.\d+)?)[ \t]*;?(?:[ \t]*\/\/.*)?$/;

function isWs(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function unquoteJsString(literal: string): string {
  const trimmed = literal.trim();
  if (trimmed.length < 2) return trimmed;
  const quote = trimmed[0];
  if ((quote !== '"' && quote !== "'") || trimmed[trimmed.length - 1] !== quote) return trimmed;
  let out = "";
  for (let i = 1; i < trimmed.length - 1; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length - 1) {
      const next = trimmed[++i];
      if (next === "n") out += "\n";
      else if (next === "t") out += "\t";
      else if (next === "r") out += "\r";
      else out += next;
    } else {
      out += ch;
    }
  }
  return out;
}

/** 剥离多行文本非空行的最小公共前导缩进，保留相对缩进 */
export function dedentText(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return "";

  let minIndent = Infinity;
  for (const line of lines) {
    if (!line.trim()) continue;
    let indent = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === " ") indent++;
      else if (line[i] === "\t") indent += 2;
      else break;
    }
    if (indent < minIndent) minIndent = indent;
  }
  if (!Number.isFinite(minIndent) || minIndent <= 0) return lines.join("\n");

  return lines
    .map((line) => {
      if (!line.trim()) return "";
      let removed = 0;
      let idx = 0;
      while (idx < line.length && removed < minIndent) {
        if (line[idx] === " ") {
          removed++;
          idx++;
        } else if (line[idx] === "\t") {
          removed += 2;
          idx++;
        } else {
          break;
        }
      }
      return line.slice(idx);
    })
    .join("\n");
}

function parseStaticArrayLiteral(inner: string): string[] | null {
  const text = inner.trim();
  if (!text.startsWith("[") || !text.endsWith("]")) return null;
  const items: string[] = [];
  let i = 1;
  const end = text.length - 1;
  while (i < end) {
    while (i < end && (isWs(text[i]) || text[i] === ",")) i++;
    if (i >= end) break;
    const ch = text[i];
    if (ch !== '"' && ch !== "'") return null;
    let j = i + 1;
    let closed = false;
    while (j < end) {
      if (text[j] === "\\" && j + 1 < end) {
        j += 2;
        continue;
      }
      if (text[j] === ch) {
        closed = true;
        break;
      }
      j++;
    }
    if (!closed) return null;
    items.push(unquoteJsString(text.slice(i, j + 1)));
    i = j + 1;
    while (i < end && isWs(text[i])) i++;
    if (i < end && text[i] !== ",") return null;
  }
  return items;
}

function parseStaticExprValue(exprInner: string): string | boolean | number | string[] | undefined {
  const trimmed = exprInner.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return unquoteJsString(trimmed);
  }
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return parseStaticArrayLiteral(trimmed) ?? undefined;
  }
  return undefined;
}

/** 词法解析 JSX 开标签或自闭合标签中的静态字面量属性 */
export function parseJsxProps(
  tagRaw: string,
): Record<string, string | boolean | number | string[]> {
  const props: Record<string, string | boolean | number | string[]> = {};
  const trimmed = tagRaw.trim();
  const tag = findJsxTagEnd(trimmed, 0);
  if (!tag || tag.kind === "close" || !tag.name) return props;

  let i = 1 + tag.name.length;
  const limit = tag.kind === "self" ? tag.end - 1 : tag.end;

  while (i < limit) {
    while (i < limit && isWs(trimmed[i])) i++;
    if (i >= limit) break;
    if (trimmed[i] === "{") {
      const end = findBalancedBraceEnd(trimmed, i, true);
      if (end < 0 || end >= limit) break;
      i = end + 1;
      continue;
    }
    const nameStart = i;
    while (i < limit) {
      const ch = trimmed[i];
      if (isWs(ch) || ch === "=" || ch === "/" || ch === ">") break;
      i++;
    }
    const propName = trimmed.slice(nameStart, i);
    if (!propName) {
      i++;
      continue;
    }
    while (i < limit && isWs(trimmed[i])) i++;
    if (trimmed[i] !== "=") {
      props[propName] = true;
      continue;
    }
    i++;
    while (i < limit && isWs(trimmed[i])) i++;
    if (i >= limit) break;

    const valCh = trimmed[i];
    if (valCh === '"' || valCh === "'") {
      let j = i + 1;
      while (j < limit) {
        if (trimmed[j] === "\\" && j + 1 < limit) {
          j += 2;
          continue;
        }
        if (trimmed[j] === valCh) break;
        j++;
      }
      if (j < limit && trimmed[j] === valCh) {
        props[propName] = unquoteJsString(trimmed.slice(i, j + 1));
        i = j + 1;
      } else {
        break;
      }
    } else if (valCh === "{") {
      const end = findBalancedBraceEnd(trimmed, i, true);
      if (end < 0 || end >= limit) break;
      const parsed = parseStaticExprValue(trimmed.slice(i + 1, end));
      if (parsed !== undefined) props[propName] = parsed;
      i = end + 1;
    } else {
      while (i < limit && !isWs(trimmed[i])) i++;
    }
  }
  return props;
}

function getStringProp(
  props: Record<string, string | boolean | number | string[]>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return undefined;
}

function sanitizeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  // oxlint-disable-next-line no-control-regex
  const compact = href.replace(/[\u0000-\u0020\u007f-\u009f]/g, "").toLowerCase();
  if (!compact || /^(?:javascript|vbscript|data):/.test(compact)) return undefined;
  if (/^(?:https?:\/\/|mailto:|#)/.test(compact)) return href;
  return /^[a-z][a-z0-9+.-]*:/.test(compact) ? undefined : href;
}

function normalizeCalloutTone(
  raw: string | undefined,
  fallback: BuiltinCalloutTone,
): BuiltinCalloutTone {
  if (!raw) return fallback;
  const key = raw.trim().toLowerCase();
  if (key === "tip" || key === "success") return "tip";
  if (key === "warning" || key === "warn" || key === "caution") return "warning";
  if (key === "important" || key === "purple") return "important";
  if (key === "danger" || key === "error" || key === "alert" || key === "destructive")
    return "danger";
  if (key === "note" || key === "info" || key === "default") return "note";
  return fallback;
}

function normalizeBadgeTone(raw: string | undefined): BuiltinBadgeTone {
  if (!raw) return "default";
  const key = raw.trim().toLowerCase();
  if (key === "info" || key === "blue" || key === "note") return "info";
  if (key === "success" || key === "tip" || key === "green") return "success";
  if (key === "warning" || key === "warn" || key === "caution" || key === "yellow")
    return "warning";
  if (key === "danger" || key === "error" || key === "red" || key === "alert") return "danger";
  if (key === "purple" || key === "important" || key === "violet") return "purple";
  return "default";
}

/** 仅从顶层 `export const foo = <字面量>` 静态提取字符串/数字/布尔常量 */
export function parseStaticExports(raw: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const line of raw.replace(/\r\n?/g, "\n").split("\n")) {
    const match = EXPORT_CONST_RE.exec(line);
    if (!match) continue;
    const [, name, literal] = match;
    if (literal.startsWith('"') || literal.startsWith("'")) {
      vars[name] = unquoteJsString(literal);
    } else {
      vars[name] = literal;
    }
  }
  return vars;
}

/** 从 Frontmatter 简单 `key: value` 行静态提取 `frontmatter.<key>` 映射 */
export function parseFrontmatterVars(raw: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .replace(/^\uFEFF?---[ \t]*\n?/, "")
    .replace(/\n?(?:---|\.\.\.)[ \t]*$/, "")
    .split("\n");
  for (const line of lines) {
    const match = /^([A-Za-z_][\w-]*):[ \t]*(.+)$/.exec(line);
    if (!match) continue;
    const [, key, rawValue] = match;
    const value = rawValue.trim();
    if (!value || value.startsWith("[") || value.startsWith("{")) continue;
    vars[`frontmatter.${key}`] =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
        ? unquoteJsString(value)
        : value;
  }
  return vars;
}

/** 从文档块列表构建合并后的静态变量表（仅读 Frontmatter 与 ESM 字面量） */
export function collectStaticMdxVars(
  blocks: ReadonlyArray<{ kind: string; raw: string } | undefined>,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const block of blocks) {
    if (!block) continue;
    if (block.kind === "frontmatter") Object.assign(vars, parseFrontmatterVars(block.raw));
    else if (block.kind === "esm") Object.assign(vars, parseStaticExports(block.raw));
  }
  return vars;
}

/** 安全解析简单静态表达式 `{ident}` / `{frontmatter.title}`，绝不执行 JS */
export function resolveStaticExpression(
  exprRaw: string,
  vars: Record<string, string>,
): string | null {
  const trimmed = exprRaw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  const path = trimmed.slice(1, -1).trim();
  if (!STATIC_PROP_PATH_RE.test(path)) return null;
  return Object.hasOwn(vars, path) ? vars[path] : null;
}

/** 提取原子 JSX 块的开标签与内部正文（若闭合标签匹配） */
function unwrapAtomicJsx(raw: string): {
  name: string;
  openTagRaw: string;
  body: string;
  selfClosing: boolean;
} | null {
  const trimmed = raw.trim();
  const open = findJsxTagEnd(trimmed, 0);
  if (!open || open.kind === "close" || !open.name) return null;
  const openTagRaw = trimmed.slice(0, open.end + 1);
  if (open.kind === "self") {
    return { name: open.name, openTagRaw, body: "", selfClosing: true };
  }
  // 查找匹配的最外层闭合标签
  let depth = 1;
  let i = open.end + 1;
  const len = trimmed.length;
  while (i < len) {
    if (trimmed[i] === "`") {
      i = skipBacktickSpan(trimmed, i);
      continue;
    }
    if (trimmed[i] === "{") {
      const end = findBalancedBraceEnd(trimmed, i, true);
      i = end >= 0 ? end + 1 : i + 1;
      continue;
    }
    if (trimmed[i] === "<") {
      const tag = findJsxTagEnd(trimmed, i);
      if (tag && tag.name === open.name) {
        if (tag.kind === "open") depth++;
        else if (tag.kind === "close") {
          depth--;
          if (depth === 0) {
            return {
              name: open.name,
              openTagRaw,
              body: trimmed.slice(open.end + 1, i),
              selfClosing: false,
            };
          }
        }
        i = tag.end + 1;
        continue;
      }
    }
    i++;
  }
  return null;
}

export function parseBuiltinCallout(
  tagRaw: string,
): { tone: BuiltinCalloutTone; title: string; body?: string } | null {
  const unwrapped = unwrapAtomicJsx(tagRaw);
  const openInfo = unwrapped
    ? { name: unwrapped.name, openTagRaw: unwrapped.openTagRaw, body: dedentText(unwrapped.body) }
    : (() => {
        const trimmed = tagRaw.trim();
        const tag = findJsxTagEnd(trimmed, 0);
        if (!tag || tag.kind === "close" || !tag.name) return null;
        return { name: tag.name, openTagRaw: trimmed.slice(0, tag.end + 1), body: undefined };
      })();
  if (!openInfo) return null;

  const baseTone = CALLOUT_NAME_TONES[openInfo.name.toLowerCase()];
  if (!baseTone) return null;
  const props = parseJsxProps(openInfo.openTagRaw);
  const tone = normalizeCalloutTone(
    getStringProp(props, ["type", "variant", "kind", "status"]),
    baseTone,
  );
  const title = getStringProp(props, ["title", "label"]) ?? CALLOUT_DEFAULT_TITLES[tone];
  return openInfo.body !== undefined ? { tone, title, body: openInfo.body } : { tone, title };
}

export function parseBuiltinCard(
  raw: string,
  kind: "jsx-open" | "jsx-self" | "jsx-block",
): BuiltinCardInfo | null {
  const trimmed = raw.trim();
  const unwrapped = kind === "jsx-block" || kind === "jsx-self" ? unwrapAtomicJsx(trimmed) : null;
  const openTagRaw = unwrapped ? unwrapped.openTagRaw : trimmed;
  const tag = findJsxTagEnd(openTagRaw, 0);
  if (!tag || tag.kind === "close" || tag.name.toLowerCase() !== "card") return null;

  const props = parseJsxProps(openTagRaw);
  const title = getStringProp(props, ["title", "label", "name"]) ?? "卡片";
  const description = getStringProp(props, ["description", "subtitle", "summary"]);
  const href = sanitizeHref(getStringProp(props, ["href", "url", "link"]));
  const icon = getStringProp(props, ["icon"]);
  const body = unwrapped && !unwrapped.selfClosing ? dedentText(unwrapped.body) : undefined;
  return { title, description, href, icon, body };
}

export function parseBuiltinDetails(raw: string): BuiltinDetailsInfo | null {
  const trimmed = raw.trim();
  const unwrapped = unwrapAtomicJsx(trimmed);
  const openTagRaw = unwrapped ? unwrapped.openTagRaw : trimmed;
  const tag = findJsxTagEnd(openTagRaw, 0);
  if (!tag || tag.kind === "close") return null;
  const lower = tag.name.toLowerCase();
  if (lower !== "details" && lower !== "accordion") return null;
  const props = parseJsxProps(openTagRaw);
  const summary = getStringProp(props, ["title", "summary", "label"]) ?? "展开详情";
  const open = props.open === true || props.defaultOpen === true;
  const body = unwrapped && !unwrapped.selfClosing ? dedentText(unwrapped.body) : undefined;
  return { summary, open, body };
}

export function isBuiltinSteps(tagRaw: string): boolean {
  const tag = findJsxTagEnd(tagRaw.trim(), 0);
  return Boolean(tag && tag.kind === "open" && tag.name.toLowerCase() === "steps");
}

export function isBuiltinCloseTag(tagRaw: string): boolean {
  const tag = findJsxTagEnd(tagRaw.trim(), 0);
  return Boolean(tag && tag.kind === "close" && BUILTIN_CLOSE_NAMES.has(tag.name.toLowerCase()));
}

/** 解析包裹型 `<Tabs>` 块及其直接子级 `<Tab>` / `<TabItem>` 面板 */
export function parseBuiltinTabs(raw: string): BuiltinTabsInfo | null {
  const unwrapped = unwrapAtomicJsx(raw);
  if (!unwrapped || unwrapped.selfClosing || unwrapped.name.toLowerCase() !== "tabs") return null;

  const props = parseJsxProps(unwrapped.openTagRaw);
  const itemsProp = Array.isArray(props.items) ? props.items : [];
  const inner = unwrapped.body;
  const tabs: BuiltinTabPanel[] = [];

  let i = 0;
  const len = inner.length;
  while (i < len) {
    if (inner[i] === "{") {
      const end = findBalancedBraceEnd(inner, i, true);
      i = end >= 0 ? end + 1 : i + 1;
      continue;
    }
    if (inner[i] === "<") {
      const tag = findJsxTagEnd(inner, i);
      if (tag && tag.kind === "open") {
        const lower = tag.name.toLowerCase();
        if (
          lower === "tab" ||
          lower === "tabitem" ||
          lower === "tabs.tab" ||
          lower === "tabs.item"
        ) {
          const childOpenRaw = inner.slice(i, tag.end + 1);
          const childProps = parseJsxProps(childOpenRaw);
          // 栈式查找匹配的闭合标签
          let depth = 1;
          let scan = tag.end + 1;
          let closeStart = -1;
          let closeEnd = -1;
          while (scan < len) {
            if (inner[scan] === "{") {
              const end = findBalancedBraceEnd(inner, scan, true);
              scan = end >= 0 ? end + 1 : scan + 1;
              continue;
            }
            if (inner[scan] === "<") {
              const sub = findJsxTagEnd(inner, scan);
              if (sub && sub.name === tag.name) {
                if (sub.kind === "open") depth++;
                else if (sub.kind === "close") {
                  depth--;
                  if (depth === 0) {
                    closeStart = scan;
                    closeEnd = sub.end;
                    break;
                  }
                }
                scan = sub.end + 1;
                continue;
              }
            }
            scan++;
          }
          if (closeStart >= 0) {
            const idx = tabs.length;
            const title =
              getStringProp(childProps, ["title", "label", "name", "value"]) ??
              itemsProp[idx] ??
              `页签 ${idx + 1}`;
            const value = getStringProp(childProps, ["value", "id"]) ?? title;
            const body = dedentText(inner.slice(tag.end + 1, closeStart));
            tabs.push({ title, value, body });
            i = closeEnd + 1;
            continue;
          }
        }
      }
    }
    i++;
  }

  if (!tabs.length) return null;

  let defaultIndex = 0;
  if (typeof props.defaultIndex === "number" && Number.isFinite(props.defaultIndex)) {
    defaultIndex = Math.max(0, Math.min(tabs.length - 1, Math.floor(props.defaultIndex)));
  } else {
    const defVal = getStringProp(props, ["defaultValue", "default"]);
    if (defVal) {
      const found = tabs.findIndex((t) => t.value === defVal || t.title === defVal);
      if (found >= 0) defaultIndex = found;
    }
  }
  return { tabs, defaultIndex };
}

/** 统一识别包裹型内置组件区域（`<Callout>`, `<Card>`, `<Steps>`, `<Details>` 等） */
export function parseBuiltinRegionStyle(openTagRaw: string): BuiltinRegionStyle | null {
  const callout = parseBuiltinCallout(openTagRaw);
  if (callout) return { kind: "callout", tone: callout.tone, title: callout.title };

  const card = parseBuiltinCard(openTagRaw, "jsx-open");
  if (card) {
    return {
      kind: "card",
      title: card.title,
      description: card.description,
      href: card.href,
      icon: card.icon,
    };
  }

  if (isBuiltinSteps(openTagRaw)) {
    const props = parseJsxProps(openTagRaw);
    const title = getStringProp(props, ["title", "label", "name"]) || "步骤";
    return { kind: "steps", title };
  }

  const details = parseBuiltinDetails(openTagRaw);
  if (details) return { kind: "details", summary: details.summary, open: details.open };

  return null;
}

/** 识别行内内置组件 `<Badge>` / `<Tag>` 与 `<Kbd>` */
export function parseBuiltinInline(raw: string): BuiltinInlineInfo | null {
  const unwrapped = unwrapAtomicJsx(raw);
  if (!unwrapped || unwrapped.selfClosing) return null;
  const lower = unwrapped.name.toLowerCase();
  const text = unwrapped.body.replace(/\s+/g, " ").trim();
  if (!text) return null;

  if (lower === "badge" || lower === "tag") {
    const props = parseJsxProps(unwrapped.openTagRaw);
    const tone = normalizeBadgeTone(getStringProp(props, ["type", "variant", "color", "tone"]));
    return { kind: "badge", text, tone };
  }
  if (lower === "kbd") {
    return { kind: "kbd", text };
  }
  return null;
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function normalizeHexColor(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  return trimmed && HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function normalizeQrEcc(raw: string | undefined): QrEccLevel {
  const upper = raw?.trim().toUpperCase();
  if (upper === "L" || upper === "M" || upper === "Q" || upper === "H") return upper;
  return "M";
}

/** 识别内置 `<QRCode />` / `<QRCode>说明文字</QRCode>` 组件（仅静态属性，绝不执行 JS） */
export function parseBuiltinQrCode(
  raw: string,
  kind: "jsx-self" | "jsx-block",
): BuiltinQrCodeInfo | null {
  const unwrapped = unwrapAtomicJsx(raw);
  if (!unwrapped) return null;
  if (unwrapped.name.toLowerCase() !== "qrcode") return null;
  if (kind === "jsx-self" && !unwrapped.selfClosing) return null;
  if (kind === "jsx-block" && unwrapped.selfClosing) return null;

  const props = parseJsxProps(unwrapped.openTagRaw);
  const value = getStringProp(props, ["value", "url", "href", "text"]);
  if (!value) return null;

  const title = getStringProp(props, ["title", "label"]);
  const propDesc = getStringProp(props, ["description", "desc", "caption"]);
  const bodyDesc =
    kind === "jsx-block" ? dedentText(unwrapped.body).replace(/\s+/g, " ").trim() : "";
  const description = propDesc || bodyDesc || undefined;

  const rawSize = props.size;
  const parsedSize =
    typeof rawSize === "number"
      ? rawSize
      : typeof rawSize === "string"
        ? Number.parseFloat(rawSize)
        : NaN;
  const size = Number.isFinite(parsedSize)
    ? Math.max(80, Math.min(280, Math.round(parsedSize)))
    : 132;

  const color = normalizeHexColor(getStringProp(props, ["color"]), "#111827");
  const bg = normalizeHexColor(getStringProp(props, ["bg"]), "#ffffff");
  const ecc = normalizeQrEcc(getStringProp(props, ["ecc"]));

  return {
    value,
    title: title || undefined,
    description,
    size,
    color,
    bg,
    ecc,
  };
}
