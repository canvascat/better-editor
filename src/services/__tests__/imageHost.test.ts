import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  buildGitHubPublicUrl,
  parseGitHubRepo,
  testGitHubImageHost,
  uploadToGitHub,
} from "../imageHost/githubHost";
import {
  buildS3PublicUrl,
  signS3PutRequest,
  testS3ImageHost,
  uploadToS3,
} from "../imageHost/s3Host";
import { buildObjectKey, normalizePrefix } from "../imageHost/utils";
import {
  isImageHostConfigured,
  normalizeImageHostSettings,
  testImageHostConnection,
  uploadImageToHost,
  type GitHubImageHostConfig,
  type S3ImageHostConfig,
} from "../imageHost";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const SAMPLE_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

describe("imageHost/utils", () => {
  it("buildObjectKey 按 UTC 年月 + 时间戳 + 哈希前 8 位生成路径并拦截越界前缀", async () => {
    const key = await buildObjectKey(
      "/images/blog/",
      "hello world.PNG",
      "image/png",
      SAMPLE_BYTES,
      new Date("2026-12-26T06:00:00Z"),
    );
    expect(key).toMatch(/^images\/blog\/2026\/12\/\d+-[0-9a-f]{8}\.png$/);
    expect(() => normalizePrefix("../escape")).toThrow("路径前缀不能包含");
    expect(() => normalizePrefix("a/./b")).toThrow("路径前缀不能包含");
  });
});

describe("imageHost/githubHost", () => {
  const baseCfg: GitHubImageHostConfig = {
    repo: "canvascat/img-bed",
    branch: "main",
    pathPrefix: "notes",
    token: "ghp_test_token",
    customUrlTemplate: "",
  };

  it("parseGitHubRepo 支持 owner/repo 与完整 GitHub URL", () => {
    expect(parseGitHubRepo("owner/repo")).toEqual({ owner: "owner", repo: "repo" });
    expect(parseGitHubRepo("https://github.com/owner/repo.git")).toEqual({
      owner: "owner",
      repo: "repo",
    });
    expect(() => parseGitHubRepo("invalid")).toThrow("格式不正确");
  });

  it("buildGitHubPublicUrl 支持默认 Raw 地址、占位符模板与域名拼接", () => {
    expect(buildGitHubPublicUrl(baseCfg, "canvascat", "img-bed", "main", "notes/a b.png")).toBe(
      "https://raw.githubusercontent.com/canvascat/img-bed/main/notes/a%20b.png",
    );

    expect(
      buildGitHubPublicUrl(
        {
          ...baseCfg,
          customUrlTemplate: "https://cdn.jsdelivr.net/gh/{owner}/{repo}@{branch}/{path}",
        },
        "canvascat",
        "img-bed",
        "main",
        "notes/pic.png",
      ),
    ).toBe("https://cdn.jsdelivr.net/gh/canvascat/img-bed@main/notes/pic.png");

    expect(
      buildGitHubPublicUrl(
        { ...baseCfg, customUrlTemplate: "https://img.example.com/" },
        "canvascat",
        "img-bed",
        "main",
        "notes/pic.png",
      ),
    ).toBe("https://img.example.com/notes/pic.png");
  });

  it("uploadToGitHub 发送 PUT 请求并正确处理错误状态码", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await uploadToGitHub(baseCfg, {
      fileName: "cover.png",
      bytes: SAMPLE_BYTES,
      mime: "image/png",
    });
    expect(res.url).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/canvascat\/img-bed\/main\/notes\//,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/repos/canvascat/img-bed/contents/notes/");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer ghp_test_token");
    const body = JSON.parse(init.body as string) as { branch: string; content: string };
    expect(body.branch).toBe("main");
    expect(body.content).toBeTruthy();

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }),
    );
    await expect(
      uploadToGitHub(baseCfg, { fileName: "a.png", bytes: SAMPLE_BYTES, mime: "image/png" }),
    ).rejects.toThrow("Token 无效");

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 }),
    );
    await expect(
      uploadToGitHub(baseCfg, { fileName: "a.png", bytes: SAMPLE_BYTES, mime: "image/png" }),
    ).rejects.toThrow("403");

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Not Found" }), { status: 404 }),
    );
    await expect(
      uploadToGitHub(baseCfg, { fileName: "a.png", bytes: SAMPLE_BYTES, mime: "image/png" }),
    ).rejects.toThrow("未找到");
  });

  it("testGitHubImageHost 覆盖写入前先 GET 获取现有 sha", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ sha: "abc123sha" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await testGitHubImageHost(baseCfg);
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("GET");
    const putBody = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string) as {
      sha?: string;
    };
    expect(putBody.sha).toBe("abc123sha");
  });
});

describe("imageHost/s3Host", () => {
  const s3Cfg: S3ImageHostConfig = {
    endpoint: "https://acct.r2.cloudflarestorage.com",
    bucket: "my-bucket",
    region: "auto",
    accessKeyId: "AKIAEXAMPLE",
    secretAccessKey: "SECRETEXAMPLE",
    publicBaseUrl: "https://cdn.example.com",
    pathPrefix: "blog",
    forcePathStyle: true,
  };

  it("signS3PutRequest 生成合法的 AWS4-HMAC-SHA256 签名且区分路径风格与虚拟主机风格", async () => {
    const now = new Date("2026-12-26T06:00:00.000Z");
    const pathStyle = await signS3PutRequest(s3Cfg, "blog/pic.png", SAMPLE_BYTES, "image/png", now);
    expect(pathStyle.requestUrl).toBe(
      "https://acct.r2.cloudflarestorage.com/my-bucket/blog/pic.png",
    );
    expect(pathStyle.headers.Host).toBeUndefined();
    expect(pathStyle.signedHeaders).toBe("content-type;host;x-amz-content-sha256;x-amz-date");
    expect(pathStyle.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20261226\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );

    const vhost = await signS3PutRequest(
      { ...s3Cfg, endpoint: "https://oss-cn-hangzhou.aliyuncs.com", forcePathStyle: false },
      "blog/pic.png",
      SAMPLE_BYTES,
      "image/png",
      now,
    );
    expect(vhost.requestUrl).toBe("https://my-bucket.oss-cn-hangzhou.aliyuncs.com/blog/pic.png");

    // 避免 hostname 已含 bucket 前缀时重复拼接
    const noDup = await signS3PutRequest(
      {
        ...s3Cfg,
        endpoint: "https://my-bucket.oss-cn-hangzhou.aliyuncs.com",
        forcePathStyle: false,
      },
      "blog/pic.png",
      SAMPLE_BYTES,
      "image/png",
      now,
    );
    expect(noDup.requestUrl).toBe("https://my-bucket.oss-cn-hangzhou.aliyuncs.com/blog/pic.png");
  });

  it("buildS3PublicUrl 支持自定义公开域名与 {path} 模板", () => {
    expect(
      buildS3PublicUrl(
        s3Cfg,
        "blog/a b.png",
        "https://acct.r2.cloudflarestorage.com/my-bucket/blog/a%20b.png",
      ),
    ).toBe("https://cdn.example.com/blog/a%20b.png");
    expect(
      buildS3PublicUrl(
        { ...s3Cfg, publicBaseUrl: "https://img.example.com/r/{path}" },
        "blog/pic.png",
        "https://fallback",
      ),
    ).toBe("https://img.example.com/r/blog/pic.png");
  });

  it("uploadToS3 在网络/CORS TypeError 时返回可操作的 CORS 提示", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(
      uploadToS3(s3Cfg, { fileName: "a.png", bytes: SAMPLE_BYTES, mime: "image/png" }),
    ).rejects.toThrow("CORS");

    const testRes = await testS3ImageHost(s3Cfg);
    expect(testRes.ok).toBe(false);
    expect(testRes.message).toContain("CORS");
  });

  it("顶层调度 uploadImageToHost / testImageHostConnection / isImageHostConfigured", async () => {
    const settings = normalizeImageHostSettings({ kind: "s3", s3: s3Cfg });
    expect(isImageHostConfigured(settings)).toBe(true);
    expect(isImageHostConfigured(normalizeImageHostSettings())).toBe(false);

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 200 })));
    const up = await uploadImageToHost(settings, {
      fileName: "a.png",
      bytes: SAMPLE_BYTES,
      mime: "image/png",
    });
    expect(up.url).toMatch(/^https:\/\/cdn\.example\.com\/blog\//);

    const tested = await testImageHostConnection(settings);
    expect(tested.ok).toBe(true);
  });
});
