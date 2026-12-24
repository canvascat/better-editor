// 统一管理受支持的文档扩展名，收口文件树、云端工作区、拖放、会话恢复与链接解析

export const DOC_EXTS = ["md", "mdx", "markdown", "mdown", "txt"] as const;

export const DOC_EXT_RE = /\.(?:md|mdx|markdown|mdown|txt)$/i;

export const DOC_LINK_EXT_RE = /\.(?:md|mdx|markdown|mdown|txt)(?:[?#].*)?$/i;

export const MDX_EXT_RE = /\.mdx(?:[?#].*)?$/i;

export function isDocumentPath(nameOrPath: string): boolean {
  const clean = nameOrPath.split(/[?#]/, 1)[0];
  return DOC_EXT_RE.test(clean);
}

export function isMdxPath(nameOrPath: string | null | undefined): boolean {
  if (!nameOrPath) return false;
  return MDX_EXT_RE.test(nameOrPath);
}

export function stripDocumentExt(name: string): string {
  return name.replace(DOC_EXT_RE, "");
}
