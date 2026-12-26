// S3 兼容对象存储图床提供者（纯 Web Crypto AWS Signature V4，支持 R2 / OSS / COS / AWS S3 / MinIO）

import type {
  ImageHostTestResult,
  ImageUploadInput,
  ImageUploadResult,
  S3ImageHostConfig,
} from "./types";
import {
  buildObjectKey,
  encodePathSegments,
  encodeRfc3986,
  hmacSha256,
  normalizePrefix,
  sha256Hex,
  TEST_PNG_BYTES,
  toHex,
  validatePublicImageUrl,
} from "./utils";

function formatAmzDate(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString();
  const compact = iso.replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: compact,
    dateStamp: compact.slice(0, 8),
  };
}

function buildS3RequestTarget(
  endpointRaw: string,
  bucketRaw: string,
  objectKey: string,
  forcePathStyle: boolean,
): { requestUrl: string; canonicalUri: string; hostHeader: string } {
  const endpoint = endpointRaw.trim();
  if (!endpoint) throw new Error("请填写 S3 Endpoint 地址");
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("S3 Endpoint 地址格式无效，需以 https:// 或 http:// 开头");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("S3 Endpoint 仅支持 http:// 或 https:// 协议");
  }
  const bucket = bucketRaw.trim();
  if (!bucket) throw new Error("请填写 Bucket 名称");

  const encodedKey = encodePathSegments(objectKey);
  const basePath = parsed.pathname.replace(/\/+$/, "");

  if (forcePathStyle) {
    const canonicalUri = `${basePath}/${encodeRfc3986(bucket)}/${encodedKey}`;
    return {
      requestUrl: `${parsed.origin}${canonicalUri}`,
      canonicalUri,
      hostHeader: parsed.host,
    };
  }

  const hostname = parsed.hostname.startsWith(`${bucket}.`)
    ? parsed.hostname
    : `${bucket}.${parsed.hostname}`;
  const hostHeader = parsed.port ? `${hostname}:${parsed.port}` : hostname;
  const canonicalUri = `${basePath}/${encodedKey}`;
  return {
    requestUrl: `${parsed.protocol}//${hostHeader}${canonicalUri}`,
    canonicalUri,
    hostHeader,
  };
}

export async function signS3PutRequest(
  cfg: S3ImageHostConfig,
  objectKey: string,
  bytes: Uint8Array,
  mime: string,
  now: Date = new Date(),
): Promise<{
  requestUrl: string;
  headers: Record<string, string>;
  signedHeaders: string;
  authorization: string;
}> {
  const accessKeyId = cfg.accessKeyId.trim();
  const secretAccessKey = cfg.secretAccessKey.trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("请填写 S3 Access Key ID 与 Secret Access Key");
  }
  const region = cfg.region.trim() || "auto";
  const contentType = mime.trim() || "application/octet-stream";

  const { requestUrl, canonicalUri, hostHeader } = buildS3RequestTarget(
    cfg.endpoint,
    cfg.bucket,
    objectKey,
    cfg.forcePathStyle,
  );

  const { amzDate, dateStamp } = formatAmzDate(now);
  const payloadHash = await sha256Hex(bytes);

  const canonicalHeaders = [
    `content-type:${contentType}`,
    `host:${hostHeader}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
    "",
  ].join("\n");
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = await hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, "s3");
  const kSigning = await hmacSha256(kService, "aws4_request");
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  // 浏览器禁止手动设置 Host 请求头，fetch 会自动根据 requestUrl 生成
  return {
    requestUrl,
    signedHeaders,
    authorization,
    headers: {
      "Content-Type": contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: authorization,
    },
  };
}

export function buildS3PublicUrl(
  cfg: S3ImageHostConfig,
  objectKey: string,
  requestUrl: string,
): string {
  const encodedKey = encodePathSegments(objectKey);
  const base = cfg.publicBaseUrl.trim();
  if (base) {
    if (base.includes("{path}")) {
      return validatePublicImageUrl(base.replaceAll("{path}", encodedKey));
    }
    return validatePublicImageUrl(`${base.replace(/\/+$/, "")}/${encodedKey}`);
  }
  return validatePublicImageUrl(requestUrl);
}

function classifyS3Error(status: number, bodyText: string): Error {
  const msgMatch = bodyText.match(/<Message>([^<]+)<\/Message>/i);
  const codeMatch = bodyText.match(/<Code>([^<]+)<\/Code>/i);
  const detail = [codeMatch?.[1], msgMatch?.[1]].filter(Boolean).join(": ");
  const suffix = detail ? `（${detail}）` : "";
  if (status === 403) {
    return new Error(`S3 拒绝写入（403），请核对密钥、Region 与存储桶写权限${suffix}`);
  }
  if (status === 404) {
    return new Error(`S3 存储桶或 Endpoint 不存在（404）${suffix}`);
  }
  return new Error(`S3 上传失败（HTTP ${status}）${suffix}`);
}

export async function uploadToS3(
  cfg: S3ImageHostConfig,
  input: ImageUploadInput,
  opts: { fixedObjectKey?: string; now?: Date } = {},
): Promise<ImageUploadResult> {
  const objectKey = opts.fixedObjectKey
    ? opts.fixedObjectKey
    : await buildObjectKey(cfg.pathPrefix, input.fileName, input.mime, input.bytes, opts.now);

  const signed = await signS3PutRequest(cfg, objectKey, input.bytes, input.mime, opts.now);

  let resp: Response;
  try {
    resp = await fetch(signed.requestUrl, {
      method: "PUT",
      headers: signed.headers,
      body: input.bytes as unknown as BodyInit,
    });
  } catch {
    throw new Error(
      "请检查网络连接及存储桶 CORS 配置（需允许 PUT 方法及 Authorization、x-amz-* 请求头）",
    );
  }

  if (!resp.ok) {
    const bodyText = await resp.text().catch(() => "");
    throw classifyS3Error(resp.status, bodyText);
  }

  const url = buildS3PublicUrl(cfg, objectKey, signed.requestUrl);
  return { url, objectKey };
}

export async function testS3ImageHost(cfg: S3ImageHostConfig): Promise<ImageHostTestResult> {
  try {
    const cleanPrefix = normalizePrefix(cfg.pathPrefix);
    const fixedObjectKey = [cleanPrefix, ".better-editor-test.png"].filter(Boolean).join("/");
    const res = await uploadToS3(
      cfg,
      { fileName: ".better-editor-test.png", bytes: TEST_PNG_BYTES, mime: "image/png" },
      { fixedObjectKey },
    );
    return {
      ok: true,
      url: res.url,
      message: "连接成功，已验证对象存储写入与 CORS 配置",
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
