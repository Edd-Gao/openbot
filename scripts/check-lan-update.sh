#!/bin/bash
set -euo pipefail
export RESOURCES="$1" CHANNEL="$2" ARTIFACT="$3"
bun - <<'JS'
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { parse } from "yaml";
import { readArchivedFile } from "./scripts/packaged-archive";

const { RESOURCES, CHANNEL, ARTIFACT, VERSION, BUILD_SOURCE_SHA } = process.env;
const metadata = JSON.parse(await readArchivedFile(RESOURCES + "/app.asar", "package.json"));
assert.equal(metadata.buildSourceSha, BUILD_SOURCE_SHA);
assert.equal(metadata.version, VERSION);
const config = parse(await Bun.file(RESOURCES + "/app-update.yml").text());
assert.equal(config.provider, "github");
assert.equal(config.owner, "Edd-Gao");
assert.equal(config.repo, "openbot");
assert.equal(config.host ?? "github.com", "github.com");
assert.equal(config.channel ?? "latest", "latest");
assert(!config.private);
const manifest = parse(await Bun.file("dist/latest-" + CHANNEL + ".yml").text());
assert.equal(manifest.version, VERSION);
assert.equal(manifest.path, ARTIFACT);
const files = new Set([ARTIFACT]);
if (CHANNEL === "mac") files.add(ARTIFACT.replace(/\.zip$/, ".dmg"));
for (const file of manifest.files) {
  assert(files.delete(file.url));
  const path = "dist/" + file.url;
  assert.equal(file.size, (await stat(path)).size);
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  assert.equal(file.sha512, hash.digest("base64"));
  if (file.url === ARTIFACT) assert.equal(manifest.sha512, file.sha512);
}
assert(!files.has(ARTIFACT));
JS
