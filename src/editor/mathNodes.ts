import { Node, mergeAttributes, nodeInputRule } from "@tiptap/core";
import { mathNodeView } from "./mathView";

type MathOptions = { onEditChange?: () => void };

/** 行内数学公式：$E=mc^2$ 所见即所得，点击原地编辑 */
export const MathInline = Node.create<MathOptions>({
  addOptions: () => ({}),
  name: "mathInline",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      delim: {
        default: null,
        parseHTML: (el) => (el.dataset.delim === "paren" ? "paren" : null),
        renderHTML: (attrs) => (attrs.delim === "paren" ? { "data-delim": "paren" } : {}),
      },
      latex: {
        default: "E = mc^2",
        parseHTML: (el) => el.getAttribute("data-latex") || el.textContent || "",
        renderHTML: (attrs) => ({ "data-type": "math-inline", "data-latex": attrs.latex }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="math-inline"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "math-inline" })];
  },

  addInputRules() {
    return [
      nodeInputRule({
        find: /(?<!\$)\$([^$\n]+)\$$/,
        type: this.type,
        getAttributes: (m) => ({ latex: m[1].trim() }),
      }),
    ];
  },

  addNodeView() {
    return mathNodeView(false, this.options.onEditChange);
  },
});

/** 块级数学公式：$$...$$ 所见即所得，点击原地编辑 */
export const MathBlock = Node.create<MathOptions>({
  addOptions: () => ({}),
  name: "mathBlock",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      delim: {
        default: null,
        parseHTML: (el) => (el.dataset.delim === "bracket" ? "bracket" : null),
        renderHTML: (attrs) => (attrs.delim === "bracket" ? { "data-delim": "bracket" } : {}),
      },
      latex: {
        default: "\\int_{-\\infty}^{+\\infty} e^{-x^2} dx = \\sqrt{\\pi}",
        parseHTML: (el) => el.getAttribute("data-latex") || el.textContent || "",
        renderHTML: (attrs) => ({ "data-type": "math-block", "data-latex": attrs.latex }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { class: "math-block" })];
  },

  addNodeView() {
    return mathNodeView(true, this.options.onEditChange);
  },
});
