#!/usr/bin/env bash
# Build and install the Codekin desktop app for the current Linux user
# (tested on Omarchy / Arch, aarch64 and x86_64).
#
#   desktop/scripts/install-linux.sh            # build, then install
#   desktop/scripts/install-linux.sh --no-build # install the existing release build
#   desktop/scripts/install-linux.sh --uninstall
#
# Prerequisites: Rust and Node 24 on PATH (e.g. `mise use -g rust node@24`), and
# webkit2gtk-4.1, gtk3, libayatana-appindicator, librsvg (Arch: pacman -S
# webkit2gtk-4.1 libayatana-appindicator librsvg).
#
# Layout (the same one a .deb uses, relative to the install prefix, so Tauri
# finds its resources at <bin>/../lib/Codekin):
#
#   ~/.local/share/codekin-desktop/<version>-<time>/bin/codekin-desktop   the shell
#   ~/.local/share/codekin-desktop/<version>-<time>/bin/node              bundled Node (sidecar)
#   ~/.local/share/codekin-desktop/<version>-<time>/lib/Codekin/codekin/  server payload
#   ~/.local/share/codekin-desktop/current -> <version>-<time>            (each install is new;
#                                                                          the two newest are kept)
#   ~/.local/bin/codekin-desktop                                   launcher wrapper
#   ~/.local/share/applications/codekin-desktop.desktop            app launcher + codekin:// handler
#   ~/.local/share/icons/hicolor/{128x128,256x256}/apps/codekin-desktop.png
#   ~/.config/omarchy/themed/codekin.json.tpl (Omarchy only)               System theme palette
#
# Nothing here enables autostart; use "Open at Login" in the tray menu.
# Your data (~/.config/codekin, ~/.codekin, ~/.config/ai.codekin.desktop) is
# never touched, not even by --uninstall.
set -euo pipefail

DESKTOP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$DESKTOP_DIR/.." && pwd)"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
BIN_HOME="$HOME/.local/bin"
APP_ROOT="$DATA_HOME/codekin-desktop"
DESKTOP_FILE="$DATA_HOME/applications/codekin-desktop.desktop"
WRAPPER="$BIN_HOME/codekin-desktop"

log() { printf '[install-linux] %s\n' "$*" >&2; }
die() { log "error: $*"; exit 1; }

[ "$(uname -s)" = Linux ] || die "this script installs the Linux app; on macOS use \`npm run build\` in desktop/"

build=1
case "${1:-}" in
  --no-build) build=0 ;;
  --uninstall)
    tpl="$HOME/.config/omarchy/themed/codekin.json.tpl"
    if [ -f "$tpl" ] && cmp -s "$DESKTOP_DIR/linux/omarchy/codekin.json.tpl" "$tpl"; then rm -f "$tpl"; fi
    rm -rf "$APP_ROOT" "$WRAPPER" "$DESKTOP_FILE" \
      "$DATA_HOME/icons/hicolor/128x128/apps/codekin-desktop.png" \
      "$DATA_HOME/icons/hicolor/256x256/apps/codekin-desktop.png"
    command -v update-desktop-database >/dev/null && update-desktop-database "$DATA_HOME/applications" || true
    log "uninstalled (your Codekin data and settings were kept)"
    exit 0 ;;
  "") ;;
  *) die "unknown argument: $1" ;;
esac

version="$(node -p "require('$REPO_ROOT/package.json').version")"
release="$DESKTOP_DIR/src-tauri/target/release"

if [ "$build" = 1 ]; then
  for tool in node npm cargo pkg-config; do
    command -v "$tool" >/dev/null || die "$tool is not on PATH"
  done
  pkg-config --exists webkit2gtk-4.1 || die "webkit2gtk-4.1 development files are missing"
  log "building Codekin $version (frontend, server, payload, shell)"
  (cd "$REPO_ROOT" && npm ci --no-audit --no-fund && npm ci --prefix server --no-audit --no-fund \
    && npm run build && npx tsc -p server/tsconfig.json)
  # `tauri build` runs bundle-server (payload + smoke test) first: beforeBuildCommand.
  (cd "$DESKTOP_DIR" && npm ci --no-audit --no-fund && npx tauri build --no-bundle)
fi

for f in "$release/codekin-desktop" "$release/node" "$DESKTOP_DIR/build/codekin/bin/codekin.mjs"; do
  [ -e "$f" ] || die "$f is missing: run without --no-build"
done

# Each install gets its own directory, so a running copy is never touched:
# restart Codekin to switch to the new one.
build_id="$version-$(date +%Y%m%d%H%M%S)"
dest="$APP_ROOT/$build_id"
tmp="$APP_ROOT/.$build_id.partial"
rm -rf "$tmp"
mkdir -p "$tmp/bin" "$tmp/lib/Codekin"
install -m 755 "$release/codekin-desktop" "$tmp/bin/codekin-desktop"
install -m 755 "$release/node" "$tmp/bin/node"
cp -a "$DESKTOP_DIR/build/codekin" "$tmp/lib/Codekin/codekin"
mv "$tmp" "$dest"
ln -sfn "$build_id" "$APP_ROOT/current"
log "installed $dest"

mkdir -p "$BIN_HOME"
cat > "$WRAPPER" <<'EOF'
#!/bin/sh
# Codekin desktop launcher (installed by desktop/scripts/install-linux.sh).
# A shell or IDE terminal can leak Node-specific settings into the app's server.
unset NODE_ENV NODE_OPTIONS ELECTRON_RUN_AS_NODE
exec "${XDG_DATA_HOME:-$HOME/.local/share}/codekin-desktop/current/bin/codekin-desktop" "$@"
EOF
chmod 755 "$WRAPPER"

for size in 128x128:128x128.png 256x256:128x128@2x.png; do
  dir="$DATA_HOME/icons/hicolor/${size%%:*}/apps"
  mkdir -p "$dir"
  install -m 644 "$DESKTOP_DIR/src-tauri/icons/${size#*:}" "$dir/codekin-desktop.png"
done

mkdir -p "$(dirname "$DESKTOP_FILE")"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Codekin
Comment=Claude Code sessions, on this computer or a Codekin server
Exec=$WRAPPER %u
Icon=codekin-desktop
Terminal=false
Categories=Development;
MimeType=x-scheme-handler/codekin;
StartupWMClass=codekin-desktop
EOF
command -v update-desktop-database >/dev/null && update-desktop-database "$DATA_HOME/applications" || true
command -v xdg-mime >/dev/null && xdg-mime default codekin-desktop.desktop x-scheme-handler/codekin || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$DATA_HOME/icons/hicolor" 2>/dev/null || true

# Omarchy: render Codekin's palette on every theme change, for the UI's System
# theme (docs/SYSTEM-THEME.md). A template you've edited is kept.
if [ -d "$HOME/.config/omarchy" ] && command -v omarchy >/dev/null; then
  tpl_src="$DESKTOP_DIR/linux/omarchy/codekin.json.tpl"
  tpl_dest="$HOME/.config/omarchy/themed/codekin.json.tpl"
  rendered="${XDG_STATE_HOME:-$HOME/.local/state}/omarchy/current/theme/codekin.json"
  if [ -f "$tpl_dest" ] && ! cmp -s "$tpl_src" "$tpl_dest"; then
    log "keeping your edited $tpl_dest (the shipped one is $tpl_src)"
  else
    mkdir -p "$(dirname "$tpl_dest")"
    install -m 644 "$tpl_src" "$tpl_dest"
    if [ ! -f "$rendered" ] || ! grep -q '"neutral"' "$rendered"; then
      log "rendering the current Omarchy theme for Codekin (omarchy theme refresh)"
      omarchy theme refresh >/dev/null 2>&1 || log "run \`omarchy theme refresh\` to apply the Omarchy theme to Codekin"
    fi
  fi
fi

# Keep the two newest installs, and any a running Codekin uses.
running=""
for pid in $(pgrep -x codekin-desktop || true); do
  running="$running $(readlink -f "/proc/$pid/exe" 2>/dev/null | sed 's| (deleted)$||')"
done
for old in $(ls -1d "$APP_ROOT"/[0-9]* 2>/dev/null | sort -V | head -n -2); do
  case "$running" in *"$old/"*) continue ;; esac
  rm -rf "$old"
done
if [ -n "${running// /}" ]; then
  log "Codekin is running: quit and reopen it to use the new install"
fi

log "done: launch Codekin from your app launcher, or run codekin-desktop"
