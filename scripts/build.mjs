import { build } from "esbuild";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const outfile = path.join(root, "dist", "session-insights.js");

await build({
  entryPoints: [path.join(root, "src", "index.ts")],
  outfile,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2019"],
  charset: "utf8",
  legalComments: "none",
  minify: false,
  sourcemap: false,
  banner: {
    js: `/* Session Insights v${pkg.version} | MIT | https://github.com/watispro1/moo-session-insights */`,
  },
});

const bytes = statSync(outfile).size;
console.log(`Built ${path.relative(root, outfile)} (${(bytes / 1024).toFixed(1)} KB)`);
