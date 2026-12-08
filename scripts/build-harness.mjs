import { build } from "esbuild";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const outfile = path.join(root, "test", "harness", "harness.bundle.js");

await build({
  entryPoints: [path.join(root, "test", "harness", "harness.ts")],
  outfile,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2019"],
  legalComments: "none",
  sourcemap: false,
});

console.log(`Built ${path.relative(root, outfile)}`);
