import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createBlueEditor } from "@/editor/createEditor";
import { resetI18nForTests, setLocale } from "@/i18n";
import { formatImageFallback } from "@/ui/imageFallback";
import { createImmersivePeek } from "@/ui/immersivePeek";
import { getWelcomeDocs, getWelcomeMdDoc, getWelcomeMdxDoc } from "@/ui/welcome";

function createEditorFixture(markdown: string) {
  const host = document.createElement("div");
  const scroll = document.createElement("div");
  const slashMenuEl = document.createElement("div");
  const tableBarEl = document.createElement("div");
  const bubbleBarEl = document.createElement("div");
  slashMenuEl.className = "hidden";
  tableBarEl.className = "hidden";
  bubbleBarEl.className = "hidden";
  scroll.append(host);
  document.body.append(scroll, slashMenuEl, tableBarEl, bubbleBarEl);

  const blueEd = createBlueEditor({
    element: host,
    scrollContainer: scroll,
    slashMenuEl,
    tableBarEl,
    bubbleBarEl,
    getDocPath: () => "/Welcome/Welcome.md",
    isTypewriter: () => false,
    isFocusMode: () => false,
    onChange: vi.fn(),
    onSelectionChange: vi.fn(),
    onOpenCard: vi.fn(),
    onOpenLink: vi.fn(),
    onToast: vi.fn(),
  });
  blueEd.setMarkdown(markdown);

  return {
    blueEd,
    host,
    slashMenuEl,
    tableBarEl,
    bubbleBarEl,
    cleanup() {
      blueEd.destroy();
      scroll.remove();
      slashMenuEl.remove();
      tableBarEl.remove();
      bubbleBarEl.remove();
    },
  };
}

afterEach(() => {
  resetI18nForTests();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("Phase 3 editor, peek, fallback, and welcome docs i18n", () => {
  it("hot-switches Callout labels, code copy button, table bar, and bubble bar", async () => {
    const fx = createEditorFixture(
      "> [!TIP]\n> Tip text\n\n> [!CAUTION]\n> Caution text\n\n```ts\nconst x = 1;\n```\n\n| A |\n| --- |\n| 1 |\n",
    );
    try {
      const heads = () =>
        Array.from(fx.host.querySelectorAll<HTMLElement>(".callout-head")).map(
          (el) => el.textContent,
        );
      expect(heads()).toEqual(["提示", "警示"]);
      expect(fx.host.querySelector(".code-copy-btn")?.getAttribute("aria-label")).toBe("复制代码");
      expect(fx.tableBarEl.textContent).toContain("+上行");
      expect(fx.tableBarEl.textContent).toContain("删表");
      expect(fx.bubbleBarEl.textContent).toContain("金句卡");

      await setLocale("en-US");

      expect(heads()).toEqual(["Tip", "Caution"]);
      expect(fx.host.querySelector(".code-copy-btn")?.getAttribute("aria-label")).toBe("Copy code");
      expect(fx.host.querySelector<HTMLInputElement>(".code-lang-search")?.placeholder).toBe(
        "Search language…",
      );
      expect(fx.tableBarEl.textContent).toContain("+Row above");
      expect(fx.tableBarEl.textContent).toContain("Delete table");
      expect(fx.bubbleBarEl.textContent).toContain("Quote card");

      // Trigger delete confirmation in English
      const delBtn = Array.from(fx.tableBarEl.querySelectorAll("button")).find(
        (b) => b.textContent === "Delete table",
      );
      expect(delBtn).toBeDefined();
      const firstCell = fx.host.querySelector("td, th");
      expect(firstCell).not.toBeNull();
      fx.blueEd.editor.commands.focus();
      const tablePos = fx.blueEd.editor.view.posAtDOM(firstCell!, 0);
      fx.blueEd.editor.commands.setTextSelection(tablePos);
      delBtn!.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true }));
      expect(fx.tableBarEl.textContent).toContain("Confirm delete?");
    } finally {
      fx.cleanup();
    }
  });

  it("localizes slash menu in en-US while keeping bilingual search", async () => {
    await setLocale("en-US");
    const fx = createEditorFixture("");
    try {
      vi.spyOn(fx.blueEd.editor.view, "coordsAtPos").mockReturnValue({
        left: 100,
        right: 100,
        top: 100,
        bottom: 120,
      });
      fx.blueEd.editor.commands.insertContent("/");
      expect(fx.slashMenuEl.classList.contains("hidden")).toBe(false);
      expect(fx.slashMenuEl.textContent).toContain("Heading 1");
      expect(fx.slashMenuEl.textContent).toContain("Code block");
      expect(fx.slashMenuEl.textContent).toContain("Table");
      expect(fx.slashMenuEl.textContent).toContain("Callout");

      fx.blueEd.editor.commands.insertContent("表格");
      expect(fx.slashMenuEl.classList.contains("hidden")).toBe(false);
      expect(fx.slashMenuEl.textContent).toContain("Table");
    } finally {
      fx.cleanup();
    }
  });

  it("localizes immersive peek outline titles and image fallback messages", async () => {
    await setLocale("en-US");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const peek = createImmersivePeek({
      container: host,
      getMarkdown: () => "",
      onJump: vi.fn(),
    });
    peek.openQuickMenu();
    expect(host.querySelector(".peek-title")?.textContent).toBe("Jump to paragraph");
    expect(host.querySelector(".peek-list")?.textContent).toBe("No headings yet");
    peek.destroy();

    const peekHeadings = createImmersivePeek({
      container: host,
      getMarkdown: () => "# Intro\n\n## Details",
      onJump: vi.fn(),
    });
    peekHeadings.openQuickMenu();
    expect(host.querySelector(".peek-title")?.textContent).toBe("Outline");
    peekHeadings.destroy();

    const fallback = formatImageFallback("standalone", "./a.png");
    expect(fallback.title).toBe("Local images unavailable in single-file mode");
    expect(fallback.detail).toContain("./a.png");
  });

  it("loads 5 English built-in welcome docs with templates rendered", () => {
    const docs = getWelcomeDocs("en-US");
    expect(docs).toHaveLength(5);
    expect(docs.map((d) => d.relPath)).toContain("Changelog.md");
    for (const doc of docs) {
      expect(doc.content.length).toBeGreaterThan(100);
      expect(doc.content).not.toContain("{{APP_NAME}}");
      expect(doc.content).not.toContain("{{PROJECT_REPO_URL}}");
    }
    expect(getWelcomeDocs("zh-CN").map((d) => d.relPath)).toContain("更新日志.md");
    expect(getWelcomeMdDoc("en-US").title).toBe("Welcome.md");
    expect(getWelcomeMdxDoc("en-US").title).toBe("MDX Showcase.mdx");
    expect(getWelcomeMdDoc("zh-CN").title).toBe("欢迎体验.md");
  });
});
