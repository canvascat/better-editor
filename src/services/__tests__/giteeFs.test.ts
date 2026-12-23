import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  _resetGiteeFsForTests,
  connectGiteeWorkspace,
  giteeWorkspaceProvider,
  parseGiteeRepoInput,
} from "../giteeFs";
import { _resetMemoryStorageForTests } from "../pwaStorage";
import {
  _resetWorkspaceManagerForTests,
  connectGiteeWorkspace as managerConnectGitee,
  getActiveWorkspace,
  isWorkspaceReadOnly,
  listRecentWorkspaces,
  removeRecentWorkspace,
} from "../workspaceManager";

function reqUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.toString() : input.url;
}

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function toB64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

beforeEach(() => {
  _resetMemoryStorageForTests();
  _resetGiteeFsForTests();
  _resetWorkspaceManagerForTests();
  vi.restoreAllMocks();
});

afterEach(() => {
  _resetGiteeFsForTests();
  _resetWorkspaceManagerForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Gitee 云端工作区提供者", () => {
  it("parseGiteeRepoInput 支持 owner/repo、URL、/tree/branch/subpath 并拦截非法输入", () => {
    expect(parseGiteeRepoInput("alice/notes")).toEqual({
      owner: "alice",
      repo: "notes",
      branch: undefined,
      subpath: undefined,
    });
    expect(parseGiteeRepoInput("https://gitee.com/alice/notes.git")).toEqual({
      owner: "alice",
      repo: "notes",
      branch: undefined,
      subpath: undefined,
    });
    expect(parseGiteeRepoInput("https://gitee.com/alice/notes/tree/master/docs/2026")).toEqual({
      owner: "alice",
      repo: "notes",
      branch: "master",
      subpath: "docs/2026",
    });

    expect(() => parseGiteeRepoInput("")).toThrow();
    expect(() => parseGiteeRepoInput("https://github.com/alice/notes")).toThrow();
    expect(() => parseGiteeRepoInput("alice/notes/../secret")).toThrow();
  });

  it("公开库免令牌自动只读，401 报错不泄露令牌", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = reqUrl(input);
      if (url.endsWith("/repos/alice/public-notes")) {
        return jsonResp({ default_branch: "master", permission: { push: false } });
      }
      if (url.includes("/git/trees/master")) {
        return jsonResp({
          sha: "t1",
          tree: [{ path: "hello.md", type: "blob", sha: "b1", size: 10 }],
        });
      }
      return jsonResp({ message: "Not Found" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const meta = await connectGiteeWorkspace({
      owner: "alice",
      repo: "public-notes",
      branch: "",
      subpath: "",
      token: "",
      readOnly: false,
    });
    expect(meta.kind).toBe("gitee");
    expect(meta.name).toBe("alice/public-notes");
    expect(meta.readOnly).toBe(true);
    expect(meta.subtitle).toBe("alice/public-notes · master");

    await expect(
      giteeWorkspaceProvider.writeTextFile(`${meta.rootPath}/hello.md`, "修改"),
    ).rejects.toThrow("只读模式");

    const secret = "gitee_super_secret_token";
    fetchMock.mockResolvedValueOnce(jsonResp({ message: "401 Unauthorized" }, 401));
    try {
      await connectGiteeWorkspace({
        owner: "alice",
        repo: "private-notes",
        branch: "master",
        subpath: "",
        token: secret,
        readOnly: false,
      });
      expect.unreachable("should throw");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).toContain("令牌无效");
      expect(msg).not.toContain(secret);
    }
  });

  it("支持列目录、POST 新建、PUT 更新、409 冲突、POST+DELETE 重命名、删除与图片读写", async () => {
    const calls: Array<{ method: string; url: string; auth: string | null }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = reqUrl(input);
      const method = (init?.method || "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({ method, url, auth: headers.get("Authorization") });

      if (url.endsWith("/repos/alice/vault") && method === "GET") {
        return jsonResp({ default_branch: "master", permission: { push: true } });
      }
      if (url.includes("/git/trees/master?recursive=1")) {
        return jsonResp({
          sha: "tree-1",
          tree: [
            { path: "note.md", type: "blob", sha: "sha-note", size: 12 },
            { path: "folder", type: "tree", sha: "sha-dir" },
            { path: "folder/sub.md", type: "blob", sha: "sha-sub", size: 8 },
          ],
        });
      }
      if (url.includes("/contents/note.md") && method === "GET") {
        return jsonResp({
          type: "file",
          name: "note.md",
          sha: "sha-note",
          encoding: "base64",
          content: toB64("你好 Gitee"),
        });
      }
      if (url.includes("/contents/new.md") && method === "POST") {
        return jsonResp({ content: { sha: "sha-new" }, commit: { sha: "c-new" } });
      }
      if (url.includes("/contents/note.md") && method === "PUT") {
        const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as {
          sha?: string;
        };
        if (body.sha === "stale") return jsonResp({ message: "conflict" }, 409);
        return jsonResp({ content: { sha: "sha-note-2" }, commit: { sha: "c-upd" } });
      }
      if (url.includes("/contents/renamed.md") && method === "POST") {
        return jsonResp({ content: { sha: "sha-ren" }, commit: { sha: "c-ren" } });
      }
      if (url.includes("/contents/note.md") && method === "DELETE") {
        return jsonResp({ commit: { sha: "c-del-old" } });
      }
      if (url.includes("/contents/renamed.md") && method === "DELETE") {
        return jsonResp({ commit: { sha: "c-del" } });
      }
      if (url.includes("/contents/drafts/.gitkeep") && method === "POST") {
        return jsonResp({ content: { sha: "sha-keep" }, commit: { sha: "c-dir" } });
      }
      if (url.includes("/note.assets/") && method === "POST") {
        return jsonResp({ content: { sha: "sha-img" }, commit: { sha: "c-img" } });
      }
      if (url.includes("/contents/note.assets/pic.png") && method === "GET") {
        return jsonResp({
          type: "file",
          name: "pic.png",
          sha: "sha-img",
          encoding: "base64",
          content: btoa("PNG"),
        });
      }
      return jsonResp({ message: `Unhandled ${method} ${url}` }, 500);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:mock-gitee-img"),
        revokeObjectURL: vi.fn(),
      }),
    );

    const meta = await managerConnectGitee({
      owner: "alice",
      repo: "vault",
      branch: "",
      subpath: "",
      token: "gitee_tok",
      readOnly: false,
    });
    expect(getActiveWorkspace()?.kind).toBe("gitee");
    expect(isWorkspaceReadOnly()).toBe(false);

    // 确认令牌只走请求头而不出现在 URL query
    expect(calls.every((c) => !c.url.includes("gitee_tok"))).toBe(true);
    expect(calls.every((c) => c.auth === "Bearer gitee_tok")).toBe(true);

    const list = await giteeWorkspaceProvider.listDir(meta.rootPath);
    expect(list.dirs.map((d) => d.name)).toEqual(["folder"]);
    expect(list.files.map((f) => f.name)).toEqual(["note.md"]);

    const doc = await giteeWorkspaceProvider.readTextFile(`${meta.rootPath}/note.md`);
    expect(doc.content).toBe("你好 Gitee");

    // POST 新建文件
    const created = await giteeWorkspaceProvider.createFile(meta.rootPath, "new.md");
    expect(created).toBe(`${meta.rootPath}/new.md`);
    expect(calls.some((c) => c.method === "POST" && c.url.includes("/contents/new.md"))).toBe(true);

    // 409 冲突
    await expect(
      giteeWorkspaceProvider.writeTextFile(`${meta.rootPath}/note.md`, "覆盖", "LF", {
        expectedFingerprint: "stale",
      }),
    ).rejects.toThrow("[CONFLICT]");

    // PUT 更新文件
    const updated = await giteeWorkspaceProvider.writeTextFile(
      `${meta.rootPath}/note.md`,
      "新正文",
      "LF",
      { expectedFingerprint: "sha-note", saveMode: "manual" },
    );
    expect(updated.fingerprint).toBe("sha-note-2");

    // POST 创建目录 .gitkeep
    const dir = await giteeWorkspaceProvider.createDir(meta.rootPath, "drafts");
    expect(dir).toBe(`${meta.rootPath}/drafts`);

    // POST + DELETE 重命名
    const renamed = await giteeWorkspaceProvider.renameItem(
      `${meta.rootPath}/note.md`,
      "renamed.md",
    );
    expect(renamed).toBe(`${meta.rootPath}/renamed.md`);
    expect(calls.some((c) => c.method === "POST" && c.url.includes("/contents/renamed.md"))).toBe(
      true,
    );
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("/contents/note.md"))).toBe(
      true,
    );

    // DELETE 文件
    await giteeWorkspaceProvider.deleteItem(renamed);
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("/contents/renamed.md"))).toBe(
      true,
    );

    // 图片上传与读取
    const rel = await giteeWorkspaceProvider.saveAsset(
      `${meta.rootPath}/folder/sub.md`,
      "pic.png",
      new Uint8Array([1, 2, 3]),
      { assetDirMode: "shared", assetDirName: "note.assets" },
    );
    expect(rel.startsWith("note.assets/")).toBe(true);
    const imgUrl = await giteeWorkspaceProvider.getImageBlobUrl(
      `${meta.rootPath}/note.assets/pic.png`,
    );
    expect(imgUrl).toBe("blob:mock-gitee-img");

    // 最近工作区包含 Gitee 并可移除
    const recent = await listRecentWorkspaces();
    expect(recent.some((r) => r.kind === "gitee" && r.name === "alice/vault")).toBe(true);
    await removeRecentWorkspace(meta.id);
    expect((await listRecentWorkspaces()).some((r) => r.id === meta.id)).toBe(false);
  });
});
