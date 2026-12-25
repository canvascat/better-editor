import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { _resetMemoryStorageForTests } from "../pwaStorage";
import {
  _resetWebDavFsForTests,
  normalizeWebDavUrl,
  parsePropfindXml,
  webdavWorkspaceProvider,
} from "../webdavFs";
import {
  _resetWorkspaceManagerForTests,
  connectWebDavWorkspace as managerConnectWebDav,
  getActiveWorkspace,
  isWorkspaceReadOnly,
  listRecentWorkspaces,
  removeRecentWorkspace,
} from "../workspaceManager";

function reqUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.toString() : input.url;
}

const SAMPLE_PROPFIND_XML = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/notes/</d:href>
    <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat>
  </d:response>
  <d:response>
    <d:href>/notes/journal/</d:href>
    <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat>
  </d:response>
  <d:response>
    <d:href>/notes/%E6%B5%8B%E8%AF%95.md</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype/>
        <d:getetag>"etag-1"</d:getetag>
        <d:getcontentlength>18</d:getcontentlength>
      </d:prop>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/notes/ignore.pdf</d:href>
    <d:propstat><d:prop><d:resourcetype/></d:prop></d:propstat>
  </d:response>
</d:multistatus>`;

beforeEach(() => {
  _resetMemoryStorageForTests();
  _resetWebDavFsForTests();
  _resetWorkspaceManagerForTests();
  vi.restoreAllMocks();
});

afterEach(() => {
  _resetWebDavFsForTests();
  _resetWorkspaceManagerForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("WebDAV 云端工作区提供者", () => {
  it("normalizeWebDavUrl 规范化地址并拦截非法协议", () => {
    expect(normalizeWebDavUrl("https://dav.example.com/notes///")).toBe(
      "https://dav.example.com/notes",
    );
    expect(() => normalizeWebDavUrl("")).toThrow();
    expect(() => normalizeWebDavUrl("ftp://dav.example.com/notes")).toThrow("http://");
    expect(() => normalizeWebDavUrl("not-a-url")).toThrow();
  });

  it("parsePropfindXml 兼容不同 DAV 命名空间前缀并跳过自身目录", () => {
    const entries = parsePropfindXml(SAMPLE_PROPFIND_XML, "https://dav.example.com/notes/");
    expect(entries.map((e) => ({ name: e.name, isDir: e.isDir, etag: e.etag }))).toEqual([
      { name: "journal", isDir: true, etag: undefined },
      { name: "测试.md", isDir: false, etag: '"etag-1"' },
      { name: "ignore.pdf", isDir: false, etag: undefined },
    ]);

    // 默认无前缀 DAV: 命名空间
    const defaultNsXml = `<multistatus xmlns="DAV:"><response><href>/notes/a.md</href><propstat><prop><resourcetype/></prop></propstat></response></multistatus>`;
    const parsed = parsePropfindXml(defaultNsXml, "https://dav.example.com/notes/");
    expect(parsed).toHaveLength(1);
    expect(parsed[0].name).toBe("a.md");
  });

  it("支持 PROPFIND/GET/PUT/412 冲突/MKCOL/MOVE/DELETE/图片与 CORS 错误提示", async () => {
    const calls: Array<{
      method: string;
      url: string;
      auth: string | null;
      ifMatch: string | null;
    }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = reqUrl(input);
      const method = (init?.method || "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({
        method,
        url,
        auth: headers.get("Authorization"),
        ifMatch: headers.get("If-Match"),
      });

      if (method === "PROPFIND") {
        return new Response(SAMPLE_PROPFIND_XML, {
          status: 207,
          headers: { "Content-Type": "application/xml" },
        });
      }
      if (method === "GET" && url.includes(encodeURIComponent("测试.md"))) {
        return new Response("你好 WebDAV", {
          status: 200,
          headers: { ETag: '"etag-1"', "Content-Type": "text/markdown" },
        });
      }
      if (method === "PUT" && url.includes(encodeURIComponent("测试.md"))) {
        if (headers.get("If-Match") === '"etag-1"') {
          return new Response(null, { status: 412 });
        }
        return new Response(null, { status: 204, headers: { ETag: '"etag-2"' } });
      }
      if (method === "HEAD" && url.endsWith("/new.md")) {
        return new Response(null, { status: 404 });
      }
      if (method === "PUT" && url.endsWith("/new.md")) {
        return new Response(null, { status: 201, headers: { ETag: '"etag-new"' } });
      }
      if (method === "MKCOL") {
        return new Response(null, { status: 201 });
      }
      if (method === "MOVE") {
        return new Response(null, { status: 201 });
      }
      if (method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (method === "PUT" && (url.includes(".assets/") || url.includes("/assets/"))) {
        return new Response(null, { status: 201 });
      }
      if (method === "GET" && url.includes("/pic.png")) {
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:mock-webdav-img"),
        revokeObjectURL: vi.fn(),
      }),
    );

    const meta = await managerConnectWebDav({
      url: "https://dav.example.com/notes/",
      username: "alice",
      password: "app-password",
      readOnly: false,
      label: "坚果云笔记",
    });
    expect(meta.kind).toBe("webdav");
    expect(meta.name).toBe("坚果云笔记");
    expect(meta.subtitle).toBe("alice@dav.example.com");
    expect(getActiveWorkspace()?.kind).toBe("webdav");
    expect(isWorkspaceReadOnly()).toBe(false);

    // 确认密码不出现在任何 URL 中，且使用 Basic 鉴权
    expect(calls.every((c) => !c.url.includes("app-password"))).toBe(true);
    expect(calls[0].auth).toMatch(/^Basic /);

    // PROPFIND 列目录（仅保留目录与 Markdown）
    const listing = await webdavWorkspaceProvider.listDir(meta.rootPath);
    expect(listing.dirs.map((d) => d.name)).toEqual(["journal"]);
    expect(listing.files.map((f) => f.name)).toEqual(["测试.md"]);

    // GET 读文件
    const doc = await webdavWorkspaceProvider.readTextFile(`${meta.rootPath}/测试.md`);
    expect(doc.content).toBe("你好 WebDAV");

    // If-Match 返回 412 映射为 [CONFLICT]
    await expect(
      webdavWorkspaceProvider.writeTextFile(`${meta.rootPath}/测试.md`, "覆盖", "LF", {
        expectedFingerprint: doc.fingerprint,
      }),
    ).rejects.toThrow("[CONFLICT]");

    // HEAD + PUT 新建文件
    const created = await webdavWorkspaceProvider.createFile(meta.rootPath, "new.md");
    expect(created).toBe(`${meta.rootPath}/new.md`);

    // MKCOL 创建目录
    const dir = await webdavWorkspaceProvider.createDir(meta.rootPath, "drafts");
    expect(dir).toBe(`${meta.rootPath}/drafts`);

    // MOVE 重命名
    const renamed = await webdavWorkspaceProvider.renameItem(
      `${meta.rootPath}/new.md`,
      "renamed.md",
    );
    expect(renamed).toBe(`${meta.rootPath}/renamed.md`);
    expect(calls.some((c) => c.method === "MOVE")).toBe(true);

    // DELETE 删除
    await webdavWorkspaceProvider.deleteItem(renamed);
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);

    // 图片上传与读取
    const rel = await webdavWorkspaceProvider.saveAsset(
      `${meta.rootPath}/测试.md`,
      "pic.png",
      new Uint8Array([137, 80, 78, 71]),
      { assetDirMode: "shared", assetDirName: "assets" },
    );
    expect(rel.startsWith("assets/")).toBe(true);
    const imgUrl = await webdavWorkspaceProvider.getImageBlobUrl(`${meta.rootPath}/assets/pic.png`);
    expect(imgUrl).toBe("blob:mock-webdav-img");

    // 只读模式拦截写入
    await managerConnectWebDav({
      url: "https://dav.example.com/notes/",
      username: "alice",
      password: "app-password",
      readOnly: true,
      label: "坚果云笔记",
    });
    expect(isWorkspaceReadOnly()).toBe(true);
    await expect(
      webdavWorkspaceProvider.writeTextFile(`${meta.rootPath}/测试.md`, "拦截"),
    ).rejects.toThrow("只读模式");

    // CORS / 网络失败友好提示
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      managerConnectWebDav({
        url: "https://cors-blocked.example.com/notes",
        username: "",
        password: "",
        readOnly: true,
      }),
    ).rejects.toThrow(/CORS[\s\S]*反向代理/);

    // 已知未开放浏览器 CORS 的公有网盘专属提示
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      managerConnectWebDav({
        url: "https://dav.jianguoyun.com/dav/",
        username: "alice@example.com",
        password: "app-password",
        readOnly: false,
      }),
    ).rejects.toThrow(/未开放浏览器跨域（CORS）[\s\S]*打开本地文件夹/);

    // 最近工作区移除
    const recent = await listRecentWorkspaces();
    expect(recent.some((r) => r.kind === "webdav" && r.name === "坚果云笔记")).toBe(true);
    await removeRecentWorkspace(meta.id);
    expect((await listRecentWorkspaces()).some((r) => r.id === meta.id)).toBe(false);
  });
});
