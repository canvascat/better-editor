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

export interface MathSnippetEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** 将快捷模板插入文本；有选中文字时填入第一个占位，光标移到下一个占位。 */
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
      ? selected && parts.length > 2
        ? parts[0].length + selected.length + parts[1].length
        : parts[0].length
      : rendered.length;
  return {
    value: value.slice(0, start) + rendered + value.slice(end),
    selectionStart: start + next,
    selectionEnd: start + next,
  };
}

export function findMathSnippet(command: string): MathSnippet | undefined {
  return MATH_SNIPPETS.find(
    (snippet) =>
      snippet.template === `\\${command}` || snippet.template.startsWith(`\\${command}{`),
  );
}
