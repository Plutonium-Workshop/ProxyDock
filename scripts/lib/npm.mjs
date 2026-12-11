/** Small npm registry helpers shared by the engine archive and build scripts. */
import { createWriteStream, existsSync, mkdirSync, rmSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as tar from "tar";

const REGISTRY = "https://registry.npmjs.org";

export function cacheDir() {
  return join(process.cwd(), "node_modules", ".cache", "proxydock");
}

function safeName(name) {
  return name.replace(/^@/, "").replace(/[/]/g, "-");
}

export async function fetchMetadata(name) {
  const url = `${REGISTRY}/${name.replace("/", "%2f")}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`npm metadata for ${name} failed: HTTP ${response.status}`);
  }
  return response.json();
}

/**
 * Download one package tarball into the project cache. The cache makes a
 * repeat build work offline after the first successful pull.
 */
export async function downloadTarball(name, version) {
  const dir = join(cacheDir(), "tarballs");
  mkdirSync(dir, { recursive: true });

  const file = join(dir, `${safeName(name)}-${version}.tgz`);
  if (existsSync(file)) return file;

  const packageName = basename(name);
  const url = `${REGISTRY}/${name.replace("/", "%2f")}/-/${packageName}-${version}.tgz`;
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`download ${name}@${version} failed: HTTP ${response.status}`);
  }

  const temp = `${file}.part`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(temp));
  // Rename only when complete, so a killed download never looks cached.
  const { renameSync } = await import("node:fs");
  renameSync(temp, file);
  return file;
}

/** Extract a tarball into a fresh temp folder and return its path. */
export async function extractTarball(file) {
  const dir = mkdtempSync(join(tmpdir(), "proxydock-pkg-"));
  await tar.x({ file, cwd: dir, strip: 1 });
  return dir;
}

export function removeDir(dir) {
  rmSync(dir, { recursive: true, force: true });
}

export function compareVersions(a, b) {
  const parse = (value) => {
    const [main, pre] = value.split("-");
    const nums = main.split(".").map(Number);
    return { nums, pre: pre ?? "" };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre, "en", { numeric: true });
}
