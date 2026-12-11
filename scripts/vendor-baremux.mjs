/**
 * Archive every published bare-mux build in vendor/baremux/. bare-mux is
 * frozen enough that keeping all 35 versions in the repo is cheap, and it
 * makes the page-side manager version selectable without a network call.
 *
 * Run manually with `npm run vendor:baremux`. The output is committed.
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
const outRoot = join(root, "vendor", "baremux");

async function mapLimit(items, limit, worker) {
  let index = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (index < items.length) {
        const item = items[index];
        index += 1;
        await worker(item);
      }
    },
  );
  await Promise.all(runners);
}

function runtimeFiles(dist) {
  return readdirSync(dist).filter(
    (file) =>
      !file.endsWith(".map") &&
      !file.endsWith(".d.ts") &&
      (file.endsWith(".js") || file.endsWith(".mjs") || file.endsWith(".cjs")),
  );
}

async function archive(version) {
  const destination = join(outRoot, version);
  mkdirSync(destination, { recursive: true });

  const tarball = await downloadTarball("@mercuryworkshop/bare-mux", version);
  const pkgDir = await extractTarball(tarball);
  try {
    const dist = join(pkgDir, "dist");
    const files = runtimeFiles(dist);
    for (const file of files) {
      cpSync(join(dist, file), join(destination, file));
    }

    const api = version.startsWith("1.") ? 1 : 2;
    const page =
      api === 2
        ? files.includes("index.mjs")
          ? "index.mjs"
          : "module.js"
        : "index.js";
    const worker = api === 2 ? "worker.js" : "bare.cjs";

    return {
      version,
      api,
      page,
      worker,
      note:
        api === 1
          ? "BareMux 1.x is bundled inside the old engines and cannot be swapped."
          : null,
    };
  } finally {
    removeDir(pkgDir);
  }
}

async function main() {
  const meta = await fetchMetadata("@mercuryworkshop/bare-mux");
  const versions = Object.keys(meta.versions).sort(compareVersions);

  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });

  const entries = [];
  await mapLimit(versions, 4, async (version) => {
    const entry = await archive(version);
    entries.push(entry);
    console.log(`[baremux] ${version}: api ${entry.api}`);
  });

  entries.sort((a, b) => compareVersions(a.version, b.version));
  writeFileSync(
    join(outRoot, "manifest.json"),
    JSON.stringify({ versions: entries }, null, 2) + "\n",
    "utf8",
  );

  console.log(`[baremux] archived ${entries.length} versions`);
}

await main();
