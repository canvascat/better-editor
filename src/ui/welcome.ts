// 内置欢迎工作区与示例文档（从 src/docs/welcome/ 的真实 Markdown/MDX 文件自动加载）

import { APP_NAME } from "../appInfo";
import { PROJECT_REPO_URL } from "./projectShare";

export const WELCOME_WORKSPACE_ID = "browser-welcome";
export const WELCOME_WORKSPACE_NAME = "欢迎使用";
export const WELCOME_WORKSPACE_ROOT = "/欢迎使用";
export const WELCOME_MD_TITLE = "欢迎体验.md";
export const WELCOME_MDX_TITLE = "MDX 示例.mdx";

export interface BuiltinWelcomeDoc {
  relPath: string;
  content: string;
}

const rawDocModules = import.meta.glob<string>("../docs/welcome/**/*.{md,mdx}", {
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

const WELCOME_PREFIX = "../docs/welcome/";

export const BUILTIN_WELCOME_DOCS: ReadonlyArray<BuiltinWelcomeDoc> = Object.entries(rawDocModules)
  .map(([modulePath, raw]) => ({
    relPath: modulePath.startsWith(WELCOME_PREFIX)
      ? modulePath.slice(WELCOME_PREFIX.length)
      : modulePath,
    content: renderWelcomeTemplate(raw),
  }))
  .sort((a, b) => a.relPath.localeCompare(b.relPath, "zh-CN", { numeric: true }));

function findBuiltinDoc(relPath: string): string {
  return BUILTIN_WELCOME_DOCS.find((doc) => doc.relPath === relPath)?.content ?? "";
}

export const WELCOME_MD = findBuiltinDoc(WELCOME_MD_TITLE);
export const WELCOME_MDX = findBuiltinDoc(WELCOME_MDX_TITLE);
