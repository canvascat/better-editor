import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin, lazyPlugins } from 'vite-plus';
import { VitePWA } from 'vite-plugin-pwa';

function resolveBase(): string {
  const raw = (process.env.VITE_BASE || process.env.BASE_PATH || './').trim();
  if (!raw || raw === '.' || raw === './') return './';
  if (/^https?:\/\//i.test(raw)) return raw.endsWith('/') ? raw : `${raw}/`;
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function katexWoff2Only(): Plugin {
  return {
    name: 'katex-woff2-only',
    enforce: 'pre',
    transform(code: string, id: string) {
      // 只处理 KaTeX 自带的样式，避免改动项目里的其他字体声明
      if (!/[\\/]node_modules[\\/]katex[\\/].*\.css($|\?)/.test(id)) return null;
      // Chromium 桌面端均支持 woff2，删掉 woff 和 ttf 回退源减小离线缓存体积
      return {
        code: code.replace(
          /,\s*url\([^)]*?\.(?:woff|ttf)\)\s+format\(['"](?:woff|truetype)['"]\)/gi,
          ''
        ),
        map: null,
      };
    },
  };
}

const isTest = Boolean(process.env.VITEST);

export default defineConfig({
  fmt: {
    singleQuote: true,
    semi: true,
    tabWidth: 2,
    printWidth: 100,
    trailingComma: 'es5',
    ignorePatterns: ['dist/**', 'pnpm-lock.yaml', 'CHANGELOG.md'],
  },
  lint: {
    ignorePatterns: ['dist/**', 'website/**'],
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      'typescript/no-useless-default-assignment': 'off',
    },
    options: { typeAware: true, typeCheck: true },
  },
  staged: {
    '*.{ts,tsx,mts,js,mjs,cjs,css,json,html}': 'vp check --fix',
  },
  base: resolveBase(),
  clearScreen: false,
  resolve: isTest
    ? {
        alias: {
          'virtual:pwa-register': fileURLToPath(
            new URL('./src/services/__tests__/pwaRegisterStub.ts', import.meta.url)
          ),
        },
      }
    : undefined,
  plugins: lazyPlugins(() =>
    isTest
      ? [katexWoff2Only()]
      : [
          katexWoff2Only(),
          VitePWA({
            registerType: 'prompt',
            injectRegister: null,
            includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg'],
            manifest: {
              name: 'Blue Editor',
              short_name: 'Blue Editor',
              description: '极轻极快的本地 Markdown 写作与发布台',
              id: './',
              start_url: './',
              scope: './',
              display: 'standalone',
              background_color: '#fbfdff',
              theme_color: '#fbfdff',
              lang: 'zh-CN',
              icons: [
                {
                  src: 'icons/icon-192.png',
                  sizes: '192x192',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: 'icons/icon-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: 'icons/icon-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'maskable',
                },
                {
                  src: 'icons/icon.svg',
                  sizes: 'any',
                  type: 'image/svg+xml',
                  purpose: 'any',
                },
              ],
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,png,svg,woff2,webmanifest}'],
              cleanupOutdatedCaches: true,
              navigateFallback: 'index.html',
              maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
            },
            devOptions: {
              enabled: process.env.VITE_PWA_DEV === 'true',
            },
          }),
        ]
  ),
  test: {
    environment: 'jsdom',
    include: ['src/**/__tests__/*.test.ts'],
  },
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    minify: true,
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'editor',
              test: /node_modules[/\\]@tiptap[/\\]/,
              priority: 30,
            },
            {
              name: 'lowlight',
              test: /node_modules[/\\](?:lowlight|highlight\.js)[/\\]/,
              priority: 25,
            },
            {
              name: 'katex',
              test: /node_modules[/\\]katex[/\\]/,
              priority: 25,
            },
            {
              name: 'docx',
              test: /node_modules[/\\]docx[/\\]/,
              priority: 25,
            },
          ],
        },
      },
    },
  },
});
