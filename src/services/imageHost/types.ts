// 图床设置与上传提供者类型定义（零第三方依赖）

export type ImageHostKind = "github" | "s3";

export interface GitHubImageHostConfig {
  /** 仓库名，支持 owner/repo 或 GitHub URL */
  repo: string;
  /** 分支名，默认 main */
  branch: string;
  /** 存放路径前缀，默认 images */
  pathPrefix: string;
  /** Personal Access Token */
  token: string;
  /** 自定义访问域名或模板（可选，支持 {owner}/{repo}/{branch}/{path}） */
  customUrlTemplate: string;
  /** 可选自定义 API 地址，默认 https://api.github.com */
  apiBase?: string;
}

export interface S3ImageHostConfig {
  /** S3 Endpoint，例如 https://<account>.r2.cloudflarestorage.com */
  endpoint: string;
  /** Bucket 名称 */
  bucket: string;
  /** Region，默认 auto */
  region: string;
  /** Access Key ID */
  accessKeyId: string;
  /** Secret Access Key */
  secretAccessKey: string;
  /** 自定义公开访问域名（可选，支持 {path} 模板） */
  publicBaseUrl: string;
  /** 存放路径前缀，默认 images */
  pathPrefix: string;
  /** 是否使用路径风格 URL（endpoint/bucket/key），R2 / MinIO 推荐开启 */
  forcePathStyle: boolean;
}

export interface ImageHostSettings {
  kind: ImageHostKind;
  fallbackToLocal: boolean;
  github: GitHubImageHostConfig;
  s3: S3ImageHostConfig;
}

export interface ImageUploadInput {
  fileName: string;
  bytes: Uint8Array;
  mime: string;
}

export interface ImageUploadResult {
  url: string;
  objectKey: string;
}

export interface ImageHostTestResult {
  ok: boolean;
  url?: string;
  message: string;
}

export const DEFAULT_IMAGE_HOST_SETTINGS: ImageHostSettings = {
  kind: "github",
  fallbackToLocal: true,
  github: {
    repo: "",
    branch: "main",
    pathPrefix: "images",
    token: "",
    customUrlTemplate: "",
  },
  s3: {
    endpoint: "",
    bucket: "",
    region: "auto",
    accessKeyId: "",
    secretAccessKey: "",
    publicBaseUrl: "",
    pathPrefix: "images",
    forcePathStyle: true,
  },
};

export function normalizeImageHostSettings(
  raw?: Partial<ImageHostSettings> | null,
): ImageHostSettings {
  const src = raw && typeof raw === "object" ? raw : {};
  const gh = src.github && typeof src.github === "object" ? src.github : undefined;
  const s3 = src.s3 && typeof src.s3 === "object" ? src.s3 : undefined;
  return {
    kind: src.kind === "s3" ? "s3" : "github",
    fallbackToLocal:
      typeof src.fallbackToLocal === "boolean"
        ? src.fallbackToLocal
        : DEFAULT_IMAGE_HOST_SETTINGS.fallbackToLocal,
    github: {
      repo: typeof gh?.repo === "string" ? gh.repo.trim() : "",
      branch: typeof gh?.branch === "string" && gh.branch.trim() ? gh.branch.trim() : "main",
      pathPrefix:
        typeof gh?.pathPrefix === "string"
          ? gh.pathPrefix.trim()
          : DEFAULT_IMAGE_HOST_SETTINGS.github.pathPrefix,
      token: typeof gh?.token === "string" ? gh.token.trim() : "",
      customUrlTemplate:
        typeof gh?.customUrlTemplate === "string" ? gh.customUrlTemplate.trim() : "",
      ...(typeof gh?.apiBase === "string" && gh.apiBase.trim()
        ? { apiBase: gh.apiBase.trim() }
        : {}),
    },
    s3: {
      endpoint: typeof s3?.endpoint === "string" ? s3.endpoint.trim() : "",
      bucket: typeof s3?.bucket === "string" ? s3.bucket.trim() : "",
      region: typeof s3?.region === "string" && s3.region.trim() ? s3.region.trim() : "auto",
      accessKeyId: typeof s3?.accessKeyId === "string" ? s3.accessKeyId.trim() : "",
      secretAccessKey: typeof s3?.secretAccessKey === "string" ? s3.secretAccessKey.trim() : "",
      publicBaseUrl: typeof s3?.publicBaseUrl === "string" ? s3.publicBaseUrl.trim() : "",
      pathPrefix:
        typeof s3?.pathPrefix === "string"
          ? s3.pathPrefix.trim()
          : DEFAULT_IMAGE_HOST_SETTINGS.s3.pathPrefix,
      forcePathStyle:
        typeof s3?.forcePathStyle === "boolean"
          ? s3.forcePathStyle
          : DEFAULT_IMAGE_HOST_SETTINGS.s3.forcePathStyle,
    },
  };
}
