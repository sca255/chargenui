#!/usr/bin/env bash
# ==========================================================
#   🔮 CHARGEN HARNESS: Native Android / Termux Launcher
# ==========================================================
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$DIR"

IS_TERMUX=false
TERMUX_BUN_METHOD=""
TERMUX_BUN_PATH=""

if [[ -n "${TERMUX_VERSION:-}" ]] || [[ -n "${PREFIX:-}" && -d "/data/data/com.termux" ]]; then
  IS_TERMUX=true
fi

# Ensure TMPDIR is set (Android has no root /tmp)
if [[ "$IS_TERMUX" == true ]]; then
  export TMPDIR="${TMPDIR:-${PREFIX:-/data/data/com.termux/files/usr}/tmp}"
else
  export TMPDIR="${TMPDIR:-/tmp}"
fi
mkdir -p "$TMPDIR"

# Strictly bind to localhost on Android
export HOST="${HOST:-127.0.0.1}"

_resolve_bun() {
  export BUN_INSTALL="${BUN_INSTALL:-$HOME/.bun}"
  export PATH="$BUN_INSTALL/bin:$PATH"

  local candidates=()
  local found
  found="$(command -v bun 2>/dev/null || true)"
  [[ -n "$found" ]] && candidates+=("$found")
  candidates+=(
    "$BUN_INSTALL/bin/bun"
    "$HOME/.bun/bin/bun"
  )

  for try in "${candidates[@]}"; do
    [[ -x "$try" ]] || continue

    if [[ "$IS_TERMUX" == true ]]; then
      # Tier 1: Native or bun-termux wrapper
      if ("$try" --version) &>/dev/null 2>&1; then
        TERMUX_BUN_METHOD="direct"
        TERMUX_BUN_PATH="$try"
        return 0
      fi
      # Tier 2: glibc-runner (grun)
      if command -v grun &>/dev/null && (grun "$try" --version) &>/dev/null 2>&1; then
        TERMUX_BUN_METHOD="grun"
        TERMUX_BUN_PATH="$try"
        return 0
      fi
      # Tier 3: proot with explicit glibc linker
      local glibc_ld="${PREFIX:-}/glibc/lib/ld-linux-aarch64.so.1"
      if [[ -x "$glibc_ld" ]] && command -v proot &>/dev/null \
         && (proot --link2symlink -0 "$glibc_ld" --library-path "${PREFIX}/glibc/lib" "$try" --version) &>/dev/null 2>&1; then
        TERMUX_BUN_METHOD="proot"
        TERMUX_BUN_PATH="$try"
        return 0
      fi
      continue
    fi

    TERMUX_BUN_PATH="$try"
    return 0
  done
  return 1
}

_bun() {
  if [[ "$IS_TERMUX" == true && -n "$TERMUX_BUN_PATH" ]]; then
    case "$TERMUX_BUN_METHOD" in
      direct) "$TERMUX_BUN_PATH" "$@" ;;
      grun)   grun "$TERMUX_BUN_PATH" "$@" ;;
      proot)  proot --link2symlink -0 "${PREFIX}/glibc/lib/ld-linux-aarch64.so.1" --library-path "${PREFIX}/glibc/lib" "$TERMUX_BUN_PATH" "$@" ;;
      *)      "$TERMUX_BUN_PATH" "$@" ;;
    esac
  else
    bun "$@"
  fi
}

START_COMFY_CLI=false

show_help() {
  echo "🔮 CharGen Harness — Android / Termux Launcher"
  echo ""
  echo "Usage: ./scripts/termux-start.sh [options]"
  echo ""
  echo "Options:"
  echo "  (no args)           Start CharGen Web Server at http://127.0.0.1:3333 (default)"
  echo "  --comfy-cli, --cli  Launch ComClientCLI headless daemon alongside Web UI"
  echo "  -h, --help          Show this help message"
  echo ""
  echo "Note: PySide6/QML desktop GUIs (--desktop, --comfy, --idea, --all) are not supported on Android."
  exit 0
}

for arg in "$@"; do
  case "$arg" in
    --comfy-cli|--cli)
      START_COMFY_CLI=true
      ;;
    --desktop|--studio|--gui|--qml|--comfy|--comfyclient|--idea|--idea-forge|--forge|--all)
      echo "❌ Error: '$arg' requires PySide6/QML desktop GUI, which is not supported on Android/Termux."
      echo "Use './start.sh' (Web UI) or './start.sh --cli' (Web UI + ComClientCLI) instead."
      exit 1
      ;;
    -h|--help)
      show_help
      ;;
    *)
      echo "Unknown option: $arg"
      echo "Run './scripts/termux-start.sh --help' for usage."
      exit 1
      ;;
  esac
done

if ! _resolve_bun; then
  echo "❌ Error: Could not find a working Bun runtime."
  echo "Please install Bun (and glibc-runner on Termux) before running CharGen Harness."
  exit 1
fi

echo "=========================================================="
echo "  🔮 CHARGEN HARNESS (Termux / Android)"
if [[ "$IS_TERMUX" == true ]]; then
  echo "  Runtime: $TERMUX_BUN_PATH (via $TERMUX_BUN_METHOD)"
else
  echo "  Runtime: $TERMUX_BUN_PATH"
fi
echo "  Socket Dir: $TMPDIR"
echo "=========================================================="

if [ "$START_COMFY_CLI" = false ]; then
  echo "Starting CharGen Web Server at http://127.0.0.1:3333..."
  exec _bun run src/server.ts
fi

# Multi-component mode: Web Server + ComClientCLI daemon
CHILD_PIDS=()
SERVER_PID=""

cleanup() {
  echo ""
  echo "🛑 Shutting down CharGen services..."
  for pid in "${CHILD_PIDS[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
  exit 0
}
trap cleanup SIGINT SIGTERM EXIT

if [ -x "./comclientcli/run.sh" ]; then
  echo "⚡ Launching ComClientCLI daemon (Diffusion Sidecar)..."
  ./comclientcli/run.sh daemon > /dev/null 2>&1 &
  CHILD_PIDS+=($!)
else
  echo "⚠️  Warning: ./comclientcli/run.sh not found; skipping ComClientCLI daemon."
fi

echo "🚀 Starting CharGen Engine backend..."
_bun run src/server.ts &
SERVER_PID=$!

wait "$SERVER_PID"
