/** 界面 / 编辑器 / 代码字体：跟随主题、读取本机字体、写入 CSS 变量并供导出使用 */

export const FOLLOW_THEME_FONT = "";
export const USER_FONT_STYLE_ID = "blue-user-font-style";

export type FontRole = "ui" | "editor" | "code";

export interface FontChoiceSettings {
  uiFont?: unknown;
  editorFont?: unknown;
  codeFont?: unknown;
}

export interface ExportFonts {
  ui: string;
  editor: string;
  code: string;
  editorWord: string;
  codeWord: string;
  editorChosen: boolean;
}

const FALLBACKS: Record<FontRole, string> = {
  ui: '"PingFang SC", "Microsoft YaHei", sans-serif',
  editor: '"PingFang SC", "Microsoft YaHei", sans-serif',
  code: '"JetBrains Mono", Consolas, Menlo, monospace',
};

const DEFAULT_EXPORT: ExportFonts = {
  ui: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  editor: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  code: "Consolas, Menlo, monospace",
  editorWord: "Microsoft YaHei",
  codeWord: "Consolas",
  editorChosen: false,
};

let appliedChoice: Required<{ uiFont: string; editorFont: string; codeFont: string }> = {
  uiFont: FOLLOW_THEME_FONT,
  editorFont: FOLLOW_THEME_FONT,
  codeFont: FOLLOW_THEME_FONT,
};

export function normalizeFontChoice(value: unknown): string {
  if (typeof value !== "string") return FOLLOW_THEME_FONT;
  return value.trim();
}

export function quoteFontFamily(name: string): string {
  return `"${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function buildFontStack(family: string, role: FontRole): string {
  return `${quoteFontFamily(family)}, ${FALLBACKS[role]}`;
}

export function primaryFontFamily(stack: string): string {
  const first = stack.split(",")[0]?.trim() ?? "";
  if (!first) return "";
  if (
    (first.startsWith('"') && first.endsWith('"')) ||
    (first.startsWith("'") && first.endsWith("'"))
  ) {
    return first.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  return first;
}

export function fontStackForStyleAttr(stack: string): string {
  return stack.replace(/"/g, "'");
}

function readCssVar(name: string): string {
  if (typeof document === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function ensureUserFontStyle(): HTMLStyleElement {
  let el = document.getElementById(USER_FONT_STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = USER_FONT_STYLE_ID;
  }
  const before =
    document.getElementById("blue-custom-theme-style") ||
    document.getElementById("blue-custom-css-style");
  if (before) document.head.insertBefore(el, before);
  else if (!el.parentNode) document.head.appendChild(el);
  return el;
}

export function applyUserFonts(settings: FontChoiceSettings = {}): void {
  appliedChoice = {
    uiFont: normalizeFontChoice(settings.uiFont),
    editorFont: normalizeFontChoice(settings.editorFont),
    codeFont: normalizeFontChoice(settings.codeFont),
  };

  const rules: string[] = [];
  if (appliedChoice.uiFont) {
    rules.push(`--font-ui: ${buildFontStack(appliedChoice.uiFont, "ui")};`);
  }
  if (appliedChoice.editorFont) {
    const stack = buildFontStack(appliedChoice.editorFont, "editor");
    rules.push(`--font-editor: ${stack};`);
    rules.push("--font-title: var(--font-editor);");
  }
  if (appliedChoice.codeFont) {
    rules.push(`--font-mono: ${buildFontStack(appliedChoice.codeFont, "code")};`);
  }

  if (!rules.length) {
    document.getElementById(USER_FONT_STYLE_ID)?.remove();
    return;
  }

  ensureUserFontStyle().textContent = `:root {\n  ${rules.join("\n  ")}\n}`;
}

function queryLocalFontsApi():
  | ((options?: { postscriptNames?: string[] }) => Promise<Array<{ family?: string }>>)
  | null {
  const host = globalThis as typeof globalThis & {
    queryLocalFonts?: (options?: {
      postscriptNames?: string[];
    }) => Promise<Array<{ family?: string }>>;
  };
  return typeof host.queryLocalFonts === "function" ? host.queryLocalFonts.bind(host) : null;
}

export class FontListError extends Error {
  readonly code: "unsupported" | "denied" | "failed";

  constructor(code: "unsupported" | "denied" | "failed", message: string) {
    super(message);
    this.name = "FontListError";
    this.code = code;
  }
}

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  return document.createElement("canvas").getContext("2d");
}

export function isMonospaceFamily(family: string): boolean {
  const name = family.trim();
  if (!name) return false;
  const ctx = getMeasureContext();
  if (!ctx) return false;
  ctx.font = `72px ${quoteFontFamily(name)}`;
  const narrow = ctx.measureText("iiiiiiiiii").width;
  const wide = ctx.measureText("WWWWWWWWWW").width;
  if (!(narrow > 0) || !(wide > 0)) return false;
  return Math.abs(narrow - wide) / Math.max(narrow, wide) < 0.08;
}

export function filterMonospaceFamilies(families: string[]): string[] {
  return families.filter((family) => isMonospaceFamily(family));
}

export async function listLocalFontFamilies(): Promise<string[]> {
  const query = queryLocalFontsApi();
  if (!query) {
    throw new FontListError("unsupported", "当前浏览器读不到本机字体");
  }
  try {
    const fonts = await query();
    const families = new Set<string>();
    for (const font of fonts) {
      const family = typeof font?.family === "string" ? font.family.trim() : "";
      if (family) families.add(family);
    }
    return [...families].sort((a, b) => a.localeCompare(b, "zh"));
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new FontListError("denied", "需要允许读取本机字体才能选择");
    }
    throw new FontListError("failed", "没能读取本机字体列表");
  }
}

export function resolveExportFonts(): ExportFonts {
  const ui = appliedChoice.uiFont
    ? buildFontStack(appliedChoice.uiFont, "ui")
    : readCssVar("--font-ui") || DEFAULT_EXPORT.ui;
  const editor = appliedChoice.editorFont
    ? buildFontStack(appliedChoice.editorFont, "editor")
    : readCssVar("--font-editor") || DEFAULT_EXPORT.editor;
  const code = appliedChoice.codeFont
    ? buildFontStack(appliedChoice.codeFont, "code")
    : readCssVar("--font-mono") || DEFAULT_EXPORT.code;

  return {
    ui,
    editor,
    code,
    editorWord: primaryFontFamily(editor) || DEFAULT_EXPORT.editorWord,
    codeWord: primaryFontFamily(code) || DEFAULT_EXPORT.codeWord,
    editorChosen: Boolean(appliedChoice.editorFont),
  };
}
