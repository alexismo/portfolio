// @ts-check
import fs from "node:fs";
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import { remarkReadingTime } from "./src/plugins/remark-reading-time.mjs";

const SKATE_WEBGPU_SUFFIX = "?skate-webgpu";

/**
 * Rewrites `three` imports inside `/skate`'s Three.js JSM helpers
 * (GLTFLoader, BufferGeometryUtils, SkeletonUtils) to `three/webgpu` when
 * imported with `?skate-webgpu`, so `/skate` ships a single Three.js bundle
 * while `/about` and `/dots` stay on plain `three`.
 */
function skateWebgpuJsmPlugin() {
  return {
    name: "skate-webgpu-jsm",
    enforce: "pre",
    async resolveId(source, importer) {
      if (source.endsWith(SKATE_WEBGPU_SUFFIX)) {
        const clean = source.slice(0, -SKATE_WEBGPU_SUFFIX.length);
        const resolved = await this.resolve(clean, importer, { skipSelf: true });
        if (resolved) {
          return `${resolved.id.split("?")[0]}${SKATE_WEBGPU_SUFFIX}`;
        }
      }
      if (importer && importer.endsWith(SKATE_WEBGPU_SUFFIX)) {
        if (source === "three") {
          return this.resolve("three/webgpu", importer, { skipSelf: true });
        }
        if (source.startsWith(".")) {
          const cleanImporter = importer.slice(0, -SKATE_WEBGPU_SUFFIX.length);
          const resolved = await this.resolve(source, cleanImporter, { skipSelf: true });
          if (resolved) {
            return `${resolved.id.split("?")[0]}${SKATE_WEBGPU_SUFFIX}`;
          }
        }
      }
      return null;
    },
    load(id) {
      if (!id.endsWith(SKATE_WEBGPU_SUFFIX)) return null;
      const filePath = id.slice(0, -SKATE_WEBGPU_SUFFIX.length);
      const code = fs.readFileSync(filePath, "utf8");
      return code.replace(/from\s*(['"])three\1/g, 'from "three/webgpu"');
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site: "https://alexismorin.com",
  vite: {
    /* server: {
      allowedHosts: [".ngrok-free.app"],
    }, */
    plugins: [skateWebgpuJsmPlugin()],
    build: { cssMinify: 'esbuild' }, // https://github.com/withastro/astro/issues/17940
    ssr: { external: ["@resvg/resvg-js"] },
    optimizeDeps: { exclude: ["@resvg/resvg-js"] },
  },
  integrations: [mdx(), sitemap()],
  markdown: {
    processor: unified({ remarkPlugins: [remarkReadingTime] }),
    shikiConfig: {
      themes: { light: "github-light", dark: "github-dark-dimmed" },
      defaultColor: false,
      wrap: true,
      transformers: [
        {
          name: "ascii-art",
          pre(node) {
            const meta = this.options.meta?.__raw ?? "";
            if (meta.includes("ascii")) {
              this.addClassToHast(node, "ascii-art");
            }
          },
        },
      ],
    },
  },
});
