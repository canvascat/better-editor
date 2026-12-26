// GitHub 仓库图床提供者（基于 Contents REST API，纯 fetch 零依赖）

import type {
  GitHubImageHostConfig,
  ImageHostTestResult,
  ImageUploadInput,
  ImageUploadResult,
} from "./types";
import {
  buildObjectKey,
  bytesToBase64,
  encodePathSegments,
  normalizePrefix,
  TEST_PNG_BYTES,
  validatePublicImageUrl,
} from "./utils";

const DEFAULT_API_BASE = "https://api.github.com";
const NAME_RE = /^[A-Za-z0-9._-]+$/;

export function parseGitHubRepo(raw: string): { owner: string; repo: string } {
  let cleaned = raw.trim().replace(/^git\+/i, "");
  if (!cleaned) {
    throw new Error("请填写 GitHub 仓库（格式：owner/repo）");
  }
  if (/^https?:\/\//i.test(cleaned)) {
    let url: URL;
    try {
      url = new URL(cleaned);
    } catch {
      throw new Error("GitHub 仓库地址格式无效");
    }
    const parts = url.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (parts.length < 2) {
      throw new Error("GitHub 仓库地址应包含 owner/repo");
    }
    cleaned = `${parts[0]}/${parts[1]}`;
  }
  cleaned = cleaned.replace(/\.git$/i, "").replace(/^\/+|\/+$/g, "");
  const parts = cleaned.split("/");
  if (parts.length !== 2 || !NAME_RE.test(parts[0]) || !NAME_RE.test(parts[1])) {
    throw new Error("GitHub 仓库格式不正确，请填写 owner/repo");
  }
  return { owner: parts[0], repo: parts[1] };
}

export function buildGitHubPublicUrl(
  cfg: GitHubImageHostConfig,
  owner: string,
  repo: string,
  branch: string,
  objectKey: string,
): string {
  const encodedPath = encodePathSegments(objectKey);
  const template = cfg.customUrlTemplate.trim();
  if (template) {
    if (/\{(?:owner|repo|branch|path)\}/.test(template)) {
      return validatePublicImageUrl(
        template
          .replaceAll("{owner}", encodeURIComponent(owner))
          .replaceAll("{repo}", encodeURIComponent(repo))
          .replaceAll("{branch}", encodeURIComponent(branch))
          .replaceAll("{path}", encodedPath),
      );
    }
    return validatePublicImageUrl(`${template.replace(/\/+$/, "")}/${encodedPath}`);
  }
  return validatePublicImageUrl(
    `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}`,
  );
}

function classifyGitHubError(status: number, detail?: string): Error {
  const suffix = detail ? `：${detail}` : "";
  if (status === 401) return new Error("GitHub Token 无效或已过期，请检查授权信息");
  if (status === 403)
    return new Error(`GitHub 拒绝写入（403），请确认 Token 拥有仓库写权限${suffix}`);
  if (status === 404) return new Error("未找到对应 GitHub 仓库或分支，请检查仓库名、分支与权限");
  if (status === 422) return new Error(`GitHub 参数校验失败（422）${suffix}`);
  return new Error(`GitHub 上传失败（HTTP ${status}）${suffix}`);
}

async function readErrorMessage(resp: Response): Promise<string> {
  try {
    const json = (await resp.json()) as { message?: string };
    return typeof json?.message === "string" ? json.message : "";
  } catch {
    return "";
  }
}

export async function uploadToGitHub(
  cfg: GitHubImageHostConfig,
  input: ImageUploadInput,
  opts: { fixedObjectKey?: string; allowOverwrite?: boolean } = {},
): Promise<ImageUploadResult> {
  const { owner, repo } = parseGitHubRepo(cfg.repo);
  const token = cfg.token.trim();
  if (!token) {
    throw new Error("请先填写 GitHub Personal Access Token");
  }
  const branch = cfg.branch.trim() || "main";
  const apiBase = (cfg.apiBase?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
  const objectKey = opts.fixedObjectKey
    ? opts.fixedObjectKey
    : await buildObjectKey(cfg.pathPrefix, input.fileName, input.mime, input.bytes);
  const encodedPath = encodePathSegments(objectKey);
  const endpoint = `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  let existingSha: string | undefined;
  if (opts.allowOverwrite) {
    let getResp: Response;
    try {
      getResp = await fetch(`${endpoint}?ref=${encodeURIComponent(branch)}`, {
        method: "GET",
        headers,
      });
    } catch {
      throw new Error("网络异常，无法连接 GitHub API，请检查网络或代理设置");
    }
    if (getResp.status === 200) {
      const meta = (await getResp.json().catch(() => null)) as { sha?: string } | null;
      if (typeof meta?.sha === "string") existingSha = meta.sha;
    } else if (getResp.status !== 404) {
      throw classifyGitHubError(getResp.status, await readErrorMessage(getResp));
    }
  }

  let putResp: Response;
  try {
    putResp = await fetch(endpoint, {
      method: "PUT",
      headers: {
        ...headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: `chore(image): upload ${objectKey}`,
        content: bytesToBase64(input.bytes),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });
  } catch {
    throw new Error("网络异常，无法上传图片到 GitHub，请检查网络或代理设置");
  }

  if (!putResp.ok) {
    throw classifyGitHubError(putResp.status, await readErrorMessage(putResp));
  }

  const url = buildGitHubPublicUrl(cfg, owner, repo, branch, objectKey);
  return { url, objectKey };
}

export async function testGitHubImageHost(
  cfg: GitHubImageHostConfig,
): Promise<ImageHostTestResult> {
  try {
    const cleanPrefix = normalizePrefix(cfg.pathPrefix);
    const fixedObjectKey = [cleanPrefix, ".better-editor-test.png"].filter(Boolean).join("/");
    const res = await uploadToGitHub(
      cfg,
      { fileName: ".better-editor-test.png", bytes: TEST_PNG_BYTES, mime: "image/png" },
      { fixedObjectKey, allowOverwrite: true },
    );
    return {
      ok: true,
      url: res.url,
      message: "连接成功，已验证 GitHub 仓库图片写入权限",
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
