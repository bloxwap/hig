#!/usr/bin/env node
/**
 * Packs prebuilt iOS + Android `libhig_gpu.a` staticlibs into a release tarball for
 * GitHub Releases and writes `packages/hig/viewport/prebuilt-manifest.json` with the
 * verified SHA-256 hashes before `npm pack ./packages/hig`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const HIG_ROOT = path.join(REPO_ROOT, 'packages', 'hig');
const VIEWPORT_ROOT = path.join(HIG_ROOT, 'viewport');

const STATICLIBS = [
  {
    src: path.join(VIEWPORT_ROOT, 'ios', 'prebuilt', 'aarch64-apple-ios', 'libhig_gpu.a'),
    rel: 'ios/aarch64-apple-ios/libhig_gpu.a',
  },
  {
    src: path.join(VIEWPORT_ROOT, 'ios', 'prebuilt', 'aarch64-apple-ios-sim', 'libhig_gpu.a'),
    rel: 'ios/aarch64-apple-ios-sim/libhig_gpu.a',
  },
  {
    src: path.join(VIEWPORT_ROOT, 'android', 'prebuilt', 'arm64-v8a', 'libhig_gpu.a'),
    rel: 'android/arm64-v8a/libhig_gpu.a',
  },
];

function sha256FileSync(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function parseArgs(argv) {
  const pkgVersion = JSON.parse(readFileSync(path.join(HIG_ROOT, 'package.json'), 'utf8')).version;
  let version = pkgVersion;
  let outDir = path.join(REPO_ROOT, 'artifacts', 'viewport-native');
  let repo = 'bloxwap/hig';
  let writeManifest = true;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version' && argv[i + 1]) version = argv[++i];
    else if (arg === '--out' && argv[i + 1]) outDir = path.resolve(argv[++i]);
    else if (arg === '--repo' && argv[i + 1]) repo = argv[++i];
    else if (arg === '--no-manifest') writeManifest = false;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return { version, outDir, repo, writeManifest };
}

const { version, outDir, repo, writeManifest } = parseArgs(process.argv.slice(2));

const missing = STATICLIBS.filter((item) => !existsSync(item.src));
if (missing.length > 0) {
  throw new Error(
    `Missing prebuilt staticlib(s):\n${missing.map((m) => `  - ${path.relative(REPO_ROOT, m.src)}`).join('\n')}\nRun \`node scripts/build-viewport.mjs --mobile --require-all\` first.`,
  );
}

mkdirSync(outDir, { recursive: true });
const asset = `hig-viewport-native-v${version}.tar.gz`;
const archivePath = path.join(outDir, asset);
const staging = mkdtempSync(path.join(tmpdir(), 'hig-viewport-pack-'));

try {
  const files = {};
  for (const item of STATICLIBS) {
    const dest = path.join(staging, item.rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(item.src, dest);
    files[item.rel] = sha256FileSync(dest);
  }

  execFileSync(
    'tar',
    ['-czf', archivePath, '-C', staging, ...STATICLIBS.map((item) => item.rel)],
    {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
      stdio: 'inherit',
    },
  );

  const sha256 = sha256FileSync(archivePath);
  const bytes = statSync(archivePath).size;
  const manifest = {
    version,
    asset,
    url: `https://github.com/${repo}/releases/download/v${version}/${asset}`,
    sha256,
    bytes,
    files,
  };

  const manifestPath = path.join(VIEWPORT_ROOT, 'prebuilt-manifest.json');
  if (writeManifest) {
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  process.stdout.write(
    `${JSON.stringify({ asset, archivePath, sha256, bytes, manifestPath: writeManifest ? manifestPath : null })}\n`,
  );
} finally {
  rmSync(staging, { recursive: true, force: true });
}
