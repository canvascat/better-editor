import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "better-editor-dev",
    compatibilityDate: "2026-12-28",
    workersDev: true,
    assets: {
      notFoundHandling: "single-page-application",
    },
  },
});
