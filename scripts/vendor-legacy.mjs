/**
 * Archive every published runtime build of Ultraviolet and Scramjet v1 into
 * vendor/engines/. These two projects are frozen: UV is unmaintained and the
 * Scramjet 1.x line is over, so the files live in the repo instead of being
 * downloaded again on every build.
 *
 * Run manually with `npm run vendor:legacy` when you need to rebuild the
 * archive. The output is committed. Scramjet v2 is NOT archived here; its
 * versions are pulled during the normal build (see scripts/fetch-scramjet-v2.mjs).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareVersions,
  downloadTarball,
  extractTarball,
  fetchMetadata,
  removeDir,
} from "./lib/npm.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outRoot = join(root, "vendor", "engines");

/** Copy every runtime file next to the package's dist folder. Early UV and
 * Scramjet releases do not all ship the same file list, so filter by type
 * instead of requiring one fixed set. */
function runtimeFiles(distDir) {
  return readdirSync(distDir).filter(
    (file) =>
      !file.endsWith(".map") &&
      !file.endsWith(".br") &&
      !file.endsWith(".gz") &&
      (file.endsWith(".js") ||
        file.endsWith(".wasm") ||
        file.endsWith(".txt")),
  );
}

async function mapLimit(items, limit, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function archive(name, version, destination) {
  mkdirSync(destination, { recursive: true });

  const tarball = await downloadTarball(name, version);
  const pkgDir = await extractTarball(tarball);
  try {
    const distDir = join(pkgDir, "dist");
    const files = runtimeFiles(distDir);
    if (!files.length) throw new Error("dist has no runtime files");

    for (const file of files) {
      cpSync(join(distDir, file), join(destination, file));
    }
    console.log(`[archive] ${name}@${version}: ${files.length} files`);
  } finally {
    removeDir(pkgDir);
  }
}

async function main() {
  if (!existsSync(join(root, "node_modules"))) {
    throw new Error("Run `npm install` before archiving.");
  }

  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });

  const uvMeta = await fetchMetadata("@titaniumnetwork-dev/ultraviolet");
  const uvVersions = Object.keys(uvMeta.versions).sort(compareVersions);

  const manifest = { ultraviolet: [], "scramjet-v1": [] };

  await mapLimit(uvVersions, 4, async (version) => {
    const supported = version.startsWith("3.");
    await archive(
      "@titaniumnetwork-dev/ultraviolet",
      version,
      join(outRoot, "ultraviolet", version),
    );
    manifest.ultraviolet.push({
      version,
      adapter: supported ? "ultraviolet" : "unsupported",
      note: supported ? null : "Needs a Bare server. Wisp is not supported by this version.",
    });
  });

  const sjMeta = await fetchMetadata("@mercuryworkshop/scramjet");
  const sj1Versions = Object.keys(sjMeta.versions)
    .filter((version) => version.startsWith("1."))
    .sort(compareVersions);

  const sj1Jobs = sj1Versions.map((version) => ({
    version,
    controller: compareVersions(version, "1.1.0") >= 0,
  }));

  await mapLimit(sj1Jobs, 3, async ({ version, controller }) => {
    await archive(
      "@mercuryworkshop/scramjet",
      version,
      join(outRoot, "scramjet-v1", version),
    );
    manifest["scramjet-v1"].push({
      version,
      adapter: controller ? "scramjet-controller" : "scramjet-classic",
      note: null,
    });
  });

  manifest.ultraviolet.sort((a, b) => compareVersions(a.version, b.version));
  manifest["scramjet-v1"].sort((a, b) => compareVersions(a.version, b.version));

  writeFileSync(
    join(outRoot, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8",
  );

  console.log(
    `[archive] done: ${manifest.ultraviolet.length} UV versions, ${manifest["scramjet-v1"].length} Scramjet v1 versions`,
  );
}

await main();
