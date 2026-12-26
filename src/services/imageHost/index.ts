// 图床服务统一入口（GitHub / S3 兼容对象存储）

import { testGitHubImageHost, uploadToGitHub } from "./githubHost";
import { testS3ImageHost, uploadToS3 } from "./s3Host";
import {
  DEFAULT_IMAGE_HOST_SETTINGS,
  normalizeImageHostSettings,
  type GitHubImageHostConfig,
  type ImageHostKind,
  type ImageHostSettings,
  type ImageHostTestResult,
  type ImageUploadInput,
  type ImageUploadResult,
  type S3ImageHostConfig,
} from "./types";

export {
  DEFAULT_IMAGE_HOST_SETTINGS,
  normalizeImageHostSettings,
  type GitHubImageHostConfig,
  type ImageHostKind,
  type ImageHostSettings,
  type ImageHostTestResult,
  type ImageUploadInput,
  type ImageUploadResult,
  type S3ImageHostConfig,
};

export function isImageHostConfigured(raw?: ImageHostSettings | null): boolean {
  const cfg = normalizeImageHostSettings(raw);
  if (cfg.kind === "github") {
    return Boolean(cfg.github.repo.trim() && cfg.github.token.trim());
  }
  return Boolean(
    cfg.s3.endpoint.trim() &&
    cfg.s3.bucket.trim() &&
    cfg.s3.accessKeyId.trim() &&
    cfg.s3.secretAccessKey.trim(),
  );
}

export async function uploadImageToHost(
  raw: ImageHostSettings | undefined,
  input: ImageUploadInput,
): Promise<ImageUploadResult> {
  const cfg = normalizeImageHostSettings(raw);
  if (cfg.kind === "s3") {
    return uploadToS3(cfg.s3, input);
  }
  return uploadToGitHub(cfg.github, input);
}

export async function testImageHostConnection(
  raw: ImageHostSettings | undefined,
): Promise<ImageHostTestResult> {
  const cfg = normalizeImageHostSettings(raw);
  if (cfg.kind === "s3") {
    return testS3ImageHost(cfg.s3);
  }
  return testGitHubImageHost(cfg.github);
}
