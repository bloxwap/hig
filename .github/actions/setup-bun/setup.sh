#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
: "${GITHUB_PATH:?GITHUB_PATH is required}"

bun_version='1.4.2'
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) package='@oven/bun-darwin-aarch64' ;;
  Linux-x86_64) package='@oven/bun-linux-x64' ;;
  *) echo 'Unsupported Bun runner platform' >&2; exit 1 ;;
esac

# Runner services can share a home directory. Never install into ~/.bun/bin.
# Atomically cache the pinned Bun package under ~/Library/Caches/bloxwap-hig/bun-1.4.2
# and expose job-local symlinks under $RUNNER_TEMP/hig-bun/bin.
cache_dir="${HIG_BUN_CACHE_DIR:-$HOME/Library/Caches/bloxwap-hig/bun-${bun_version}}"
cached_bin="$cache_dir/node_modules/$package/bin/bun"
bun_bin=''

if [ -x "$cached_bin" ] && [ "$("$cached_bin" --version 2>/dev/null || true)" = "$bun_version" ]; then
  bun_bin="$cached_bin"
else
  install_dir=$(mktemp -d "$RUNNER_TEMP/hig-bun-install.XXXXXX")
  npm install --prefix "$install_dir" --ignore-scripts --no-audit --no-fund --package-lock=false "$package@$bun_version"
  installed_bin="$install_dir/node_modules/$package/bin/bun"
  test "$("$installed_bin" --version)" = "$bun_version"
  bun_bin="$installed_bin"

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
    if [ -x "$cached_bin" ] && [ "$("$cached_bin" --version 2>/dev/null || true)" = "$bun_version" ]; then
      bun_bin="$cached_bin"
      rm -rf "$install_dir" || true
    fi
  fi
fi

bin_dir="$RUNNER_TEMP/hig-bun/bin"
mkdir -p "$bin_dir"
ln -sf "$bun_bin" "$bin_dir/bun"
ln -sf "$bin_dir/bun" "$bin_dir/bunx"
test "$("$bin_dir/bun" --version)" = "$bun_version"
echo "$bin_dir" >> "$GITHUB_PATH"
