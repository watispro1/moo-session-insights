import { build } from "esbuild";
import { rm, readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const outdir = path.join(root, ".test-build");

await rm(outdir, { recursive: true, force: true });

await build({
  entryPoints: [
    path.join(root, "test", "decoder.test.ts"),
    path.join(root, "test", "session-store.test.ts"),
    path.join(root, "test", "state.test.ts"),
    path.join(root, "test", "ui-support.test.ts"),
  ],
  outdir,
  bundle: true,
  format: "esm",
  platform: "node",
  target: ["node20"],
  external: ["@msgpack/msgpack", "node:test", "node:assert/strict", "node:fs"],
  outExtension: { ".js": ".mjs" },
  sourcemap: false,
  legalComments: "none",
});

const files = (await readdir(outdir))
  .filter((name) => name.endsWith(".test.mjs"))
  .map((name) => path.join(outdir, name));

if (files.length === 0) {
  console.error("No test bundles were produced.");
  process.exit(1);
}

const child = spawn(process.execPath, ["--test", ...files], {
  stdio: "inherit",
  cwd: root,
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Test runner exited with signal ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
