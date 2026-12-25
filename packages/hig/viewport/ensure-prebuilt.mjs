#!/usr/bin/env node
/**
 * Ensures prebuilt Rust `libhig_gpu.a` staticlibs are present for iOS/Android native builds.
 *
 * Resolution order:
 *  1. Local `viewport/{ios,android}/prebuilt/` (instant hit for local dev / `use-local.mjs`)
 *  2. Explicit `HIG_VIEWPORT_PREBUILT_DIR` override
 *  3. Companion `@bloxwap/hig-native-bin` sibling package
 *  4. Pinned GitHub Release asset described by `viewport/prebuilt-manifest.json`,
 *     verified against its exact SHA-256 and cached under `~/Library/Caches/bloxwap-hig/viewport`
 *     (macOS) or `~/.cache/bloxwap-hig/viewport` (Linux).
 *
 * Set `HIG_VIEWPORT_SKIP_DOWNLOAD=1` to skip network fetches and compile with
 * `HIG_VIEWPORT_RUST_LINKED=0` fallback.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLATFORM_FILES = {
  ios: [
    { rel: 'ios/aarch64-apple-ios/libhig_gpu.a', dest: 'ios/prebuilt/aarch64-apple-ios/libhig_gpu.a' },
    { rel: 'ios/aarch64-apple-ios-sim/libhig_gpu.a', dest: 'ios/prebuilt/aarch64-apple-ios-sim/libhig_gpu.a' },
  ],
  android: [
    { rel: 'android/arm64-v8a/libhig_gpu.a', dest: 'android/prebuilt/arm64-v8a/libhig_gpu.a' },
  ],
};

const ALLOWED_MANIFEST_URL_PREFIX = 'https://github.com/bloxwap/hig/releases/download/';
const SHA256_RE = /^[0-9a-f]{64}$/;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 90_000;

function defaultCacheRoot() {
  if (process.env.HIG_VIEWPORT_CACHE_DIR) return process.env.HIG_VIEWPORT_CACHE_DIR;
  if (process.platform === 'darwin') {
    return path.join(homedir(), 'Library', 'Caches', 'bloxwap-hig', 'viewport');
  }
  return path.join(process.env.XDG_CACHE_HOME || path.join(homedir(), '.cache'), 'bloxwap-hig', 'viewport');
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function downloadFile(urlString, destPath, { allowLocalHttp = false, redirects = 0 } = {}) {
  return new Promise((resolve, reject) => {
    if (redirects > MAX_REDIRECTS) {
      reject(new Error(`Too many redirects fetching ${urlString}`));
      return;
    }
    let parsed;
    try {
      parsed = new URL(urlString);
    } catch {
      reject(new Error(`Invalid prebuilt download URL: ${urlString}`));
      return;
    }
    const isHttps = parsed.protocol === 'https:';
    const isAllowedLocal =
      allowLocalHttp &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    if (!isHttps && !isAllowedLocal) {
      reject(new Error(`Refusing non-HTTPS prebuilt download URL: ${urlString}`));
      return;
    }
    const client = isHttps ? https : http;
    const req = client.get(
      parsed,
      {
        headers: { 'User-Agent': 'bloxwap-hig-viewport-prebuilt/1' },
        timeout: REQUEST_TIMEOUT_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          downloadFile(nextUrl, destPath, { allowLocalHttp, redirects: redirects + 1 }).then(resolve, reject);
          return;
        }
        if (status !== 200) {
          res.resume();
          reject(new Error(`HTTP ${status} downloading ${urlString}`));
          return;
        }
        const out = createWriteStream(destPath);
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve()));
        out.on('error', (err) => {
          rmSync(destPath, { force: true });
          reject(err);
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Timed out downloading ${urlString}`));
    });
    req.on('error', (err) => {
      rmSync(destPath, { force: true });
      reject(err);
    });
  });
}

function requiredEntries(platform) {
  if (platform === 'all') return [...PLATFORM_FILES.ios, ...PLATFORM_FILES.android];
  const entries = typeof platform === 'string' && Object.hasOwn(PLATFORM_FILES, platform) ? PLATFORM_FILES[platform] : undefined;
  if (!entries) throw new Error(`Unsupported platform "${platform}" (expected ios, android, or all)`);
  return entries;
}

function allPresent(baseDir, entries, field = 'dest') {
  return entries.every((entry) => existsSync(path.join(baseDir, entry[field])));
}

function copyFromSource(srcBase, viewportDir, entries) {
  for (const entry of entries) {
    const src = path.join(srcBase, entry.rel);
    if (!existsSync(src)) {
      throw new Error(`Missing expected prebuilt archive member: ${entry.rel}`);
    }
    const dest = path.join(viewportDir, entry.dest);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(src, dest);
  }
}

export async function ensurePrebuilt({
  platform = 'all',
  viewportDir = path.dirname(fileURLToPath(import.meta.url)),
  cacheRoot = defaultCacheRoot(),
  allowLocalHttp = false,
} = {}) {
  const entries = requiredEntries(platform);

  // 1. Local prebuilt already present (dev build or `use-local.mjs`).
  if (allPresent(viewportDir, entries, 'dest')) {
    return { status: 'local', copied: 0 };
  }

  // 2. Explicit prebuilt directory override.
  const envPrebuiltDir = process.env.HIG_VIEWPORT_PREBUILT_DIR;
  if (envPrebuiltDir && allPresent(envPrebuiltDir, entries, 'rel')) {
    copyFromSource(envPrebuiltDir, viewportDir, entries);
    return { status: 'env', copied: entries.length };
  }

  // 3. Companion `@bloxwap/hig-native-bin` package installed alongside `@bloxwap/hig`.
  const binPkgDir = path.resolve(viewportDir, '../../../@bloxwap/hig-native-bin');
  if (allPresent(binPkgDir, entries, 'rel')) {
    return { status: 'companion', copied: 0 };
  }

  // 4. Respect opt-out flag for offline fallback builds (`HIG_VIEWPORT_RUST_LINKED=0`).
  if (process.env.HIG_VIEWPORT_SKIP_DOWNLOAD === '1') {
    return { status: 'skipped', copied: 0 };
  }

  const manifestPath = path.join(viewportDir, 'prebuilt-manifest.json');
  if (!existsSync(manifestPath)) {
    return { status: 'no-manifest', copied: 0 };
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const expectedSha = typeof manifest.sha256 === 'string' ? manifest.sha256.toLowerCase() : '';
  if (!SHA256_RE.test(expectedSha)) {
    throw new Error(`Invalid sha256 in ${manifestPath}`);
  }
  const downloadUrl = typeof manifest.url === 'string' ? manifest.url : '';
  const urlTrusted =
    downloadUrl.startsWith(ALLOWED_MANIFEST_URL_PREFIX) ||
    (allowLocalHttp && (downloadUrl.startsWith('http://127.0.0.1:') || downloadUrl.startsWith('http://localhost:')));
  if (!urlTrusted) {
    throw new Error(`Untrusted prebuilt manifest URL: ${downloadUrl}`);
  }

  mkdirSync(cacheRoot, { recursive: true });
  const cacheEntryDir = path.join(cacheRoot, expectedSha);
  const completeMarker = path.join(cacheEntryDir, '.complete');

  let downloaded = false;
  if (!existsSync(completeMarker) || !allPresent(cacheEntryDir, entries, 'rel')) {
    const staging = mkdtempSync(path.join(cacheRoot, '.tmp-'));
    try {
      const archivePath = path.join(staging, 'prebuilt.tar.gz');
      const extractDir = path.join(staging, expectedSha);
      mkdirSync(extractDir, { recursive: true });

      await downloadFile(downloadUrl, archivePath, { allowLocalHttp });
      const actualSha = await sha256File(archivePath);
      if (actualSha !== expectedSha) {
        throw new Error(
          `SHA-256 mismatch for ${downloadUrl}: expected ${expectedSha}, got ${actualSha}`,
        );
      }

      execFileSync('tar', ['-xzf', archivePath, '-C', extractDir], { stdio: 'pipe' });

      const expectedFiles = manifest.files && typeof manifest.files === 'object' ? manifest.files : {};
      for (const entry of entries) {
        const extracted = path.join(extractDir, entry.rel);
        if (!existsSync(extracted)) {
          throw new Error(`Archive missing required binary: ${entry.rel}`);
        }
        const expectedFileSha = expectedFiles[entry.rel];
        if (typeof expectedFileSha === 'string' && SHA256_RE.test(expectedFileSha.toLowerCase())) {
          const actualFileSha = await sha256File(extracted);
          if (actualFileSha !== expectedFileSha.toLowerCase()) {
            throw new Error(
              `SHA-256 mismatch for ${entry.rel}: expected ${expectedFileSha}, got ${actualFileSha}`,
            );
          }
        }
      }

      writeFileSync(path.join(extractDir, '.complete'), `${expectedSha}\n`);
      try {
        renameSync(extractDir, cacheEntryDir);
      } catch {
        // Another concurrent process may have completed the same SHA-256 entry.
        if (!existsSync(completeMarker)) {
          throw new Error(`Failed to commit prebuilt cache entry ${cacheEntryDir}`);
        }
      }
      downloaded = true;
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }

  copyFromSource(cacheEntryDir, viewportDir, entries);
  return { status: downloaded ? 'downloaded' : 'cached', copied: entries.length, sha256: expectedSha };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let platform = 'all';
  for (let i = 2; i < process.argv.length; i += 1) {
    if (process.argv[i] === '--platform' && process.argv[i + 1]) {
      platform = process.argv[++i];
    } else if (process.argv[i].startsWith('--platform=')) {
      platform = process.argv[i].slice('--platform='.length);
    }
  }
  ensurePrebuilt({ platform })
    .then((result) => {
      if (result.status === 'downloaded' || result.status === 'cached' || result.status === 'env') {
        process.stdout.write(`[hig-viewport] Prebuilt ${platform} staticlibs ready (${result.status})\n`);
      }
    })
    .catch((err) => {
      process.stderr.write(`[hig-viewport] ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
