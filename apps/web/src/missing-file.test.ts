import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isMissingFile } from "./farmer/console/missing-file.ts";

test("a screen whose script or style is gone is told as a missing file, not as a fault of the screen", () => {
  for (const said of [
    "Failed to fetch dynamically imported module: https://farm.example/assets/Climate-C1a2b3c4.js",
    "error loading dynamically imported module: https://farm.example/assets/Climate-C1a2b3c4.js",
    "Importing a module script failed.",
    "Unable to preload CSS for /smartfarm-adaptive-rag/assets/Climate-C1a2b3c4.css",
  ]) assert.ok(isMissingFile(new Error(said)), said);
  assert.equal(isMissingFile(new TypeError("Cannot read properties of null (reading 'toFixed')")), false);
  assert.equal(isMissingFile("Unable to preload CSS"), false);
});

test("the server keeps every built file whose name carries a hash, and nothing else", () => {
  const conf = readFileSync(new URL("../nginx.conf", import.meta.url), "utf8");
  const kept = new RegExp(conf.match(/location ~ "(\^\/assets\/[^"]+)"/)![1]);
  for (const name of ["index-D4kP_x1z.js", "Library-CvN4xRMg2.js", "pdf.worker.min-Dswkl-cV.mjs", "Climate-C1a2b3c4.css", "PretendardVariable-9wq_Yd3a.woff2"]) assert.match(`/assets/${name}`, kept);
  assert.match(conf, /include \/etc\/nginx\/mime\.types;\s+types \{ text\/javascript mjs; \}/, "a types block alone would put away the whole list");
  assert.match(conf, /gzip_types [^;]*text\/javascript/);
  for (const path of ["/index.html", "/assets/logo.js", "/assets/a/index-D4kP_x1z.js", "/demo-data/manifest.json"]) assert.doesNotMatch(path, kept);
});
