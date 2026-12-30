import { execFileSync, spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger } from "@openbot/logging";
import koffi from "koffi";
import {
  macWebRtcSleepBlock,
  preventMacAppNap,
  WEBRTC_SLEEP_BLOCK_NAME,
  WEBRTC_SLEEP_BLOCK_TYPE,
} from "../src/main/mac-webrtc-sleep-block";
import {
  assertAbsent,
  assertNoVoiceModels,
  exitsWithin,
  expectEqual,
  verifyFuses,
  verifyLaunch,
} from "./package-launch-check";
import { verifyMainCodeFolder, verifyPackagedLibraries } from "./packaged-archive";

const logger = createOpenBotLogger("verify-macos-package");

const EXPECTED_MACOS_ICON_FILES = [
  "icon_16x16.png",
  "icon_16x16@2x.png",
  "icon_32x32.png",
  "icon_32x32@2x.png",
  "icon_128x128.png",
  "icon_128x128@2x.png",
  "icon_256x256.png",
  "icon_256x256@2x.png",
  "icon_512x512.png",
  "icon_512x512@2x.png",
] as const;

const architecture = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "x64" : null;
if (!architecture) throw new Error(`OpenBot does not ship for macOS ${process.arch}.`);
const machOArchitecture = architecture === "arm64" ? "arm64" : "x86_64";
const appPath = resolve(
  process.argv[2] ?? (architecture === "arm64" ? "dist/mac-arm64/OpenBot.app" : "dist/mac/OpenBot.app"),
);
const contentsPath = resolve(appPath, "Contents");
const executablePath = resolve(contentsPath, "MacOS/OpenBot");
const resourcesPath = resolve(contentsPath, "Resources");
const packagedIconPath = resolve(resourcesPath, "icon.icns");
const sourceIconPath = resolve("build/icon-production.icns");
const packagedIconCatalogPath = resolve(resourcesPath, "Assets.car");
const sourceIconCatalogPath = resolve("build/macos/Assets.car");
const plistPath = resolve(contentsPath, "Info.plist");
const voiceRuntimePath = resolve(resourcesPath, "voice/runtime");
const voiceRuntimeLibraries = ["sherpa-onnx.node", "libsherpa-onnx-c-api.dylib", "libonnxruntime.dylib"];
const voiceSessionSettingsPath = resolve(voiceRuntimePath, "no-arena.cfg");
const remoteRuntimePath = resolve(resourcesPath, "remote-desktop-runtime/darwin", architecture);
const cuaDriverPath = resolve(resourcesPath, "cua-driver/darwin", architecture);
const cuaDriverApp = resolve(cuaDriverPath, "CuaDriver.app");
const cuaDriverExecutable = resolve(cuaDriverApp, "Contents/MacOS/cua-driver");
const databaseHostPath = resolve(resourcesPath, "app.asar.unpacked/out/main/agent-database-host.js");
const voiceHostPath = resolve(resourcesPath, "app.asar.unpacked/out/main/voice-transcription-host.js");
const speechHostPath = resolve(resourcesPath, "app.asar.unpacked/out/main/voice-speech-host.js");
const nodePtyPath = resolve(resourcesPath, `app.asar.unpacked/node_modules/@lydell/node-pty-darwin-${architecture}`);

await Promise.all([
  access(executablePath),
  access(resolve(resourcesPath, "app.asar.unpacked/node_modules/effect/package.json")),
  access(resolve(resourcesPath, "app.asar.unpacked/node_modules/effect/dist/index.js")),
  access(resolve(nodePtyPath, "pty.node")),
  access(resolve(nodePtyPath, "spawn-helper"), constants.X_OK),
  access(
    resolve(
      resourcesPath,
      `app.asar.unpacked/node_modules/@koromix/koffi-darwin-${architecture}/darwin_${architecture}/koffi.node`,
    ),
  ),
  access(resolve(resourcesPath, "app.asar")),
  access(packagedIconPath),
  access(sourceIconPath),
  access(resolve(resourcesPath, "licenses/Electron-LICENSE")),
  access(resolve(resourcesPath, "licenses/LICENSES.chromium.html")),
  access(resolve(resourcesPath, "licenses/THIRD-PARTY-LICENSES.txt")),
  access(resolve(resourcesPath, "licenses/sherpa-onnx-LICENSE")),
  access(resolve(resourcesPath, "licenses/onnxruntime-LICENSE")),
  access(resolve(resourcesPath, "licenses/NVIDIA-Parakeet-TDT-0.6B-v3-LICENSE")),
  access(resolve(resourcesPath, "licenses/NVIDIA-Parakeet-Unified-EN-0.6B-LICENSE")),
  access(resolve(resourcesPath, "licenses/Underdog-Bark-3.0-Plus-LICENSE")),
  access(resolve(resourcesPath, "licenses/OpenAI-Whisper-LICENSE")),
  access(resolve(resourcesPath, "licenses/Cohere-Transcribe-LICENSE")),
  access(resolve(resourcesPath, "licenses/Supertone-Supertonic-3-LICENSE")),
  ...voiceRuntimeLibraries.map((name) => access(resolve(voiceRuntimePath, name))),
  access(voiceSessionSettingsPath),
  access(resolve(voiceRuntimePath, "silero_vad_v5.onnx")),
  access(databaseHostPath),
  access(voiceHostPath),
  access(speechHostPath),
  access(resolve(resourcesPath, "remote-desktop-runtime/licenses/Sunshine-GPL-3.0.txt")),
  access(resolve(resourcesPath, "remote-desktop-runtime/licenses/moonlight-web-stream-GPL-3.0.txt")),
  access(resolve(resourcesPath, "remote-desktop-runtime/source-manifest.json")),
  access(resolve(resourcesPath, "remote-desktop-runtime/DISTRIBUTION-SHA256SUMS.txt")),
  access(resolve(resourcesPath, "remote-desktop-runtime/sources/Sunshine-v2026.516.143833-source.tar.gz")),
  access(resolve(resourcesPath, "remote-desktop-runtime/sources/sunshine-v2026.516.143833-openbot.patch")),
  access(resolve(resourcesPath, "remote-desktop-runtime/sources/moonlight-web-stream-v2.10.0-openbot-source.tar.gz")),
  access(resolve(resourcesPath, "remote-desktop-runtime/sources/moonlight-web-stream-v2.10.0-openbot.patch")),
  access(
    resolve(
      resourcesPath,
      "remote-desktop-runtime/sources/webrtc-rs-c9675e222245e95c056e2dcc0195fb076ffa9b89-openbot-source.tar.gz",
    ),
  ),
  access(resolve(resourcesPath, "remote-desktop-runtime/sources/webrtc-rs-0.17.1-openbot.patch")),
  access(resolve(remoteRuntimePath, "Sunshine.app/Contents/MacOS/Sunshine")),
  access(resolve(remoteRuntimePath, "web-server")),
  access(resolve(remoteRuntimePath, "streamer")),
  access(resolve(remoteRuntimePath, "static/stream.html")),
  access(resolve(remoteRuntimePath, "SHA256SUMS.txt")),
  access(cuaDriverExecutable),
  access(resolve(cuaDriverPath, "LICENSE.md")),
]);
await Promise.all(["win32", "linux"].map((name) => assertAbsent(resolve(resourcesPath, "cua-driver", name))));
const otherArchitecture = architecture === "arm64" ? "x64" : "arm64";
await Promise.all(
  ["remote-desktop-runtime", "cua-driver"].map((name) =>
    assertAbsent(resolve(resourcesPath, name, "darwin", otherArchitecture)),
  ),
);
assertCuaDriverSignature(cuaDriverExecutable);
assertCuaDriverHasNoDockIcon(cuaDriverApp);
await verifyPackagedIcon(packagedIconPath, sourceIconPath);
await verifyPackagedIconCatalog(packagedIconCatalogPath, sourceIconCatalogPath);
await Promise.all(["codex", "claude", "grok"].map((name) => assertAbsent(resolve(resourcesPath, name))));
await assertAbsent(resolve(resourcesPath, "cloudflared"));
await assertAbsent(
  resolve(resourcesPath, `app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-${architecture}`),
);
await verifyPackagedLibraries(resolve(resourcesPath, "app.asar"));
await verifyMainCodeFolder(resolve(resourcesPath, "app.asar"));

const plist = JSON.parse(run("plutil", ["-convert", "json", "-o", "-", plistPath]));
if (!isDynamicRecord(plist)) throw new Error("Info.plist is not a JSON object.");
expectEqual(plist.CFBundleDisplayName, "OpenBot", "display name");
expectEqual(plist.CFBundleExecutable, "OpenBot", "executable name");
expectEqual(plist.CFBundleIdentifier, "app.openbot.desktop", "bundle identifier");
expectEqual(plist.CFBundleIconFile, "icon.icns", "application icon");
expectEqual(plist.CFBundleIconName, "Icon", "macOS 26 application icon");
expectEqual(plist.LSMinimumSystemVersion, "13.0", "minimum macOS version");
expectEqual(plist.ElectronTeamID, process.argv[3] ?? "ZTRDTUL87R", "Apple Team ID");
if (!Array.isArray(plist.NSUserActivityTypes) || !plist.NSUserActivityTypes.includes("NSUserActivityTypeBrowsingWeb")) {
  throw new Error("The Universal Links activity type is missing.");
}
if (!plist.ElectronAsarIntegrity) throw new Error("ASAR integrity metadata is missing.");
expectEqual(
  plist.NSMicrophoneUsageDescription,
  "OpenBot uses the microphone to transcribe voice prompts locally on this Mac.",
  "microphone usage description",
);
for (const key of ["NSLocationUsageDescription", "NSLocationWhenInUseUsageDescription"] as const) {
  expectEqual(
    plist[key],
    "OpenBot shares the location of this Mac with a page in the OpenBot browser only when you allow it.",
    "location usage description",
  );
}

const packageJson = JSON.parse(await readFile("package.json", "utf8"));
if (!isDynamicRecord(packageJson)) throw new Error("package.json is not a JSON object.");
expectEqual(plist.CFBundleShortVersionString, packageJson.version, "application version");

const databaseHost = await readFile(databaseHostPath, "utf8");
if (/from "(?!node:|effect["/])/.test(databaseHost)) {
  throw new Error("The database host must import nothing but node: builtins and effect.");
}
for (const [path, name] of [
  [voiceHostPath, "voice transcription"],
  [speechHostPath, "speech"],
] as const) {
  if (/from "(?!node:)/.test(await readFile(path, "utf8"))) {
    throw new Error(`The ${name} host must import nothing but node: builtins.`);
  }
}

const executableArchitecture = run("file", [executablePath]);
if (!executableArchitecture.includes(machOArchitecture)) {
  throw new Error(`Expected a ${machOArchitecture} executable: ${executableArchitecture}`);
}
for (const name of voiceRuntimeLibraries) {
  const path = resolve(voiceRuntimePath, name);
  const voiceArchitecture = run("file", [path]);
  if (!voiceArchitecture.includes(machOArchitecture)) {
    throw new Error(`Expected a ${machOArchitecture} voice runtime library: ${voiceArchitecture}`);
  }
}
await assertNoVoiceModels(resourcesPath);

for (const name of ["pty.node", "spawn-helper"]) {
  run("codesign", ["--verify", "--strict", "--verbose=2", resolve(nodePtyPath, name)]);
}
for (const name of ["Sunshine.app", "web-server", "streamer"]) {
  run("codesign", ["--verify", "--strict", "--verbose=2", resolve(remoteRuntimePath, name)]);
}

await verifyFuses(executablePath);

await verifyWebRtcSleepBlockTurnsOff();
await verifyLaunch({
  executable: executablePath,
  lockName: "SingletonLock",
  args: ["--use-mock-keychain"],
  stop: async (child) => {
    child.kill("SIGTERM");
    if (!(await exitsWithin(child, 2_000))) child.kill("SIGKILL");
  },
  kill: (child) => child.kill("SIGKILL"),
  removeProfile: (userDataPath) => rm(userDataPath, { recursive: true, force: true }),
});

logger.info(`Verified ${appPath}`);
logger.info(
  `OpenBot ${String(packageJson.version)} · ${machOArchitecture} · icon · GPL remote runtime · WebRTC remote stack · ASAR integrity · hardened fuses · launch`,
);

async function verifyWebRtcSleepBlockTurnsOff(): Promise<void> {
  const power = koffi.load("/System/Library/Frameworks/IOKit.framework/IOKit");
  const cf = koffi.load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation");
  const makeString = cf.func("void *CFStringCreateWithCString(void *, const char *, uint32_t)");
  const create = power.func("int32_t IOPMAssertionCreateWithName(void *, uint32_t, void *, _Out_ uint32_t *)");
  const release = power.func("int32_t IOPMAssertionRelease(uint32_t)");
  const ownBlock = () =>
    run("pmset", ["-g", "assertions"])
      .split("\n")
      .some((line) => line.includes(`pid ${process.pid}(`) && line.includes(WEBRTC_SLEEP_BLOCK_NAME));
  const id = [0];
  const [type, name] = [WEBRTC_SLEEP_BLOCK_TYPE, WEBRTC_SLEEP_BLOCK_NAME].map((text) =>
    makeString(null, text, 0x08000100),
  );
  expectEqual(create(type, 255, name, id), 0, "Create a WebRTC sleep block");
  expectEqual(ownBlock(), true, "WebRTC sleep block is active");
  preventMacAppNap("Check the OpenBot package");
  const block = macWebRtcSleepBlock();
  expectEqual(await block.turnOff(), 1, "WebRTC sleep blocks turned off");
  expectEqual(ownBlock(), false, "WebRTC sleep block is still active");
  expectEqual(await block.turnOff(), 0, "WebRTC sleep blocks left");
  expectEqual(release(id[0]), 0, "Release a WebRTC sleep block that is off");
}

async function verifyPackagedIcon(packagedPath: string, sourcePath: string): Promise<void> {
  const [packagedIcon, sourceIcon] = await Promise.all([readFile(packagedPath), readFile(sourcePath)]);
  if (!packagedIcon.equals(sourceIcon)) {
    throw new Error("The packaged macOS icon does not match build/icon-production.icns.");
  }

  const iconRoot = await mkdtemp(join(tmpdir(), "openbot-icon-"));
  const iconSetPath = join(iconRoot, "OpenBot.iconset");
  try {
    run("iconutil", ["--convert", "iconset", packagedPath, "--output", iconSetPath]);
    await Promise.all(EXPECTED_MACOS_ICON_FILES.map((name) => access(join(iconSetPath, name))));
  } finally {
    await rm(iconRoot, { recursive: true, force: true });
  }
}

async function verifyPackagedIconCatalog(packagedPath: string, sourcePath: string): Promise<void> {
  const [packagedCatalog, sourceCatalog] = await Promise.all([readFile(packagedPath), readFile(sourcePath)]);
  if (!packagedCatalog.equals(sourceCatalog)) {
    throw new Error("The packaged macOS icon catalog does not match build/macos/Assets.car.");
  }
}

function assertCuaDriverSignature(binary: string): void {
  const description = run("codesign", ["-dvvv", binary], true);
  if (!description.includes("Authority=Developer ID Application: Cua AI, Inc. (YCK386LBJ7)")) {
    throw new Error("The Computer Use driver no longer carries the Cua AI Developer ID signature.");
  }
  if (!description.includes("flags=0x10000(runtime)")) {
    throw new Error("The Computer Use driver is not signed with the hardened runtime.");
  }
}

function assertCuaDriverHasNoDockIcon(app: string): void {
  run("codesign", ["--verify", "--strict", "--verbose=2", app]);
  const hidden = run("plutil", ["-extract", "LSUIElement", "raw", "-o", "-", resolve(app, "Contents/Info.plist")]);
  expectEqual(hidden.trim(), "true", "LSUIElement of the Computer Use driver");
}

function run(command: string, args: string[], includeStderr = false): string {
  if (includeStderr) {
    const result = spawnSync(command, args, { encoding: "utf8", stdio: "pipe" });
    if (result.status !== 0) {
      throw new Error(`${command} failed: ${result.stderr.trim()}`);
    }
    return `${result.stdout}${result.stderr}`.trim();
  }
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}
