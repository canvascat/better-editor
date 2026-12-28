export const MATH_PLACEHOLDER = "\u0000";

export interface MathSnippet {
  id: string;
  label: string;
  ariaLabel: string;
  template: string;
}

/** 常用 LaTeX 快捷输入；模板中的占位符会在插入后自动选中。 */
const SYMBOL_SNIPPETS = [
  ["×", "times"],
  ["·", "cdot"],
  ["÷", "div"],
  ["±", "pm"],
  ["∑", "sum"],
  ["∫", "int"],
  ["≤", "le"],
  ["≥", "ge"],
  ["≠", "ne"],
  ["≈", "approx"],
  ["∈", "in"],
  ["∉", "notin"],
  ["⊂", "subset"],
  ["⊆", "subseteq"],
  ["→", "to"],
  ["←", "leftarrow"],
  ["↔", "leftrightarrow"],
  ["⇒", "Rightarrow"],
  ["⇔", "Leftrightarrow"],
  ["∀", "forall"],
  ["∃", "exists"],
  ["∞", "infty"],
  ["∂", "partial"],
  ["∇", "nabla"],
  ["∪", "cup"],
  ["∩", "cap"],
  ["α", "alpha"],
  ["β", "beta"],
  ["γ", "gamma"],
  ["δ", "delta"],
  ["ε", "epsilon"],
  ["θ", "theta"],
  ["λ", "lambda"],
  ["μ", "mu"],
  ["π", "pi"],
  ["ρ", "rho"],
  ["σ", "sigma"],
  ["φ", "phi"],
  ["ω", "omega"],
  ["Δ", "Delta"],
  ["Ω", "Omega"],
] as const;

export const MATH_SNIPPETS: readonly MathSnippet[] = [
  {
    id: "fraction",
    label: "a/b",
    ariaLabel: "插入分数",
    template: `\\frac{${MATH_PLACEHOLDER}}{${MATH_PLACEHOLDER}}`,
  },
  {
    id: "sqrt",
    label: "√",
    ariaLabel: "插入平方根",
    template: `\\sqrt{${MATH_PLACEHOLDER}}`,
  },
  {
    id: "superscript",
    label: "x²",
    ariaLabel: "插入上标",
    template: `^{${MATH_PLACEHOLDER}}`,
  },
  {
    id: "subscript",
    label: "xₙ",
    ariaLabel: "插入下标",
    template: `_{${MATH_PLACEHOLDER}}`,
  },
  ...SYMBOL_SNIPPETS.map(([label, command]) => ({
    id: command,
    label,
    ariaLabel: `插入 ${label} 符号`,
    template: `\\${command}`,
  })),
];

const EXPANDABLE_COMMANDS: Readonly<Record<string, string>> = {
  dfrac: `\\dfrac{${MATH_PLACEHOLDER}}{${MATH_PLACEHOLDER}}`,
  tfrac: `\\tfrac{${MATH_PLACEHOLDER}}{${MATH_PLACEHOLDER}}`,
  binom: `\\binom{${MATH_PLACEHOLDER}}{${MATH_PLACEHOLDER}}`,
  overset: `\\overset{${MATH_PLACEHOLDER}}{${MATH_PLACEHOLDER}}`,
  underset: `\\underset{${MATH_PLACEHOLDER}}{${MATH_PLACEHOLDER}}`,
  vec: `\\vec{${MATH_PLACEHOLDER}}`,
  hat: `\\hat{${MATH_PLACEHOLDER}}`,
  widehat: `\\widehat{${MATH_PLACEHOLDER}}`,
  bar: `\\bar{${MATH_PLACEHOLDER}}`,
  tilde: `\\tilde{${MATH_PLACEHOLDER}}`,
  widetilde: `\\widetilde{${MATH_PLACEHOLDER}}`,
  dot: `\\dot{${MATH_PLACEHOLDER}}`,
  ddot: `\\ddot{${MATH_PLACEHOLDER}}`,
  overline: `\\overline{${MATH_PLACEHOLDER}}`,
  underline: `\\underline{${MATH_PLACEHOLDER}}`,
  overbrace: `\\overbrace{${MATH_PLACEHOLDER}}`,
  underbrace: `\\underbrace{${MATH_PLACEHOLDER}}`,
  text: `\\text{${MATH_PLACEHOLDER}}`,
  textbf: `\\textbf{${MATH_PLACEHOLDER}}`,
  textit: `\\textit{${MATH_PLACEHOLDER}}`,
  mathrm: `\\mathrm{${MATH_PLACEHOLDER}}`,
  mathbf: `\\mathbf{${MATH_PLACEHOLDER}}`,
  mathit: `\\mathit{${MATH_PLACEHOLDER}}`,
  mathbb: `\\mathbb{${MATH_PLACEHOLDER}}`,
  mathcal: `\\mathcal{${MATH_PLACEHOLDER}}`,
  mathfrak: `\\mathfrak{${MATH_PLACEHOLDER}}`,
  mathsf: `\\mathsf{${MATH_PLACEHOLDER}}`,
  mathtt: `\\mathtt{${MATH_PLACEHOLDER}}`,
  operatorname: `\\operatorname{${MATH_PLACEHOLDER}}`,
  boxed: `\\boxed{${MATH_PLACEHOLDER}}`,
  cancel: `\\cancel{${MATH_PLACEHOLDER}}`,
  phantom: `\\phantom{${MATH_PLACEHOLDER}}`,
};

export interface MathSnippetEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** 将快捷模板插入文本；有选中文字时填入第一个占位，双占位移到第二个占位，单占位移到闭合括号后。 */
export function applyMathSnippet(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  snippet: MathSnippet,
): MathSnippetEdit {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end);
  const parts = snippet.template.split(MATH_PLACEHOLDER);
  let rendered = parts
    .map((part, index) =>
      index < parts.length - 1 ? `${part}${index === 0 ? selected : ""}` : part,
    )
    .join("");
  if (
    parts.length === 1 &&
    /^\\[A-Za-z]+$/.test(rendered) &&
    (end === value.length || /^[A-Za-z]/.test(value.slice(end)))
  ) {
    rendered += " ";
  }
  const next =
    parts.length > 1
      ? selected
        ? parts.length > 2
          ? parts[0].length + selected.length + parts[1].length
          : rendered.length
        : parts[0].length
      : rendered.length;
  return {
    value: value.slice(0, start) + rendered + value.slice(end),
    selectionStart: start + next,
    selectionEnd: start + next,
  };
}

export function findMathSnippet(command: string): MathSnippet | undefined {
  const existing = MATH_SNIPPETS.find(
    (snippet) =>
      snippet.template === `\\${command}` || snippet.template.startsWith(`\\${command}{`),
  );
  if (existing) return existing;
  const template = Object.hasOwn(EXPANDABLE_COMMANDS, command)
    ? EXPANDABLE_COMMANDS[command]
    : undefined;
  if (!template) return undefined;
  return {
    id: command,
    label: `\\${command}`,
    ariaLabel: `插入 \\${command}`,
    template,
  };
}
