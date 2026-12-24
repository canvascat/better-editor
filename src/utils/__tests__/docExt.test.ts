import { describe, expect, it } from "vite-plus/test";
import {
  DOC_EXT_RE,
  DOC_EXTS,
  DOC_LINK_EXT_RE,
  isDocumentPath,
  isMdxPath,
  stripDocumentExt,
} from "../docExt";

describe("docExt 文档扩展名统一判定", () => {
  it("包含 mdx 且保留既有后缀", () => {
    expect(DOC_EXTS).toEqual(["md", "mdx", "markdown", "mdown", "txt"]);
    for (const file of ["a.md", "b.mdx", "C.MDX", "d.markdown", "e.mdown", "f.txt"]) {
      expect(DOC_EXT_RE.test(file), file).toBe(true);
      expect(isDocumentPath(file), file).toBe(true);
    }
    for (const file of ["a.png", "b.mdx.bak", "c.jsx", "d.tsx", "noext"]) {
      expect(DOC_EXT_RE.test(file), file).toBe(false);
      expect(isDocumentPath(file), file).toBe(false);
    }
  });

  it("支持带查询参数与锚点的文档链接", () => {
    expect(DOC_LINK_EXT_RE.test("./guide/intro.mdx#install")).toBe(true);
    expect(DOC_LINK_EXT_RE.test("./guide/intro.MDX?raw=1")).toBe(true);
    expect(isDocumentPath("./guide/intro.mdx#install")).toBe(true);
    expect(isDocumentPath("./guide/intro.png#top")).toBe(false);
  });

  it("正确识别 mdx 文件路径", () => {
    expect(isMdxPath("post.mdx")).toBe(true);
    expect(isMdxPath("/docs/intro.MDX")).toBe(true);
    expect(isMdxPath("./docs/intro.mdx#section")).toBe(true);
    expect(isMdxPath("./docs/intro.mdx?v=2")).toBe(true);
    expect(isMdxPath("post.md")).toBe(false);
    expect(isMdxPath("post.mdx.txt")).toBe(false);
    expect(isMdxPath(null)).toBe(false);
    expect(isMdxPath(undefined)).toBe(false);
    expect(isMdxPath("")).toBe(false);
  });

  it("剥离文档扩展名", () => {
    expect(stripDocumentExt("hello.mdx")).toBe("hello");
    expect(stripDocumentExt("hello.MDX")).toBe("hello");
    expect(stripDocumentExt("hello.md")).toBe("hello");
    expect(stripDocumentExt("hello.v1.markdown")).toBe("hello.v1");
    expect(stripDocumentExt("hello.png")).toBe("hello.png");
  });
});
