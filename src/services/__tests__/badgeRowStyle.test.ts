import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { buildPlatformHtml, buildStandaloneHtml } from "../publish";

const appCss = readFileSync("src/styles/app.css", "utf8");

function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, selector).not.toBeNull();
  return match![0];
}

describe("徽章横排行（.blue-img-row）样式规范", () => {
  it("编辑区与分屏预览徽章限高 28px 且只缩不放", () => {
    const wrap = rule(appCss, ".ProseMirror p.blue-img-row .resizable-img-wrap");
    expect(wrap).toMatch(/margin:\s*0 4px/);
    expect(wrap).toMatch(/vertical-align:\s*middle/);

    const editorImg = rule(appCss, ".ProseMirror p.blue-img-row .resizable-img-wrap img");
    expect(editorImg).toMatch(/max-height:\s*28px/);
    expect(editorImg).toMatch(/width:\s*auto/);
    expect(editorImg).toMatch(/height:\s*auto/);
    expect(editorImg).not.toMatch(/(?<!max-)height:\s*28px/);

    const splitImg = rule(appCss, ".split-preview p.blue-img-row img");
    expect(splitImg).toMatch(/max-height:\s*28px/);
    expect(splitImg).toMatch(/width:\s*auto/);
    expect(splitImg).toMatch(/height:\s*auto/);
    expect(splitImg).toMatch(/margin:\s*0 4px 4px 0/);
  });

  it("正文独立大图不受限高影响", () => {
    expect(appCss).not.toMatch(/(?:^|[,\s])p img\s*\{[^}]*max-height/m);
  });

  it("一稿多发与单文件 HTML 导出为徽章行图片写入 max-height: 28px", async () => {
    const md = [
      "![a](https://img.shields.io/badge/a-1-blue.svg)",
      "![b](https://img.shields.io/badge/b-2-green.svg)",
    ].join("\n");
    const { html } = buildPlatformHtml(md, "zhihu", "blue");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const imgs = [...doc.querySelectorAll("img")];
    expect(imgs.length).toBe(2);
    for (const img of imgs) {
      const style = img.getAttribute("style") || "";
      expect(style).toContain("max-height: 28px");
      expect(style).toContain("width: auto");
      expect(style).toContain("height: auto");
    }

    const standalone = await buildStandaloneHtml("badges.md", md, null);
    expect(standalone).toMatch(/p\.blue-img-row img\s*\{[^}]*max-height:\s*28px/);
  });
});
