// 应用内更新日志数据与弹窗控制（直接读取仓库根目录 CHANGELOG.md，离线可用）

import changelogRaw from "../../CHANGELOG.md?raw";
import { setChangelogDialogOpen } from "../store/dialogStore";

export const CHANGELOG_FILENAME_ZH = "更新日志.md";
export const CHANGELOG_FILENAME_EN = "Changelog.md";

export interface ChangelogSection {
  title: string;
  items: string[];
  paragraphs: string[];
}

export interface ChangelogRelease {
  version: string;
  date: string;
  summary: string;
  intro: string[];
  sections: ChangelogSection[];
}

export function openChangelogDialog(): void {
  setChangelogDialogOpen(true);
}

export function closeChangelogDialog(): void {
  setChangelogDialogOpen(false);
}

export function getChangelogMarkdown(): string {
  return changelogRaw.replace(/\r\n/g, "\n").trim() + "\n";
}

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^[vV]/, "");
}

export function isCurrentVersion(releaseVersion: string, appVersion: string): boolean {
  const a = normalizeVersion(releaseVersion);
  const b = normalizeVersion(appVersion);
  return Boolean(a && b && a === b);
}

export function parseChangelog(markdown: string): ChangelogRelease[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const releases: ChangelogRelease[] = [];
  let currentRelease: ChangelogRelease | null = null;
  let currentSection: ChangelogSection | null = null;

  const ensureSection = (release: ChangelogRelease): ChangelogSection => {
    if (!currentSection) {
      currentSection = { title: "", items: [], paragraphs: [] };
      release.sections.push(currentSection);
    }
    return currentSection;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 跳过顶层标题（如 # 更新日志）
    if (/^#\s+/.test(trimmed)) continue;

    const releaseMatch = /^##\s+(.+)$/.exec(trimmed);
    if (releaseMatch) {
      const heading = releaseMatch[1].trim();
      const parsed = /^([^\s(]+)(?:\s*\(([^)]+)\))?(?:\s*[—–-]\s*(.+))?$/.exec(heading);
      currentRelease = {
        version: parsed?.[1]?.trim() ?? heading,
        date: parsed?.[2]?.trim() ?? "",
        summary: parsed?.[3]?.trim() ?? "",
        intro: [],
        sections: [],
      };
      currentSection = null;
      releases.push(currentRelease);
      continue;
    }

    if (!currentRelease) continue;

    const sectionMatch = /^###\s+(.+)$/.exec(trimmed);
    if (sectionMatch) {
      currentSection = {
        title: sectionMatch[1].trim(),
        items: [],
        paragraphs: [],
      };
      currentRelease.sections.push(currentSection);
      continue;
    }

    const itemMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (itemMatch) {
      ensureSection(currentRelease).items.push(itemMatch[1].trim());
      continue;
    }

    if (currentSection) {
      currentSection.paragraphs.push(trimmed);
    } else {
      currentRelease.intro.push(trimmed);
    }
  }

  return releases;
}
