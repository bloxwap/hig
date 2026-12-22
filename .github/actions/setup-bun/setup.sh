#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
: "${GITHUB_PATH:?GITHUB_PATH is required}"

bun_version='1.4.2'
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    package='@oven/bun-darwin-aarch64'
    expected_sha256='35d20dd0263e5c950194434b925454fdfa9ba6e4467da960410fa05b08a7a5b5'
    ;;
  Linux-x86_64)
    package='@oven/bun-linux-x64'
    expected_sha256='a83d263767d839e4d2649ca8e35d07159c7afc99afdc96d731ced29e056dda0c'
    ;;
  *) echo 'Unsupported Bun runner platform' >&2; exit 1 ;;
esac

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

verify_bun_binary() {
  local bin="$1"
  [ -x "$bin" ] || return 1
  local actual_sha256
  actual_sha256=$(sha256_file "$bin")
  [ "$actual_sha256" = "$expected_sha256" ] || return 1
  [ "$("$bin" --version 2>/dev/null || true)" = "$bun_version" ]
}

# Runner services can share a home directory. Never install into ~/.bun/bin.
# Atomically cache the pinned Bun package under ~/Library/Caches/bloxwap-hig/bun-1.4.2
# and expose job-local symlinks under $RUNNER_TEMP/hig-bun/bin after SHA-256 verification.
cache_dir="${HIG_BUN_CACHE_DIR:-$HOME/Library/Caches/bloxwap-hig/bun-${bun_version}}"
cached_bin="$cache_dir/node_modules/$package/bin/bun"
bun_bin=''

if [ "${HIG_BUN_CACHE_DISABLE:-0}" != '1' ] && verify_bun_binary "$cached_bin"; then
  bun_bin="$cached_bin"
else
  install_dir=$(mktemp -d "$RUNNER_TEMP/hig-bun-install.XXXXXX")
  npm install --prefix "$install_dir" --ignore-scripts --no-audit --no-fund --package-lock=false "$package@$bun_version"
  installed_bin="$install_dir/node_modules/$package/bin/bun"
  if ! verify_bun_binary "$installed_bin"; then
    actual=$(sha256_file "$installed_bin" 2>/dev/null || echo 'missing')
    echo "Bun $bun_version SHA-256 verification failed: expected $expected_sha256 got $actual" >&2
    exit 1
  fi
  bun_bin="$installed_bin"

  if [ "${HIG_BUN_CACHE_DISABLE:-0}" != '1' ]; then
    cache_parent=$(dirname "$cache_dir")
    cache_name=$(basename "$cache_dir")
    if mkdir -p "$cache_parent" 2>/dev/null; then
      stage=$(mktemp -d "$cache_parent/.tmp-bun.XXXXXX" 2>/dev/null || true)
      if [ -n "$stage" ]; then
        # Match the final basename so `mv -n` into $cache_parent/ atomically renames
        # on the same filesystem without nesting if another runner populated it first.
        if cp -R "$install_dir" "$stage/$cache_name" 2>/dev/null; then
          mv -n "$stage/$cache_name" "$cache_parent/" 2>/dev/null || true
        fi
        rm -rf "$stage" || true
      fi
      if verify_bun_binary "$cached_bin"; then
        bun_bin="$cached_bin"
        rm -rf "$install_dir" || true
      fi
    fi
  fi
fi

bin_dir="$RUNNER_TEMP/hig-bun/bin"
mkdir -p "$bin_dir"
ln -sf "$bun_bin" "$bin_dir/bun"
ln -sf "$bun_bin" "$bin_dir/bunx"
verify_bun_binary "$bin_dir/bun"
echo "$bin_dir" >> "$GITHUB_PATH"
