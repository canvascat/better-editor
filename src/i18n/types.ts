export type LocalePreference = "auto" | "zh-CN" | "en-US";
export type ResolvedLocale = "zh-CN" | "en-US";
export type LocaleMessages = typeof import("./locales/zh-CN").zhCN;
export type MessageKey = keyof LocaleMessages;
export type MessageParams = Record<string, string | number>;
