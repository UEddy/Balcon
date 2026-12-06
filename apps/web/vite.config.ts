import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * main.tsx loads the app chunk (boot.tsx) with a dynamic import, so startup
 * runs as two short tasks. This adds a modulepreload link for that chunk, so
 * the browser fetches it alongside the entry instead of one round trip later.
 */
function preloadBoot(): Plugin {
  return {
    name: "balcon-preload-boot",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const boot = Object.values(ctx.bundle ?? {}).find(
          (c) => c.type === "chunk" && c.isDynamicEntry && c.facadeModuleId?.endsWith("/src/boot.tsx"),
        );
        if (!boot) throw new Error("boot chunk not found");
        return [{ tag: "link", attrs: { rel: "modulepreload", crossorigin: true, href: `/${boot.fileName}` }, injectTo: "head" }];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadBoot()],
});
