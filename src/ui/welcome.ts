// 内置欢迎工作区与示例文档（从 src/docs/welcome/ 按语言自动加载真实 Markdown/MDX 文件）

import { APP_NAME } from "../appInfo";
import { getResolvedLocale, type ResolvedLocale } from "../i18n";
import { CHANGELOG_FILENAME_EN, CHANGELOG_FILENAME_ZH, getChangelogMarkdown } from "./changelog";
import { PROJECT_REPO_URL } from "./projectShare";

export const WELCOME_WORKSPACE_ID = "browser-welcome";
export const WELCOME_WORKSPACE_NAME = "欢迎使用";
export const WELCOME_WORKSPACE_ROOT = "/欢迎使用";
export const WELCOME_MD_TITLE = "欢迎体验.md";
export const WELCOME_MDX_TITLE = "MDX 示例.mdx";

export const WELCOME_WORKSPACE_NAME_EN = "Welcome";
export const WELCOME_MD_TITLE_EN = "Welcome.md";
export const WELCOME_MDX_TITLE_EN = "MDX Showcase.mdx";

export interface BuiltinWelcomeDoc {
  relPath: string;
  content: string;
}

const rawZhDocModules = import.meta.glob<string>("../docs/welcome/*.{md,mdx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const rawEnDocModules = import.meta.glob<string>("../docs/welcome/en-US/*.{md,mdx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

function renderWelcomeTemplate(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replaceAll("{{APP_NAME}}", APP_NAME)
    .replaceAll("{{PROJECT_REPO_URL}}", PROJECT_REPO_URL);
}

function buildDocs(
  modules: Record<string, string>,
  prefix: string,
  sortLocale: string,
  extraDocs: ReadonlyArray<BuiltinWelcomeDoc> = [],
): ReadonlyArray<BuiltinWelcomeDoc> {
  return [
    ...Object.entries(modules).map(([modulePath, raw]) => ({
      relPath: modulePath.startsWith(prefix) ? modulePath.slice(prefix.length) : modulePath,
      content: renderWelcomeTemplate(raw),
    })),
    ...extraDocs,
  ].sort((a, b) => a.relPath.localeCompare(b.relPath, sortLocale, { numeric: true }));
}

export const BUILTIN_WELCOME_DOCS: ReadonlyArray<BuiltinWelcomeDoc> = buildDocs(
  rawZhDocModules,
  "../docs/welcome/",
  "zh-CN",
  [{ relPath: CHANGELOG_FILENAME_ZH, content: getChangelogMarkdown() }],
);

export const BUILTIN_WELCOME_DOCS_EN: ReadonlyArray<BuiltinWelcomeDoc> = buildDocs(
  rawEnDocModules,
  "../docs/welcome/en-US/",
  "en-US",
  [{ relPath: CHANGELOG_FILENAME_EN, content: getChangelogMarkdown() }],
);

function findDoc(docs: ReadonlyArray<BuiltinWelcomeDoc>, relPath: string): string {
  return docs.find((doc) => doc.relPath === relPath)?.content ?? "";
}

export const WELCOME_MD = findDoc(BUILTIN_WELCOME_DOCS, WELCOME_MD_TITLE);
export const WELCOME_MDX = findDoc(BUILTIN_WELCOME_DOCS, WELCOME_MDX_TITLE);
export const WELCOME_MD_EN = findDoc(BUILTIN_WELCOME_DOCS_EN, WELCOME_MD_TITLE_EN);
export const WELCOME_MDX_EN = findDoc(BUILTIN_WELCOME_DOCS_EN, WELCOME_MDX_TITLE_EN);

export function getWelcomeWorkspaceName(locale: ResolvedLocale = getResolvedLocale()): string {
  return locale === "en-US" ? WELCOME_WORKSPACE_NAME_EN : WELCOME_WORKSPACE_NAME;
}

export function getWelcomeDocs(
  locale: ResolvedLocale = getResolvedLocale(),
): ReadonlyArray<BuiltinWelcomeDoc> {
  return locale === "en-US" && BUILTIN_WELCOME_DOCS_EN.length
    ? BUILTIN_WELCOME_DOCS_EN
    : BUILTIN_WELCOME_DOCS;
}

export function getWelcomePrimaryTitle(locale: ResolvedLocale = getResolvedLocale()): string {
  return locale === "en-US" ? WELCOME_MD_TITLE_EN : WELCOME_MD_TITLE;
}

export function getWelcomeMdxTitle(locale: ResolvedLocale = getResolvedLocale()): string {
  return locale === "en-US" ? WELCOME_MDX_TITLE_EN : WELCOME_MDX_TITLE;
}

export function getWelcomeMdDoc(locale: ResolvedLocale = getResolvedLocale()): {
  title: string;
  content: string;
} {
  if (locale === "en-US" && WELCOME_MD_EN) {
    return { title: WELCOME_MD_TITLE_EN, content: WELCOME_MD_EN };
  }
  return { title: WELCOME_MD_TITLE, content: WELCOME_MD };
}

export function getWelcomeMdxDoc(locale: ResolvedLocale = getResolvedLocale()): {
  title: string;
  content: string;
} {
  if (locale === "en-US" && WELCOME_MDX_EN) {
    return { title: WELCOME_MDX_TITLE_EN, content: WELCOME_MDX_EN };
  }
  return { title: WELCOME_MDX_TITLE, content: WELCOME_MDX };
}
