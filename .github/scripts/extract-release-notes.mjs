import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TAG_PATTERN = /^v\d+\.\d+\.\d+$/;
const SECTION_HEADING_PATTERN = /^## (v\d+\.\d+\.\d+)(?:\s*\(\d{4}-\d{2}-\d{2}\))?\s+—\s+(.+?)\s*$/;
const FALLBACK_REPO = "canvascat/better-editor";
const FALLBACK_HOMEPAGE = "https://canvascat.github.io/better-editor/";

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  let tag = "";
  let outDir = "";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out-dir") {
      const value = argv[i + 1];
      if (!value) {
        fail("缺少 --out-dir 参数值");
      }
      outDir = value;
      i += 1;
    } else if (!arg.startsWith("-") && !tag) {
      tag = arg;
    } else {
      fail(
        `无法识别的参数：${arg}\n用法：node .github/scripts/extract-release-notes.mjs <tag> [--out-dir <dir>]`,
      );
    }
  }

  if (!tag) {
    fail("用法：node .github/scripts/extract-release-notes.mjs <tag> [--out-dir <dir>]");
  }

  return { tag, outDir };
}

function resolveRepository(pkg) {
  const envRepo = (process.env.GITHUB_REPOSITORY || "").trim();
  if (envRepo) return envRepo;

  const rawUrl = typeof pkg.repository === "string" ? pkg.repository : (pkg.repository?.url ?? "");
  const match = rawUrl.match(/github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/i);
  return match ? match[1] : FALLBACK_REPO;
}

function resolvePreviousTag(tag) {
  try {
    const prev = execFileSync(
      "git",
      ["describe", "--tags", "--abbrev=0", `${tag}^`, "--match", "v*"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
    return prev || null;
  } catch {
    return null;
  }
}

function extractChangelogSection(changelogText, targetTag) {
  const lines = changelogText.replace(/\r\n/g, "\n").split("\n");
  let startIndex = -1;
  let summary = "";

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (
      line.startsWith(`## ${targetTag}`) &&
      (line.length === 3 + targetTag.length || /[\s(—]/.test(line[3 + targetTag.length]))
    ) {
      const match = line.match(SECTION_HEADING_PATTERN);
      if (!match || match[1] !== targetTag) {
        fail(
          `CHANGELOG.md 中 ${targetTag} 的标题格式不正确。\n` +
            `  当前：${line}\n` +
            `  要求：## ${targetTag} (YYYY-MM-DD) — 一句话中文核心摘要`,
        );
      }
      startIndex = i + 1;
      summary = match[2].trim();
      break;
    }
  }

  if (startIndex === -1) {
    fail(
      `在 CHANGELOG.md 中找不到 ${targetTag} 对应的更新记录（格式：## ${targetTag} (YYYY-MM-DD) — 一句话中文核心摘要）`,
    );
  }

  if (!summary) {
    fail(`CHANGELOG.md 中 ${targetTag} 的标题缺少中文核心摘要`);
  }

  let endIndex = lines.length;
  for (let i = startIndex; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) {
      endIndex = i;
      break;
    }
  }

  const notes = lines.slice(startIndex, endIndex).join("\n").trim();
  if (!notes) {
    fail(`CHANGELOG.md 中 ${targetTag} 的更新内容为空`);
  }

  return { summary, notes };
}

function main() {
  const { tag, outDir } = parseArgs(process.argv.slice(2));

  if (!TAG_PATTERN.test(tag)) {
    fail(`标签格式不合法：${tag}。必须使用小写 vX.Y.Z 格式，不加后缀也不带空格（例如 v1.0.0）`);
  }

  const pkgPath = path.resolve("package.json");
  const changelogPath = path.resolve("CHANGELOG.md");

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const expectedTag = `v${pkg.version}`;
  if (tag !== expectedTag) {
    fail(`标签 ${tag} 与 package.json 中的版本 ${expectedTag} 不一致，请先核对版本号后再发布`);
  }

  const changelogText = fs.readFileSync(changelogPath, "utf8");
  const { summary, notes } = extractChangelogSection(changelogText, tag);

  const repo = resolveRepository(pkg);
  const homepage = (typeof pkg.homepage === "string" && pkg.homepage.trim()) || FALLBACK_HOMEPAGE;
  const prevTag = resolvePreviousTag(tag);
  const changelogLink = prevTag
    ? `https://github.com/${repo}/compare/${prevTag}...${tag}`
    : `https://github.com/${repo}/commits/${tag}`;

  const appName = (typeof pkg.displayName === "string" && pkg.displayName.trim()) || pkg.name;
  const title = `${appName} ${tag} — ${summary}`;
  const body = [
    notes,
    "",
    `**Full Changelog**: ${changelogLink}`,
    "",
    "### 更新与使用方式",
    "",
    "- **已安装桌面应用（PWA）**：打开应用后会自动检查更新，底部版本号亮起提示后点击刷新即可升级；也可在「设置 → 更新与关于」中手动检查更新。",
    `- **在线使用与离线写作**：使用桌面端 Chrome / Edge 访问 ${homepage} 即可使用，点击地址栏右侧安装图标可装为独立桌面窗口，离线缓存就绪后断网也能继续打开与编辑。`,
    "- **自行部署**：默认 `pnpm build` 生成 `./` 相对路径静态产物，可直接托管到站点根目录或任意子路径；固定子路径可使用 `VITE_BASE=/better-editor/ pnpm build`。",
    "",
  ].join("\n");

  if (outDir) {
    const resolvedDir = path.resolve(outDir);
    fs.mkdirSync(resolvedDir, { recursive: true });
    fs.writeFileSync(path.join(resolvedDir, "title.txt"), `${title}\n`, "utf8");
    fs.writeFileSync(path.join(resolvedDir, "body.md"), body, "utf8");
    console.log(`已生成 Release 标题与正文：${resolvedDir}`);
    return;
  }

  console.log(`Title: ${title}`);
  console.log("");
  console.log(body.trimEnd());
}

main();
