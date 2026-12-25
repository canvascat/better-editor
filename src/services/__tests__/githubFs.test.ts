import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  _resetGitHubFsForTests,
  connectGitHubWorkspace,
  githubWorkspaceProvider,
  parseGitHubRepoInput,
} from "../githubFs";
import { _resetMemoryStorageForTests } from "../pwaStorage";
import { _activateWorkspaceHandleForTests, _resetWebFsForTests } from "../webFs";
import {
  _resetWorkspaceManagerForTests,
  connectGitHubWorkspace as managerConnectGitHub,
  getActiveWorkspace,
  isWorkspaceReadOnly,
  listRecentWorkspaces,
  openRecentWorkspace,
  removeRecentWorkspace,
} from "../workspaceManager";

function jsonResp(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function reqUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.toString() : input.url;
}

function toB64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

beforeEach(() => {
  _resetMemoryStorageForTests();
  _resetWebFsForTests();
  _resetGitHubFsForTests();
  _resetWorkspaceManagerForTests();
  vi.restoreAllMocks();
});

afterEach(() => {
  _resetGitHubFsForTests();
  _resetWebFsForTests();
  _resetWorkspaceManagerForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GitHub 云端工作区提供者", () => {
  it("parseGitHubRepoInput 支持 owner/repo、URL、/tree/branch/subpath 并拦截非法输入", () => {
    expect(parseGitHubRepoInput("alice/notes")).toEqual({
      owner: "alice",
      repo: "notes",
      branch: undefined,
      subpath: undefined,
    });
    expect(parseGitHubRepoInput("https://github.com/alice/notes.git")).toEqual({
      owner: "alice",
      repo: "notes",
      branch: undefined,
      subpath: undefined,
    });
    expect(parseGitHubRepoInput("https://github.com/alice/notes/tree/dev/docs/2026")).toEqual({
      owner: "alice",
      repo: "notes",
      branch: "dev",
      subpath: "docs/2026",
    });

    expect(() => parseGitHubRepoInput("")).toThrow();
    expect(() => parseGitHubRepoInput("just-one-part")).toThrow();
    expect(() => parseGitHubRepoInput("https://example.com/alice/notes")).toThrow();
    expect(() => parseGitHubRepoInput("alice/notes/../../secret")).toThrow();
  });

  it("公开库免 Token 自动进入只读模式，401/404 报错不泄露 Token", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = reqUrl(input);
      if (url.endsWith("/repos/alice/public-notes")) {
        return jsonResp({ default_branch: "main", permissions: { push: false } });
      }
      if (url.includes("/git/trees/main")) {
        return jsonResp({
          sha: "tree-1",
          tree: [{ path: "hello.md", type: "blob", sha: "blob-hello", size: 12 }],
        });
      }
      return jsonResp({ message: "Not Found" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await connectGitHubWorkspace({
      owner: "alice",
      repo: "public-notes",
      branch: "",
      subpath: "",
      token: "",
      readOnly: false,
    });
    expect(meta.kind).toBe("github");
    expect(meta.name).toBe("alice/public-notes");
    expect(meta.readOnly).toBe(true);
    expect(meta.subtitle).toBe("alice/public-notes · main");

    await expect(
      githubWorkspaceProvider.writeTextFile(`${meta.rootPath}/hello.md`, "改动"),
    ).rejects.toThrow("只读模式");

    // 401 报错不泄露 Token
    const secretToken = "ghp_super_secret_token_value";
    fetchMock.mockResolvedValueOnce(jsonResp({ message: "Bad credentials" }, 401));
    try {
      await connectGitHubWorkspace({
        owner: "alice",
        repo: "private-notes",
        branch: "main",
        subpath: "",
        token: secretToken,
        readOnly: false,
      });
      expect.unreachable("should throw");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).toContain("Token 无效");
      expect(msg).not.toContain(secretToken);
    }

    // 404 报错
    fetchMock.mockResolvedValueOnce(jsonResp({ message: "Not Found" }, 404));
    await expect(
      connectGitHubWorkspace({
        owner: "alice",
        repo: "missing-repo",
        branch: "main",
        subpath: "",
        token: "",
        readOnly: true,
      }),
    ).rejects.toThrow("未找到");
  });

  it("支持列目录、读写、409 冲突检测、新建目录(.gitkeep)、原子重命名与图片读写", async () => {
    const commitRequests: Array<{ url: string; method: string; body?: unknown }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = reqUrl(input);
      const method = (init?.method || "GET").toUpperCase();
      if (init?.body && typeof init.body === "string") {
        commitRequests.push({ url, method, body: JSON.parse(init.body) });
      }

      if (url.endsWith("/repos/alice/vault") && method === "GET") {
        return jsonResp({ default_branch: "main", permissions: { push: true } });
      }
      if (url.includes("/git/trees/main?recursive=1")) {
        return jsonResp({
          sha: "tree-root",
          tree: [
            { path: "journal", type: "tree", sha: "dir-j" },
            { path: "journal/day1.md", type: "blob", sha: "sha-day1", size: 20 },
            { path: "note.md", type: "blob", sha: "sha-note", size: 10 },
            { path: "node_modules/ignored.md", type: "blob", sha: "sha-ign", size: 5 },
          ],
        });
      }
      if (url.includes("/contents/note.md") && method === "GET") {
        return jsonResp({
          type: "file",
          name: "note.md",
          sha: "sha-note",
          encoding: "base64",
          content: toB64("你好 GitHub"),
        });
      }
      if (url.includes("/contents/note.md") && method === "PUT") {
        const rawBody = typeof init?.body === "string" ? init.body : "{}";
        const body = JSON.parse(rawBody) as { sha?: string };
        if (body.sha === "stale-sha") {
          return jsonResp({ message: "Conflict" }, 409);
        }
        return jsonResp({
          content: { sha: "sha-note-2" },
          commit: { sha: "commit-2" },
        });
      }
      if (url.includes("/contents/drafts/.gitkeep") && method === "PUT") {
        return jsonResp({
          content: { sha: "sha-keep" },
          commit: { sha: "commit-dir" },
        });
      }
      if (url.includes("/commits/main") && method === "GET") {
        return jsonResp({ sha: "head-1", commit: { tree: { sha: "tree-head-1" } } });
      }
      if (url.endsWith("/git/trees") && method === "POST") {
        return jsonResp({ sha: "tree-new" });
      }
      if (url.endsWith("/git/commits") && method === "POST") {
        return jsonResp({ sha: "commit-rename" });
      }
      if (url.includes("/git/refs/heads/main") && method === "PATCH") {
        return jsonResp({ ref: "refs/heads/main" });
      }
      if (url.includes("/note.assets/") && method === "PUT") {
        return jsonResp({ content: { sha: "sha-img" }, commit: { sha: "commit-img" } });
      }
      if (url.includes("/contents/note.assets/pic.png") && method === "GET") {
        return jsonResp({
          type: "file",
          name: "pic.png",
          sha: "sha-img",
          encoding: "base64",
          content: btoa("PNGDATA"),
        });
      }
      if (url.includes("/contents/renamed.md") && method === "DELETE") {
        return jsonResp({ commit: { sha: "commit-del" } });
      }
      return jsonResp({ message: `Unhandled ${method} ${url}` }, 500);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:mock-gh-img"),
        revokeObjectURL: vi.fn(),
      }),
    );

    const meta = await connectGitHubWorkspace({
      owner: "alice",
      repo: "vault",
      branch: "",
      subpath: "",
      token: "ghp_valid",
      readOnly: false,
    });
    expect(meta.readOnly).toBe(false);

    const listing = await githubWorkspaceProvider.listDir(meta.rootPath);
    expect(listing.dirs.map((d) => d.name)).toEqual(["journal"]);
    expect(listing.files.map((f) => f.name)).toEqual(["note.md"]);

    const doc = await githubWorkspaceProvider.readTextFile(`${meta.rootPath}/note.md`);
    expect(doc.content).toBe("你好 GitHub");
    expect(doc.fingerprint).toBe("sha-note");

    // 409 冲突映射
    await expect(
      githubWorkspaceProvider.writeTextFile(`${meta.rootPath}/note.md`, "覆盖", "LF", {
        expectedFingerprint: "stale-sha",
      }),
    ).rejects.toThrow("[CONFLICT]");

    // 正常写入
    const saved = await githubWorkspaceProvider.writeTextFile(
      `${meta.rootPath}/note.md`,
      "新正文",
      "LF",
      { expectedFingerprint: "sha-note", saveMode: "manual" },
    );
    expect(saved.fingerprint).toBe("sha-note-2");
    expect(saved.snapshotStatus).toBe("saved");

    // 新建目录（.gitkeep）
    const createdDir = await githubWorkspaceProvider.createDir(meta.rootPath, "drafts");
    expect(createdDir).toBe(`${meta.rootPath}/drafts`);

    // 原子重命名（Git Data API 单次 commit）
    const renamed = await githubWorkspaceProvider.renameItem(
      `${meta.rootPath}/note.md`,
      "renamed.md",
    );
    expect(renamed).toBe(`${meta.rootPath}/renamed.md`);
    expect(commitRequests.some((r) => r.url.endsWith("/git/trees") && r.method === "POST")).toBe(
      true,
    );
    expect(commitRequests.some((r) => r.url.endsWith("/git/commits") && r.method === "POST")).toBe(
      true,
    );

    // 删除文件
    await githubWorkspaceProvider.deleteItem(renamed);
    const afterDel = await githubWorkspaceProvider.listDir(meta.rootPath);
    expect(afterDel.files).toEqual([]);

    // 图片上传与私有库 blob 读取
    const rel = await githubWorkspaceProvider.saveAsset(
      `${meta.rootPath}/journal/day1.md`,
      "pic.png",
      new Uint8Array([137, 80, 78, 71]),
      { assetDirMode: "shared", assetDirName: "note.assets" },
    );
    expect(rel.startsWith("note.assets/")).toBe(true);

    const blobUrl = await githubWorkspaceProvider.getImageBlobUrl(
      `${meta.rootPath}/note.assets/pic.png`,
    );
    expect(blobUrl).toBe("blob:mock-gh-img");
  });

  it("workspaceManager 汇总本地与云端历史记录并支持跨提供者切换与移除", async () => {
    const mockLocal = {
      kind: "directory" as const,
      name: "LocalNotes",
      isSameEntry: async () => false,
      entries: () => ({
        async next() {
          return { done: true, value: undefined };
        },
      }),
      queryPermission: async () => "granted" as PermissionState,
      requestPermission: async () => "granted" as PermissionState,
    };
    const localWs = await _activateWorkspaceHandleForTests(
      mockLocal as unknown as FileSystemDirectoryHandle,
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = reqUrl(input);
        if (url.endsWith("/repos/bob/cloud-notes")) {
          return jsonResp({ default_branch: "main", permissions: { push: false } });
        }
        return jsonResp({ sha: "t1", tree: [] });
      }),
    );

    await new Promise((r) => setTimeout(r, 10));
    const ghMeta = await managerConnectGitHub({
      owner: "bob",
      repo: "cloud-notes",
      branch: "main",
      subpath: "",
      token: "",
      readOnly: true,
    });

    expect(getActiveWorkspace()?.kind).toBe("github");
    expect(isWorkspaceReadOnly()).toBe(true);

    const origShowDirectoryPicker = (window as { showDirectoryPicker?: unknown })
      .showDirectoryPicker;
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    try {
      // 不支持本地文件接口时仅返回云端历史记录，且不删除原本地记录
      const cloudOnly = await listRecentWorkspaces();
      expect(cloudOnly.map((r) => r.kind)).toEqual(["github"]);
      expect(cloudOnly[0].readOnly).toBe(true);

      Object.defineProperty(window, "showDirectoryPicker", {
        value: vi.fn(),
        configurable: true,
        writable: true,
      });

      const recent = await listRecentWorkspaces();
      expect(recent.map((r) => r.kind)).toEqual(["github", "local"]);
      expect(recent[0].readOnly).toBe(true);

      // 切回本地工作区
      const switchedBack = await openRecentWorkspace(localWs.id);
      expect(switchedBack).toBe("/LocalNotes");
      expect(getActiveWorkspace()?.kind).toBe("local");
      expect(isWorkspaceReadOnly()).toBe(false);
    } finally {
      if (origShowDirectoryPicker === undefined) {
        delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
      } else {
        Object.defineProperty(window, "showDirectoryPicker", {
          value: origShowDirectoryPicker,
          configurable: true,
          writable: true,
        });
      }
    }

    // 移除云端历史记录
    await removeRecentWorkspace(ghMeta.id);
    expect((await listRecentWorkspaces()).some((r) => r.id === ghMeta.id)).toBe(false);
  });
});
