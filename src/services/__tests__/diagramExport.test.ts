import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge } from "../bridge";
import { diagramFileName, exportDiagramSvg, saveDiagramFile } from "../diagramExport";
import type { DiagramFrame } from "../mermaid";
import { safeDiagramColor } from "../mermaidPng";

const SAMPLE_FRAME: DiagramFrame = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -5 120 60"><rect width="10" height="10"/></svg>',
  width: 120,
  height: 60,
  diagramType: "flowchart",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("safeDiagramColor", () => {
  it("accepts valid hex/rgb/rgba colors and rejects unsafe strings", () => {
    expect(safeDiagramColor("#fff")).toBe("#fff");
    expect(safeDiagramColor("#1e293b")).toBe("#1e293b");
    expect(safeDiagramColor("rgb(20, 30, 40)")).toBe("rgb(20, 30, 40)");
    expect(safeDiagramColor("rgba(20, 30, 40, 0.5)")).toBe("rgba(20, 30, 40, 0.5)");
    expect(safeDiagramColor("red; background:url(x)")).toBeUndefined();
    expect(safeDiagramColor("url(javascript:alert(1))")).toBeUndefined();
    expect(safeDiagramColor(123)).toBeUndefined();
  });
});

describe("diagramFileName", () => {
  it("sanitizes paths, illegal chars, duplicate extensions, and Windows reserved names", () => {
    expect(diagramFileName("svg")).toBe("mermaid-diagram.svg");
    expect(diagramFileName("png", "/docs/架构图.md")).toBe("架构图.png");
    expect(diagramFileName("svg", "diagram.svg.png")).toBe("diagram.svg");
    expect(diagramFileName("png", "a:b*c?d")).toBe("abcd.png");
    expect(diagramFileName("svg", "CON .svg")).toBe("_CON.svg");
    expect(diagramFileName("png", "COM¹.note.md")).toBe("_COM¹.note.png");
  });
});

describe("exportDiagramSvg", () => {
  it("adds XML declaration, xmlns if missing, and background rect matching viewBox", () => {
    const bare: DiagramFrame = {
      svg: '<svg viewBox="-10 -5 120 60"><path d="M0 0"/></svg>',
      width: 120,
      height: 60,
      diagramType: "flowchart",
    };
    const bytes = exportDiagramSvg(bare, "#112233");
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = doc.documentElement;
    expect(root.getAttribute("xmlns")).toBe("http://www.w3.org/2000/svg");
    const rect = root.firstElementChild!;
    expect(rect.localName).toBe("rect");
    expect(rect.getAttribute("x")).toBe("-10");
    expect(rect.getAttribute("y")).toBe("-5");
    expect(rect.getAttribute("width")).toBe("120");
    expect(rect.getAttribute("height")).toBe("60");
    expect(rect.getAttribute("fill")).toBe("#112233");
  });

  it("ignores unsafe background color and rejects invalid SVG", () => {
    const text = new TextDecoder().decode(exportDiagramSvg(SAMPLE_FRAME, "expression(x)"));
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    expect(doc.documentElement.firstElementChild?.getAttribute("fill")).toBeNull();
    expect(() => exportDiagramSvg({ ...SAMPLE_FRAME, svg: "<div/>" })).toThrow("图表内容无法导出");
  });
});

describe("saveDiagramFile", () => {
  it("saves SVG via bridge.exportBinaryFile and returns saved/cancelled", async () => {
    const spy = vi.spyOn(bridge, "exportBinaryFile").mockResolvedValueOnce(true);
    expect(await saveDiagramFile("svg", SAMPLE_FRAME, "#ffffff", "流程图.md")).toBe("saved");
    expect(spy).toHaveBeenCalledTimes(1);
    const [fileName, bytes, opts] = spy.mock.calls[0];
    expect(fileName).toBe("流程图.svg");
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect(new TextDecoder().decode(bytes)).toContain("#ffffff");
    expect(opts).toEqual(
      expect.objectContaining({
        mime: "image/svg+xml",
        extensions: ["svg"],
      }),
    );

    spy.mockResolvedValueOnce(false);
    expect(await saveDiagramFile("svg", SAMPLE_FRAME, "#ffffff", "流程图")).toBe("cancelled");
  });
});
