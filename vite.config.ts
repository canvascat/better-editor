import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, lazyPlugins } from "vite-plus";
import { VitePWA } from "vite-plugin-pwa";
import {
  displayName as APP_NAME,
  name as APP_ID,
  version as APP_VERSION,
  repository,
} from "./package.json";

const APP_REPO_URL = repository.url
  .trim()
  .replace(/^git\+/, "")
  .replace(/\.git$/i, "")
  .replace(/\/+$/, "");

const IS_DEV_DEPLOY = process.env.VITE_APP_ENV === "dev";
const MANIFEST_APP_NAME = IS_DEV_DEPLOY ? `${APP_NAME} (Dev)` : APP_NAME;

function resolveBase(): string {
  const raw = (process.env.VITE_BASE || process.env.BASE_PATH || "./").trim();
  if (!raw || raw === "." || raw === "./") return "./";
  if (/^https?:\/\//i.test(raw)) return raw.endsWith("/") ? raw : `${raw}/`;
  const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

/** index.html 与 public/boot.js 无法直接 import，这里把 package.json 的展示名和标识注入为 %APP_NAME% / %APP_ID% */
function injectAppName(): Plugin {
  return {
    name: "inject-app-name",
    transformIndexHtml: (html: string) =>
      html.replaceAll("%APP_NAME%", MANIFEST_APP_NAME).replaceAll("%APP_ID%", APP_ID),
  };
}

function emitDevHeaders(): Plugin {
  return {
    name: "emit-dev-headers",
    apply: "build",
    generateBundle() {
      if (!IS_DEV_DEPLOY) return;
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: "/*\n  X-Robots-Tag: noindex\n",
      });
    },
  };
}

function katexWoff2Only(): Plugin {
  return {
    name: "katex-woff2-only",
    enforce: "pre",
    transform(code: string, id: string) {
      // 只处理 KaTeX 自带的样式，避免改动项目里的其他字体声明
      if (!/[\\/]node_modules[\\/]katex[\\/].*\.css($|\?)/.test(id)) return null;
      // Chromium 桌面端均支持 woff2，删掉 woff 和 ttf 回退源减小离线缓存体积
      return {
        code: code.replace(
          /,\s*url\([^)]*?\.(?:woff|ttf)\)\s+format\(['"](?:woff|truetype)['"]\)/gi,
          "",
        ),
        map: null,
      };
    },
  };
}

export default defineConfig({
  define: {
    __APP_NAME__: JSON.stringify(APP_NAME),
    __APP_ID__: JSON.stringify(APP_ID),
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_REPO_URL__: JSON.stringify(APP_REPO_URL),
  },
  lint: {
    ignorePatterns: [".agents/**"],
    options: { typeAware: true, typeCheck: true },
  },
  staged: {
    "*.{ts,tsx,mts,js,mjs,cjs,css,json,html}": "vp check --fix --deny-warnings",
  },
  base: resolveBase(),
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  plugins: lazyPlugins(() => [
    react(),
    tailwindcss(),
    katexWoff2Only(),
    injectAppName(),
    emitDevHeaders(),
    VitePWA({
      disable: Boolean(process.env.VITEST),
      injectRegister: null,
      manifest: {
        name: MANIFEST_APP_NAME,
        short_name: MANIFEST_APP_NAME,
        description: "极轻极快的本地 Markdown 写作与发布台",
        id: "./",
        start_url: "./",
        scope: "./",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone"],
        background_color: "#fbfdff",
        theme_color: "#fbfdff",
        lang: "zh-CN",
        file_handlers: [
          {
            action: "./",
            accept: {
              "text/markdown": [".md", ".markdown", ".mdown"],
              "text/mdx": [".mdx"],
            },
          },
        ],
        launch_handler: {
          client_mode: ["focus-existing", "auto"],
        },
        icons: [
          {
            src: "icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "icons/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,woff2,webmanifest}"],
        cleanupOutdatedCaches: true,
      },
      devOptions: {
        enabled: process.env.VITE_PWA_DEV === "true",
      },
    }),
  ]),
  test: {
    environment: "jsdom",
    include: ["src/**/__tests__/*.test.{ts,tsx}"],
  },
  worker: {
    format: "es",
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "mermaid-core",
              test: /node_modules[/\\]@mermaid-js[/\\](?:core|shared|mermaid-base)[/\\]/,
              priority: 30,
            },
            {
              debugName: "mermaid-diagram",
              name: (id: string) => {
                const match = id
                  .replace(/\\/g, "/")
                  .match(/(?:^|\/)node_modules\/@mermaid-js\/diagram-([^/]+)\//);
                return match ? `mermaid-${match[1]}` : null;
              },
              priority: 25,
            },
          ],
        },
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules[/\\](?:react|react-dom|scheduler)[/\\]/,
              priority: 35,
            },
            {
              name: "ui",
              test: /node_modules[/\\](?:@radix-ui|lucide-react|class-variance-authority|cn|sonner)[/\\]/,
              priority: 32,
            },
            {
              name: "editor",
              test: /node_modules[/\\]@tiptap[/\\]/,
              priority: 30,
            },
            {
              name: "lowlight",
              test: /node_modules[/\\](?:lowlight|highlight\.js)[/\\]/,
              priority: 25,
            },
            {
              name: "katex",
              test: /node_modules[/\\]katex[/\\]/,
              priority: 25,
            },
            {
              name: "docx",
              test: /node_modules[/\\]docx[/\\]/,
              priority: 25,
            },
          ],
        },
      },
    },
  },
});
