import { useSyncExternalStore } from "react";
import { zhCN } from "./locales/zh-CN";
import type { LocalePreference, MessageKey, MessageParams, ResolvedLocale } from "./types";

export type {
  LocaleMessages,
  LocalePreference,
  MessageKey,
  MessageParams,
  ResolvedLocale,
} from "./types";

interface I18nSnapshot {
  preference: LocalePreference;
  resolved: ResolvedLocale;
  version: number;
}

type Bundle = Record<MessageKey, string>;

const bundles: Partial<Record<ResolvedLocale, Bundle>> = {
  "zh-CN": zhCN,
};

const loadingPromises: Partial<Record<ResolvedLocale, Promise<void>>> = {};

let preference: LocalePreference = "zh-CN";
let resolved: ResolvedLocale = "zh-CN";
let snapshot: I18nSnapshot = { preference, resolved, version: 0 };
let applySeq = 0;

const storeListeners = new Set<() => void>();
const localeListeners = new Set<(locale: ResolvedLocale) => void>();

function emitSnapshot(): void {
  snapshot = { preference, resolved, version: snapshot.version + 1 };
  for (const listener of storeListeners) listener();
}

function syncHtmlLang(locale: ResolvedLocale): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = locale;
  }
}

export function normalizeLocalePreference(raw: unknown): LocalePreference {
  if (raw === "auto" || raw === "zh-CN" || raw === "en-US") return raw;
  return "zh-CN";
}

export function resolveLocale(pref: LocalePreference, navLang?: string): ResolvedLocale {
  if (pref === "zh-CN" || pref === "en-US") return pref;
  const candidate = navLang ?? (typeof navigator !== "undefined" ? navigator.language || "" : "");
  return /^en(?:[-_]|$)/i.test(candidate.trim()) ? "en-US" : "zh-CN";
}

export async function loadLocaleBundle(locale: ResolvedLocale): Promise<void> {
  if (bundles[locale]) return;
  if (!loadingPromises[locale]) {
    loadingPromises[locale] = (async () => {
      if (locale === "en-US") {
        const mod = await import("./locales/en-US");
        bundles["en-US"] = mod.enUS;
      }
    })().finally(() => {
      delete loadingPromises[locale];
    });
  }
  await loadingPromises[locale];
}

function commitLocale(nextPref: LocalePreference, nextResolved: ResolvedLocale): ResolvedLocale {
  const prefChanged = preference !== nextPref;
  const resolvedChanged = resolved !== nextResolved;
  preference = nextPref;
  resolved = nextResolved;
  syncHtmlLang(nextResolved);
  if (prefChanged || resolvedChanged) {
    emitSnapshot();
  }
  if (resolvedChanged) {
    for (const listener of localeListeners) listener(nextResolved);
  }
  return nextResolved;
}

export function setLocale(pref: LocalePreference): Promise<ResolvedLocale> {
  const nextPref = normalizeLocalePreference(pref);
  const nextResolved = resolveLocale(nextPref);
  const seq = ++applySeq;

  if (bundles[nextResolved]) {
    return Promise.resolve(commitLocale(nextPref, nextResolved));
  }

  return loadLocaleBundle(nextResolved).then(() => {
    if (seq !== applySeq) return resolved;
    return commitLocale(nextPref, nextResolved);
  });
}

function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  );
}

export function t(key: MessageKey, params?: MessageParams): string {
  const table = bundles[resolved] ?? zhCN;
  const template = table[key] ?? zhCN[key] ?? key;
  return formatMessage(template, params);
}

export function getLocalePreference(): LocalePreference {
  return preference;
}

export function getResolvedLocale(): ResolvedLocale {
  return resolved;
}

export function onLocaleChange(listener: (locale: ResolvedLocale) => void): () => void {
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
  };
}

function subscribeSnapshot(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => {
    storeListeners.delete(listener);
  };
}

function getSnapshot(): I18nSnapshot {
  return snapshot;
}

export function useI18n() {
  const snap = useSyncExternalStore(subscribeSnapshot, getSnapshot, getSnapshot);
  return {
    t,
    locale: snap.resolved,
    preference: snap.preference,
  };
}

export function resetI18nForTests(): void {
  applySeq += 1;
  preference = "zh-CN";
  resolved = "zh-CN";
  syncHtmlLang("zh-CN");
  emitSnapshot();
}
