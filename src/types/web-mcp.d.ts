// WebMCP（Web Model Context Protocol）浏览器原生实验性 API 类型声明

interface ModelContextToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

interface ModelContextContentItem {
  type: "text";
  text: string;
}

interface ModelContextToolResult {
  content: ModelContextContentItem[];
  isError?: boolean;
}

interface ModelContextClient {
  requestUserInteraction?<T>(callback: () => Promise<T> | T): Promise<T>;
}

interface ModelContextTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: ModelContextToolAnnotations;
  execute: (input: Record<string, unknown>, client?: ModelContextClient) => unknown;
}

interface ModelContextRegisterOptions {
  signal?: AbortSignal;
}

interface ModelContext {
  registerTool(tool: ModelContextTool, options?: ModelContextRegisterOptions): void | Promise<void>;
  unregisterTool?(name: string): void | Promise<void>;
}

interface Document {
  readonly modelContext?: ModelContext;
}

interface Navigator {
  readonly modelContext?: ModelContext;
}
