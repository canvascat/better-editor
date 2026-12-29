// 统一快捷键注册表：全局 keydown、设置中心快捷键页、命令面板与提示文案共用单一数据源

import { t, type MessageKey } from "../i18n";
import { isMac } from "../services/bridge";

export type ShortcutCategory = "files" | "nav" | "view" | "edit";

export const SHORTCUT_CATEGORIES: ReadonlyArray<{ id: ShortcutCategory; label: string }> = [
  { id: "files", label: "文件与标签" },
  { id: "nav", label: "导航与搜索" },
  { id: "view", label: "视图与写作" },
  { id: "edit", label: "编辑与发布" },
];

export type CustomizableShortcutId =
  | "openCloudWorkspace"
  | "cmdPalette"
  | "searchWorkspace"
  | "toggleOutline"
  | "toggleSidebar"
  | "toggleSplit"
  | "toggleSource"
  | "toggleImmersive"
  | "toggleFocusMode"
  | "toggleTypewriterMode"
  | "toggleLightDark"
  | "cnTypography"
  | "openPublish"
  | "copyMarkdown";

export interface ShortcutDef {
  id: string;
  category: ShortcutCategory;
  label: string;
  description?: string;
  customizable: boolean;
  defaultCombo: string;
  altDefaultCombo?: string;
  /** 仅用于展示（不参与按键录制与匹配） */
  displayOnly?: string;
}

export const SHORTCUT_DEFS: ReadonlyArray<ShortcutDef> = [
  // 文件与标签
  {
    id: "save",
    category: "files",
    label: "保存当前文档",
    description: "云端工作区默认手动提交推送",
    customizable: false,
    defaultCombo: "Mod+S",
  },
  {
    id: "saveAs",
    category: "files",
    label: "另存为",
    customizable: false,
    defaultCombo: "Mod+Shift+S",
  },
  {
    id: "print",
    category: "files",
    label: "打印当前文档",
    description: "按排版样式与印刷配色打印，源码/分屏下同样生效",
    customizable: false,
    defaultCombo: "Mod+P",
  },
  {
    id: "openFolder",
    category: "files",
    label: "打开本地文件夹",
    customizable: false,
    defaultCombo: "Mod+O",
    altDefaultCombo: "Alt+O",
  },
  {
    id: "openCloudWorkspace",
    category: "files",
    label: "连接云端仓库",
    description: "打开 GitHub / Gitee / WebDAV 连接弹窗",
    customizable: true,
    defaultCombo: "",
  },
  {
    id: "newTab",
    category: "files",
    label: "新建标签页",
    customizable: false,
    defaultCombo: "Mod+N",
    altDefaultCombo: "Alt+N",
  },
  {
    id: "closeTab",
    category: "files",
    label: "关闭当前标签页",
    customizable: false,
    defaultCombo: "Mod+W",
    altDefaultCombo: "Alt+W",
  },
  {
    id: "treeRename",
    category: "files",
    label: "文件树重命名",
    description: "焦点在编辑区外且选中文件树条目时生效",
    customizable: false,
    defaultCombo: "F2",
  },
  {
    id: "treeDelete",
    category: "files",
    label: "文件树删除",
    description: "焦点在编辑区外且选中文件树条目时生效",
    customizable: false,
    defaultCombo: "Delete",
  },

  // 导航与搜索
  {
    id: "cmdPalette",
    category: "nav",
    label: "万能命令面板",
    customizable: true,
    defaultCombo: "Mod+K",
    altDefaultCombo: "Mod+Shift+P",
  },
  {
    id: "findInDoc",
    category: "nav",
    label: "页内查找替换",
    customizable: false,
    defaultCombo: "Mod+F",
  },
  {
    id: "searchWorkspace",
    category: "nav",
    label: "全工作区搜索",
    customizable: true,
    defaultCombo: "Mod+Shift+F",
  },
  {
    id: "toggleOutline",
    category: "nav",
    label: "悬浮大纲目录",
    description: "打开后可用 ↑↓ 选择、Enter 跳转、Esc 关闭",
    customizable: true,
    defaultCombo: "Mod+J",
  },
  {
    id: "openSettings",
    category: "nav",
    label: "设置中心",
    customizable: false,
    defaultCombo: "Mod+,",
  },
  {
    id: "openHelp",
    category: "nav",
    label: "功能说明与速查",
    customizable: false,
    defaultCombo: "F1",
  },

  // 视图与写作
  {
    id: "toggleSidebar",
    category: "view",
    label: "切换侧边栏",
    description: "默认键仅编辑区外生效（编辑区内留给加粗）；改为其他键后全局可用",
    customizable: true,
    defaultCombo: "Mod+B",
  },
  {
    id: "toggleSplit",
    category: "view",
    label: "左右分屏对照",
    customizable: true,
    defaultCombo: "Mod+\\",
  },
  {
    id: "toggleSource",
    category: "view",
    label: "源码 / 富文本切换",
    customizable: true,
    defaultCombo: "Mod+/",
  },
  {
    id: "toggleImmersive",
    category: "view",
    label: "沉浸模式",
    customizable: true,
    defaultCombo: "F11",
  },
  {
    id: "toggleFocusMode",
    category: "view",
    label: "专注模式",
    description: "淡化当前段落以外的文字",
    customizable: true,
    defaultCombo: "",
  },
  {
    id: "toggleTypewriterMode",
    category: "view",
    label: "打字机模式",
    description: "让输入行保持在屏幕中央",
    customizable: true,
    defaultCombo: "",
  },
  {
    id: "fontZoom",
    category: "view",
    label: "字号放大 / 缩小 / 重置",
    description: "也支持按住 Ctrl / ⌘ 滚动鼠标滚轮",
    customizable: false,
    defaultCombo: "",
    displayOnly: "Mod+= / Mod+- / Mod+0",
  },
  {
    id: "toggleLightDark",
    category: "view",
    label: "切换浅色 / 深色皮肤",
    customizable: true,
    defaultCombo: "Mod+Shift+D",
  },
  {
    id: "cnTypography",
    category: "view",
    label: "中文排版管家",
    description: "一键修正中英文空格与标点",
    customizable: true,
    defaultCombo: "Alt+Shift+T",
    altDefaultCombo: "Mod+Shift+T",
  },
  {
    id: "cssEmergencyReset",
    category: "view",
    label: "自定义 CSS 急救重置",
    description: "样式写坏时无视界面状态直接清空外部主题与自定义 CSS",
    customizable: false,
    defaultCombo: "Mod+Alt+Shift+0",
  },

  // 编辑与发布
  {
    id: "openPublish",
    category: "edit",
    label: "发布 / 导出工作台",
    customizable: true,
    defaultCombo: "Mod+Shift+C",
  },
  {
    id: "copyMarkdown",
    category: "edit",
    label: "复制选区为 Markdown",
    customizable: true,
    defaultCombo: "Mod+Alt+C",
  },
  {
    id: "slashMenu",
    category: "edit",
    label: "斜杠插入块",
    description: "在富文本空行输入 / 弹出菜单",
    customizable: false,
    defaultCombo: "",
    displayOnly: "/",
  },
  {
    id: "hardBreak",
    category: "edit",
    label: "段内强制换行",
    customizable: false,
    defaultCombo: "Shift+Enter",
  },
  {
    id: "codeSelectAll",
    category: "edit",
    label: "代码块内优先全选",
    customizable: false,
    defaultCombo: "Mod+A",
  },
];

const CUSTOMIZABLE_DEFS = SHORTCUT_DEFS.filter(
  (def): def is ShortcutDef & { id: CustomizableShortcutId } => def.customizable,
);

const DEF_BY_ID = new Map<string, ShortcutDef>(SHORTCUT_DEFS.map((d) => [d.id, d]));

const RESERVED_COMBOS = new Set<string>([
  "Mod+S",
  "Mod+Shift+S",
  "Mod+F",
  "Mod+,",
  "F1",
  "Mod+C",
  "Mod+V",
  "Mod+X",
  "Mod+A",
  "Mod+Z",
  "Mod+Y",
  "Mod+Shift+Z",
  "Mod+Alt+Shift+0",
  "Mod+O",
  "Alt+O",
  "Mod+N",
  "Alt+N",
  "Mod+W",
  "Alt+W",
]);

const MODIFIER_KEYS = new Set(["Control", "Meta", "Alt", "Shift", "OS"]);

const CODE_KEY_MAP: Record<string, string> = {
  Slash: "/",
  Backslash: "\\",
  Comma: ",",
  Period: ".",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  NumpadAdd: "=",
  NumpadSubtract: "-",
  Numpad0: "0",
};

export function normalizeKeyFromEvent(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;

  // 优先用 e.code 兜底 macOS Option 产生的特殊字符（如 Option+O → ø）
  if (e.code) {
    if (/^Key([A-Z])$/.test(e.code)) return e.code.slice(3);
    if (/^Digit([0-9])$/.test(e.code)) return e.code.slice(5);
    if (/^F([1-9]|1[0-2])$/.test(e.code)) return e.code;
    if (e.code in CODE_KEY_MAP) return CODE_KEY_MAP[e.code];
  }

  const key = e.key;
  if (!key) return null;
  if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase();
  if (/^[0-9]$/.test(key)) return key;
  if (/^F([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
  if (key === "+") return "=";
  if (key === "_") return "-";
  if (["/", "\\", ",", ".", ";", "'", "[", "]", "-", "=", "`", "Enter", "Delete"].includes(key)) {
    return key;
  }
  return null;
}

export function eventToShortcutCombo(e: KeyboardEvent): string | null {
  const key = normalizeKeyFromEvent(e);
  if (!key) return null;

  const mod = e.ctrlKey || e.metaKey;
  const isFnKey = /^F([1-9]|1[0-2])$/.test(key);
  if (!mod && !e.altKey && !isFnKey) return null;

  const parts: string[] = [];
  if (mod) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

function formatSingleCombo(combo: string, mac: boolean): string {
  if (!combo) return t("shortcuts.unset");
  const parts = combo.split("+");
  if (mac) {
    return parts
      .map((p) => {
        if (p === "Mod") return "⌘";
        if (p === "Alt") return "⌥";
        if (p === "Shift") return "⇧";
        if (p === "Enter") return "↵";
        if (p === "Delete") return "Del";
        return p;
      })
      .join("");
  }
  return parts
    .map((p) => {
      if (p === "Mod") return "Ctrl";
      if (p === "Delete") return "Del";
      return p;
    })
    .join("+");
}

export function formatShortcutCombo(combo: string, mac = isMac()): string {
  if (!combo) return t("shortcuts.unset");
  return combo
    .split(" / ")
    .map((part) => formatSingleCombo(part.trim(), mac))
    .join(" / ");
}

export function getShortcutDef(id: string): ShortcutDef | undefined {
  return DEF_BY_ID.get(id);
}

const SHORTCUT_LABEL_KEYS: Record<string, MessageKey> = {
  save: "shortcuts.save.label",
  saveAs: "shortcuts.saveAs.label",
  print: "shortcuts.print.label",
  openFolder: "shortcuts.openFolder.label",
  openCloudWorkspace: "shortcuts.openCloudWorkspace.label",
  newTab: "shortcuts.newTab.label",
  closeTab: "shortcuts.closeTab.label",
  treeRename: "shortcuts.treeRename.label",
  treeDelete: "shortcuts.treeDelete.label",
  cmdPalette: "shortcuts.cmdPalette.label",
  findInDoc: "shortcuts.findInDoc.label",
  searchWorkspace: "shortcuts.searchWorkspace.label",
  toggleOutline: "shortcuts.toggleOutline.label",
  openSettings: "shortcuts.openSettings.label",
  openHelp: "shortcuts.openHelp.label",
  toggleSidebar: "shortcuts.toggleSidebar.label",
  toggleSplit: "shortcuts.toggleSplit.label",
  toggleSource: "shortcuts.toggleSource.label",
  toggleImmersive: "shortcuts.toggleImmersive.label",
  toggleFocusMode: "shortcuts.toggleFocusMode.label",
  toggleTypewriterMode: "shortcuts.toggleTypewriterMode.label",
  fontZoom: "shortcuts.fontZoom.label",
  toggleLightDark: "shortcuts.toggleLightDark.label",
  cnTypography: "shortcuts.cnTypography.label",
  cssEmergencyReset: "shortcuts.cssEmergencyReset.label",
  openPublish: "shortcuts.openPublish.label",
  copyMarkdown: "shortcuts.copyMarkdown.label",
  slashMenu: "shortcuts.slashMenu.label",
  hardBreak: "shortcuts.hardBreak.label",
  codeSelectAll: "shortcuts.codeSelectAll.label",
};

const SHORTCUT_DESC_KEYS: Record<string, MessageKey> = {
  save: "shortcuts.save.desc",
  print: "shortcuts.print.desc",
  openCloudWorkspace: "shortcuts.openCloudWorkspace.desc",
  treeRename: "shortcuts.treeRename.desc",
  treeDelete: "shortcuts.treeDelete.desc",
  toggleOutline: "shortcuts.toggleOutline.desc",
  toggleSidebar: "shortcuts.toggleSidebar.desc",
  toggleFocusMode: "shortcuts.toggleFocusMode.desc",
  toggleTypewriterMode: "shortcuts.toggleTypewriterMode.desc",
  fontZoom: "shortcuts.fontZoom.desc",
  cnTypography: "shortcuts.cnTypography.desc",
  cssEmergencyReset: "shortcuts.cssEmergencyReset.desc",
  slashMenu: "shortcuts.slashMenu.desc",
};

export function getShortcutCategoryLabel(id: ShortcutCategory): string {
  return t(`shortcuts.cat.${id}`);
}

export function getShortcutLabel(id: string): string {
  const key = SHORTCUT_LABEL_KEYS[id];
  if (key) return t(key);
  return DEF_BY_ID.get(id)?.label ?? id;
}

export function getShortcutDescription(id: string): string | undefined {
  const key = SHORTCUT_DESC_KEYS[id];
  if (key) return t(key);
  return DEF_BY_ID.get(id)?.description;
}

export function getEffectiveShortcut(
  id: CustomizableShortcutId,
  customMap?: Record<string, string>,
): string {
  if (customMap && Object.prototype.hasOwnProperty.call(customMap, id)) {
    return typeof customMap[id] === "string" ? customMap[id] : "";
  }
  return DEF_BY_ID.get(id)?.defaultCombo ?? "";
}

export function isShortcutCustomized(
  id: CustomizableShortcutId,
  customMap?: Record<string, string>,
): boolean {
  if (!customMap || !Object.prototype.hasOwnProperty.call(customMap, id)) return false;
  return customMap[id] !== (DEF_BY_ID.get(id)?.defaultCombo ?? "");
}

export function formatActionShortcut(
  id: CustomizableShortcutId,
  customMap?: Record<string, string>,
  mac = isMac(),
): string {
  const effective = getEffectiveShortcut(id, customMap);
  return effective ? formatShortcutCombo(effective, mac) : "";
}

export function matchesShortcutEvent(e: KeyboardEvent, combo: string): boolean {
  if (!combo) return false;
  const parts = combo.split("+");
  const needMod = parts.includes("Mod");
  const needAlt = parts.includes("Alt");
  const needShift = parts.includes("Shift");
  const targetKey = parts[parts.length - 1];

  const mod = e.ctrlKey || e.metaKey;
  if (mod !== needMod || e.altKey !== needAlt || e.shiftKey !== needShift) return false;

  const actualKey = normalizeKeyFromEvent(e);
  return actualKey === targetKey;
}

function isComboClaimedByOther(
  combo: string,
  selfId: CustomizableShortcutId,
  customMap?: Record<string, string>,
): boolean {
  if (!combo) return false;
  for (const def of CUSTOMIZABLE_DEFS) {
    if (def.id === selfId) continue;
    if (getEffectiveShortcut(def.id, customMap) === combo) return true;
  }
  return false;
}

export function matchesActionShortcut(
  e: KeyboardEvent,
  id: CustomizableShortcutId,
  customMap?: Record<string, string>,
): boolean {
  const def = DEF_BY_ID.get(id);
  if (!def) return false;
  const customized = Boolean(customMap && Object.prototype.hasOwnProperty.call(customMap, id));
  const effective = getEffectiveShortcut(id, customMap);
  if (effective && matchesShortcutEvent(e, effective)) return true;

  if (
    !customized &&
    def.altDefaultCombo &&
    !isComboClaimedByOther(def.altDefaultCombo, id, customMap) &&
    matchesShortcutEvent(e, def.altDefaultCombo)
  ) {
    return true;
  }
  return false;
}

export function validateRecordedShortcut(
  combo: string,
  actionId: CustomizableShortcutId,
  customMap?: Record<string, string>,
): string | null {
  if (!combo) return null;
  if (RESERVED_COMBOS.has(combo)) {
    return t("shortcuts.errReserved", { combo: formatShortcutCombo(combo) });
  }
  for (const def of CUSTOMIZABLE_DEFS) {
    if (def.id === actionId) continue;
    if (getEffectiveShortcut(def.id, customMap) === combo) {
      return t("shortcuts.errConflict", { label: getShortcutLabel(def.id) });
    }
  }
  return null;
}

export function hasAnyCustomShortcut(customMap?: Record<string, string>): boolean {
  if (!customMap) return false;
  return CUSTOMIZABLE_DEFS.some((def) => isShortcutCustomized(def.id, customMap));
}
