import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type EnsurePrebuiltFn = (opts?: {
  platform?: 'ios' | 'android' | 'all';
  viewportDir?: string;
  cacheRoot?: string;
  allowLocalHttp?: boolean;
}) => Promise<{ status: string; copied: number; sha256?: string }>;

// @ts-expect-error -- plain Node ESM script without generated .d.mts
import { ensurePrebuilt as rawEnsurePrebuilt } from '../packages/hig/viewport/ensure-prebuilt.mjs';
// @ts-expect-error -- plain Node ESM script without generated .d.mts
import { nmArgsForPlatform as rawNmArgsForPlatform } from '../scripts/build-viewport.mjs';
const ensurePrebuilt = rawEnsurePrebuilt as EnsurePrebuiltFn;
const nmArgsForPlatform = rawNmArgsForPlatform as (archivePath: string, platform: 'ios' | 'android') => string[];

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function buildTestArchive(dir: string) {
  const stage = path.join(dir, 'stage');
  const files: Record<string, Buffer> = {
    'ios/aarch64-apple-ios/libhig_gpu.a': Buffer.from('FAKE-IOS-ARM64-STATICLIB-v1'),
    'ios/aarch64-apple-ios-sim/libhig_gpu.a': Buffer.from('FAKE-IOS-SIM-STATICLIB-v1'),
    'android/arm64-v8a/libhig_gpu.a': Buffer.from('FAKE-ANDROID-ARM64-STATICLIB-v1'),
  };
  const fileHashes: Record<string, string> = {};
  for (const [rel, data] of Object.entries(files)) {
    const full = path.join(stage, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, data);
    fileHashes[rel] = sha256(data);
  }
  const archivePath = path.join(dir, 'hig-viewport-native-v0.17.0.tar.gz');
  execFileSync('tar', ['-czf', archivePath, '-C', stage, ...Object.keys(files)], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  });
  const archiveBytes = readFileSync(archivePath);
  return { archiveBytes, archiveSha256: sha256(archiveBytes), files, fileHashes };
}

describe('viewport ensure-prebuilt', () => {
  const envKeys = ['HIG_VIEWPORT_SKIP_DOWNLOAD', 'HIG_VIEWPORT_PREBUILT_DIR'] as const;
  let savedEnv: Partial<Record<(typeof envKeys)[number], string | undefined>> = {};

  beforeEach(() => {
    savedEnv = {};
    for (const key of envKeys) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    while (tempDirs.length) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('downloads, verifies SHA-256, caches, and serves subsequent runs without network', async () => {
    const work = makeTempDir('hig-prebuilt-test-');
    const cacheRoot = path.join(work, 'cache');
    const { archiveBytes, archiveSha256, files, fileHashes } = buildTestArchive(work);

    let hits = 0;
    const server = http.createServer((_req, res) => {
      hits += 1;
      res.writeHead(200, { 'Content-Type': 'application/gzip' });
      res.end(archiveBytes);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('expected TCP port');
    const url = `http://127.0.0.1:${addr.port}/hig-viewport-native-v0.17.0.tar.gz`;

    try {
      const vp1 = path.join(work, 'vp1');
      mkdirSync(vp1, { recursive: true });
      writeFileSync(
        path.join(vp1, 'prebuilt-manifest.json'),
        JSON.stringify({ version: '0.17.0', asset: 'hig-viewport-native-v0.17.0.tar.gz', url, sha256: archiveSha256, files: fileHashes }),
      );

      // Cold fetch for iOS
      const r1 = await ensurePrebuilt({ platform: 'ios', viewportDir: vp1, cacheRoot, allowLocalHttp: true });
      expect(r1).toMatchObject({ status: 'downloaded', copied: 2, sha256: archiveSha256 });
      expect(hits).toBe(1);
      expect(readFileSync(path.join(vp1, 'ios/prebuilt/aarch64-apple-ios/libhig_gpu.a'))).toEqual(
        files['ios/aarch64-apple-ios/libhig_gpu.a'],
      );
      expect(readFileSync(path.join(vp1, 'ios/prebuilt/aarch64-apple-ios-sim/libhig_gpu.a'))).toEqual(
        files['ios/aarch64-apple-ios-sim/libhig_gpu.a'],
      );

      // Local hit on same viewport dir (zero HTTP requests)
      const r2 = await ensurePrebuilt({ platform: 'ios', viewportDir: vp1, cacheRoot, allowLocalHttp: true });
      expect(r2).toEqual({ status: 'local', copied: 0 });
      expect(hits).toBe(1);

      // Warm cache hit for Android in a brand-new viewport dir (zero HTTP requests)
      const vp2 = path.join(work, 'vp2');
      mkdirSync(vp2, { recursive: true });
      writeFileSync(
        path.join(vp2, 'prebuilt-manifest.json'),
        JSON.stringify({ version: '0.17.0', asset: 'hig-viewport-native-v0.17.0.tar.gz', url, sha256: archiveSha256, files: fileHashes }),
      );
      const r3 = await ensurePrebuilt({ platform: 'android', viewportDir: vp2, cacheRoot, allowLocalHttp: true });
      expect(r3).toMatchObject({ status: 'cached', copied: 1, sha256: archiveSha256 });
      expect(hits).toBe(1);
      expect(readFileSync(path.join(vp2, 'android/prebuilt/arm64-v8a/libhig_gpu.a'))).toEqual(
        files['android/arm64-v8a/libhig_gpu.a'],
      );
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('fails closed on archive SHA-256 mismatch and writes no staticlibs', async () => {
    const work = makeTempDir('hig-prebuilt-tamper-');
    const cacheRoot = path.join(work, 'cache');
    const { archiveBytes, fileHashes } = buildTestArchive(work);

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/gzip' });
      res.end(archiveBytes);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('expected TCP port');
    const url = `http://127.0.0.1:${addr.port}/tampered.tar.gz`;

    try {
      const vp = path.join(work, 'vp');
      mkdirSync(vp, { recursive: true });
      writeFileSync(
        path.join(vp, 'prebuilt-manifest.json'),
        JSON.stringify({
          version: '0.17.0',
          asset: 'tampered.tar.gz',
          url,
          sha256: '0'.repeat(64),
          files: fileHashes,
        }),
      );

      await expect(
        ensurePrebuilt({ platform: 'android', viewportDir: vp, cacheRoot, allowLocalHttp: true }),
      ).rejects.toThrow(/SHA-256 mismatch/);
      expect(existsSync(path.join(vp, 'android/prebuilt/arm64-v8a/libhig_gpu.a'))).toBe(false);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('respects HIG_VIEWPORT_SKIP_DOWNLOAD=1 for offline fallback builds', async () => {
    const work = makeTempDir('hig-prebuilt-skip-');
    process.env.HIG_VIEWPORT_SKIP_DOWNLOAD = '1';
    const result = await ensurePrebuilt({ platform: 'all', viewportDir: work, cacheRoot: path.join(work, 'cache') });
    expect(result).toEqual({ status: 'skipped', copied: 0 });
  });

  it('rejects prototype keys as platform names', async () => {
    await expect(
      ensurePrebuilt({ platform: 'toString' as never, viewportDir: makeTempDir('hig-prebuilt-proto-') }),
    ).rejects.toThrow(/Unsupported platform/);
  });

  it('passes --no-llvm-bc to Apple nm for iOS staticlibs so Xcode LLVM does not parse newer Rust bitcode', () => {
    expect(nmArgsForPlatform('/tmp/libhig_gpu.a', 'ios')).toEqual([
      '--no-llvm-bc',
      '-g',
      '--defined-only',
      '/tmp/libhig_gpu.a',
    ]);
    expect(nmArgsForPlatform('/tmp/libhig_gpu.a', 'android')).toEqual(['-g', '--defined-only', '/tmp/libhig_gpu.a']);
  });
});
