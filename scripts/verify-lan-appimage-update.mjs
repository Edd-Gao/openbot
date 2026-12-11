import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { parse } from "yaml";

const [configPath, manifestPath, imagePath, expectedVersion] = process.argv.slice(2);
assert(configPath && manifestPath && imagePath && expectedVersion, "Pass config, manifest, AppImage, and version");

const config = parse(await readFile(configPath, "utf8"));
assert.equal(config.provider, "github", "Expected the GitHub update provider");
assert.equal(config.owner, "Edd-Gao", "Expected the fork owner");
assert.equal(config.repo, "openbot", "Expected the fork repository");
assert.equal(config.host ?? "github.com", "github.com", "Expected public GitHub");
assert.equal(config.channel ?? "latest", "latest", "Expected the stable update channel");
assert(config.private !== true, "Expected public update assets");

const manifest = parse(await readFile(manifestPath, "utf8"));
assert.equal(manifest.version, expectedVersion, "Update version must match the build");
assert.equal(manifest.path, basename(imagePath), "Update path must name the AppImage");
assert.equal(manifest.files?.length, 1, "Expected one update file");
const file = manifest.files[0];
assert.equal(file.url, basename(imagePath), "Update URL must name the release asset");
assert.equal(file.size, (await stat(imagePath)).size, "Expected the exact AppImage size");

const hash = createHash("sha512");
for await (const chunk of createReadStream(imagePath)) hash.update(chunk);
const sha512 = hash.digest("base64");
assert.equal(file.sha512, sha512, "AppImage checksum mismatch");
assert.equal(manifest.sha512, sha512, "Update manifest checksum mismatch");
console.log("Verified fork update metadata and AppImage checksum.");
