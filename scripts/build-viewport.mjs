import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const HIG_ROOT = path.join(REPO_ROOT, 'packages', 'hig');
const RUST_DIR = path.join(HIG_ROOT, 'rust');
const CARGO_MANIFEST = path.join(RUST_DIR, 'Cargo.toml');
const TARGET_DIR = process.env.CARGO_TARGET_DIR || path.join(RUST_DIR, 'target');
const VIEWPORT_ROOT = path.join(HIG_ROOT, 'viewport');

const WASM_TARGET = 'wasm32-unknown-unknown';
const MOBILE_TARGETS = [
  {
    triple: 'aarch64-apple-ios',
    platform: 'ios',
    outSubdir: 'aarch64-apple-ios',
    artifact: 'libhig_gpu.a',
  },
  {
    triple: 'aarch64-apple-ios-sim',
    platform: 'ios',
    outSubdir: 'aarch64-apple-ios-sim',
    artifact: 'libhig_gpu.a',
  },
  {
    triple: 'aarch64-linux-android',
    platform: 'android',
    outSubdir: 'arm64-v8a',
    artifact: 'libhig_gpu.a',
  },
];

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    cwd: opts.cwd ?? RUST_DIR,
    env: opts.env ?? process.env,
    encoding: 'utf8',
    stdio: opts.stdio ?? 'inherit',
  });
}

function installedTargets() {
  const probe = spawnSync('rustup', ['target', 'list', '--installed'], { cwd: RUST_DIR, encoding: 'utf8' });
  if (probe.error || probe.status !== 0) return new Set();
  return new Set(
    (probe.stdout ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

function resolveAndroidNdkToolchain() {
  const sdkRoot =
    process.env.ANDROID_NDK_HOME ??
    process.env.ANDROID_NDK_LATEST_HOME ??
    process.env.ANDROID_NDK_ROOT ??
    (() => {
      const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? path.join(homedir(), 'Library', 'Android', 'sdk');
      const ndkBase = path.join(sdk, 'ndk');
      if (!existsSync(ndkBase)) return null;
      const versions = readdirSync(ndkBase).sort().reverse();
      return versions.length ? path.join(ndkBase, versions[0]) : null;
    })();
  if (!sdkRoot) return null;
  const hostTag = process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
  const binDir = path.join(sdkRoot, 'toolchains', 'llvm', 'prebuilt', hostTag, 'bin');
  const cc = path.join(binDir, 'aarch64-linux-android28-clang');
  const cxx = path.join(binDir, 'aarch64-linux-android28-clang++');
  const ar = path.join(binDir, 'llvm-ar');
  const ranlib = path.join(binDir, 'llvm-ranlib');
  const strip = path.join(binDir, 'llvm-strip');
  const nm = path.join(binDir, 'llvm-nm');
  if (!existsSync(cc) || !existsSync(ar)) return null;
  return { cc, cxx, ar, ranlib, strip, nm };
}

export function nmArgsForPlatform(archivePath, platform) {
  // Apple's llvm-nm reads embedded __LLVM,__bitcode sections in Rust's prebuilt compiler_builtins
  // objects by default, failing when rustc's LLVM version is newer than the runner's Xcode LLVM.
  // --no-llvm-bc reads the Mach-O symbol table directly.
  return platform === 'ios'
    ? ['--no-llvm-bc', '-g', '--defined-only', archivePath]
    : ['-g', '--defined-only', archivePath];
}

function countExportedHigSymbols(nmBin, archivePath, platform) {
  const res = spawnSync(nmBin, nmArgsForPlatform(archivePath, platform), {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`${nmBin} failed for ${archivePath}: ${res.stderr || res.error?.message || res.status}`);
  }
  const pattern = platform === 'ios' ? /\s[Tt]\s+_hig_/ : /\s[Tt]\s+hig_/;
  return (res.stdout ?? '').split(/\r?\n/).filter((line) => pattern.test(line)).length;
}

export function stripStaticlib(archivePath, platform, ndk = null) {
  const stripBin = platform === 'ios' ? 'strip' : ndk?.strip;
  const nmBin = platform === 'ios' ? 'nm' : ndk?.nm;
  const stripArgs = platform === 'ios' ? ['-S', '-x', archivePath] : ['--strip-unneeded', archivePath];
  if (!stripBin || !nmBin || (platform === 'android' && (!existsSync(stripBin) || !existsSync(nmBin)))) {
    throw new Error(`Strip/nm toolchain not found for ${platform} staticlib: ${archivePath}`);
  }
  const before = countExportedHigSymbols(nmBin, archivePath, platform);
  const res = spawnSync(stripBin, stripArgs, { encoding: 'utf8', stdio: 'inherit' });
  if (res.status !== 0) {
    throw new Error(`${stripBin} failed for ${archivePath} (exit ${res.status})`);
  }
  const after = countExportedHigSymbols(nmBin, archivePath, platform);
  if (before === 0 || after !== before) {
    throw new Error(`Exported hig_* symbol count mismatch after stripping ${archivePath}: before=${before}, after=${after}`);
  }
  return { before, after };
}

function buildWasm(targets) {
  if (!targets.has(WASM_TARGET)) {
    throw new Error(`Rust target ${WASM_TARGET} is not installed (run: rustup target add ${WASM_TARGET})`);
  }
  const hasWasmPack = spawnSync('wasm-pack', ['--version'], { encoding: 'utf8' }).status === 0;
  const outDir = path.join(VIEWPORT_ROOT, 'web', 'pkg');
  mkdirSync(outDir, { recursive: true });
  if (hasWasmPack) {
    const res = run('wasm-pack', [
      'build',
      path.join(RUST_DIR, 'hig-gpu'),
      '--target',
      'web',
      '--release',
      '--out-dir',
      outDir,
    ]);
    if (res.status !== 0) process.exit(res.status ?? 1);
    return;
  }
  const res = run('cargo', [
    'build',
    '--release',
    '--manifest-path',
    CARGO_MANIFEST,
    '-p',
    'hig-gpu',
    '--target',
    WASM_TARGET,
  ]);
  if (res.status !== 0) process.exit(res.status ?? 1);
}

function buildNativeHost() {
  const res = run('cargo', ['build', '--release', '--manifest-path', CARGO_MANIFEST, '-p', 'hig-gpu']);
  if (res.status !== 0) process.exit(res.status ?? 1);
}

function buildMobile(targets, { requireAll = false, locked = false, targetFilter = null } = {}) {
  const selected = targetFilter ? MOBILE_TARGETS.filter((spec) => spec.triple === targetFilter) : MOBILE_TARGETS;
  if (targetFilter && selected.length === 0) {
    throw new Error(`Unknown mobile Rust target: ${targetFilter}`);
  }
  for (const spec of selected) {
    if (!targets.has(spec.triple)) {
      const msg = `Rust target ${spec.triple} is not installed (run: rustup target add ${spec.triple})`;
      if (requireAll) throw new Error(msg);
      process.stdout.write(`Skipping ${spec.triple} (${msg})\n`);
      continue;
    }
    const env = { ...process.env };
    let ndk = null;
    if (spec.platform === 'ios') {
      env.IPHONEOS_DEPLOYMENT_TARGET = env.IPHONEOS_DEPLOYMENT_TARGET ?? '17.0';
    }
    if (spec.platform === 'android') {
      ndk = resolveAndroidNdkToolchain();
      if (!ndk) {
        const msg = `Android NDK clang toolchain not found for ${spec.triple} (set ANDROID_NDK_HOME or ANDROID_HOME)`;
        if (requireAll) throw new Error(msg);
        process.stdout.write(`Skipping ${spec.triple} (${msg})\n`);
        continue;
      }
      env.CC_aarch64_linux_android = ndk.cc;
      env.CXX_aarch64_linux_android = ndk.cxx;
      env.AR_aarch64_linux_android = ndk.ar;
      env.RANLIB_aarch64_linux_android = ndk.ranlib;
      env.CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = ndk.cc;
    }
    process.stdout.write(`Building hig-gpu (${spec.triple})...\n`);
    const cargoArgs = [
      'rustc',
      '--release',
      ...(locked ? ['--locked'] : []),
      '--manifest-path',
      CARGO_MANIFEST,
      '-p',
      'hig-gpu',
      '--target',
      spec.triple,
      '--lib',
      '--crate-type=staticlib',
    ];
    const res = run('cargo', cargoArgs, { env });
    if (res.status !== 0) process.exit(res.status ?? 1);

    const src = path.join(TARGET_DIR, spec.triple, 'release', spec.artifact);
    const destDir = path.join(VIEWPORT_ROOT, spec.platform, 'prebuilt', spec.outSubdir);
    mkdirSync(destDir, { recursive: true });
    const destPath = path.join(destDir, spec.artifact);
    copyFileSync(src, destPath);
    const { after: exportedCount } = stripStaticlib(destPath, spec.platform, ndk);
    process.stdout.write(`Copied & stripped ${path.relative(REPO_ROOT, destPath)} (${exportedCount} hig_* symbols preserved)\n`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const flags = new Set(argv);
  const targetIdx = argv.indexOf('--target');
  const targetFilter = targetIdx !== -1 ? argv[targetIdx + 1] ?? null : null;
  const targets = installedTargets();
  const requireAll = flags.has('--require-all');
  const locked = flags.has('--locked');

  if (flags.size === 0 || flags.has('--wasm')) buildWasm(targets);
  if (flags.has('--native-host')) buildNativeHost();
  if (flags.has('--mobile')) buildMobile(targets, { requireAll, locked, targetFilter });
}
