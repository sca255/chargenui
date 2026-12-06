#!/usr/bin/env bash
# ==============================================================================
# CharGen Harness - Native Desktop Client Launcher
# Runs the PySide6 / QML native desktop app, auto-connecting to the Bun engine.
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_ROOT"

echo "=================================================="
echo "⚡ Starting CharGen Harness Desktop (PySide6 / QML)"
echo "=================================================="

# Check Python3
if ! command -v python3 &>/dev/null; then
    echo "❌ Python 3 is not found. Please install python3."
    exit 1
fi

# Check PySide6
if ! python3 -c "import PySide6" &>/dev/null; then
    echo "❌ PySide6 is not found in Python 3."
    echo "   Please install it with: pip install PySide6 requests"
    exit 1
fi

echo "✓ PySide6 detected: $(python3 -c "import PySide6; print(PySide6.__version__)")"

# shellcheck source=../scripts/launcher_keys.sh
source "$PROJECT_ROOT/scripts/launcher_keys.sh"
setup_launcher_tty

# Auto-start Bun backend engine if not already active on port 3333
AUTO_BACKEND_PID=""
if ! command -v curl &>/dev/null || ! curl -s http://localhost:3333/api/health &>/dev/null; then
    if command -v bun &>/dev/null; then
        echo "⚡ Backend engine is not running on :3333. Auto-starting Bun backend..."
        bun run src/server.ts > >(awk -v tag="[chargenui]" '{ print tag, $0; fflush() }') 2>&1 &
        AUTO_BACKEND_PID=$!
        sleep 0.8
    fi
fi

DESKTOP_PID=""
cleanup() {
    restore_launcher_tty
    if [ -n "$DESKTOP_PID" ] && kill -0 "$DESKTOP_PID" 2>/dev/null; then
        kill "$DESKTOP_PID" 2>/dev/null || true
    fi
    if [ -n "$AUTO_BACKEND_PID" ] && kill -0 "$AUTO_BACKEND_PID" 2>/dev/null; then
        echo ""
        echo "🛑 Stopping auto-started backend engine..."
        kill "$AUTO_BACKEND_PID" 2>/dev/null || true
    fi
}
trap cleanup EXIT INT TERM

echo "✓ Launching Native Desktop Studio..."
echo "⌨️  Hotkeys: Ctrl+Q (stop server+prompt) | Ctrl+R (restart server) | Ctrl+S (start ignored) | Ctrl+A (restart all) | Ctrl+Shift+Q/Q (quit all) | Ctrl+Shift+R/R (fuzzy restart)"

export QT_QUICK_CONTROLS_STYLE="${QT_QUICK_CONTROLS_STYLE:-Basic}"
python3 "$SCRIPT_DIR/app.py" "$@" > >(awk -v tag="[desktop]" '{ print tag, $0; fflush() }') 2>&1 &
DESKTOP_PID=$!

restart_desktop() {
    if [ -n "$DESKTOP_PID" ] && kill -0 "$DESKTOP_PID" 2>/dev/null; then
        kill "$DESKTOP_PID" 2>/dev/null || true
        wait "$DESKTOP_PID" 2>/dev/null || true
    fi
    echo "🔄 Restarting [desktop]..."
    python3 "$SCRIPT_DIR/app.py" "$@" > >(awk -v tag="[desktop]" '{ print tag, $0; fflush() }') 2>&1 &
    DESKTOP_PID=$!
}

restart_backend() {
    if [ -n "$AUTO_BACKEND_PID" ] && kill -0 "$AUTO_BACKEND_PID" 2>/dev/null; then
        kill "$AUTO_BACKEND_PID" 2>/dev/null || true
        wait "$AUTO_BACKEND_PID" 2>/dev/null || true
    fi
    if command -v bun &>/dev/null; then
        echo "🔄 Restarting [chargenui]..."
        bun run src/server.ts > >(awk -v tag="[chargenui]" '{ print tag, $0; fflush() }') 2>&1 &
        AUTO_BACKEND_PID=$!
    fi
}

while true; do
    key_action="$(read_launcher_key)"
    case "$key_action" in
        CTRL_Q)
            if [ -n "$AUTO_BACKEND_PID" ] && kill -0 "$AUTO_BACKEND_PID" 2>/dev/null; then
                kill "$AUTO_BACKEND_PID" 2>/dev/null || true
                wait "$AUTO_BACKEND_PID" 2>/dev/null || true
                echo ""
                echo "🛑 [chargenui] stopped via Ctrl+Q."
                printf "Restart [chargenui]? [R]estart, [C]ontinue ignoring, or [Q]uit all? (r/c/q): "
                read -r choice < /dev/tty 2>/dev/null || choice="q"
                case "$choice" in
                    r|R) restart_backend ;;
                    c|C) AUTO_BACKEND_PID="" ;;
                    *) exit 0 ;;
                esac
            fi
            ;;
        CTRL_R)
            restart_backend
            ;;
        CTRL_S)
            started_any=false
            if [ -z "$AUTO_BACKEND_PID" ]; then
                restart_backend
                started_any=true
            fi
            if [ -z "$DESKTOP_PID" ]; then
                restart_desktop
                started_any=true
            fi
            if [ "$started_any" = false ]; then
                echo "ℹ️  All apps are already running."
            fi
            ;;
        CTRL_A)
            echo ""
            echo "🔄 Restarting ALL apps (Ctrl+A)..."
            restart_backend
            restart_desktop
            ;;
        CTRL_SHIFT_Q)
            echo ""
            printf "⚠️  Close and quit ALL apps? (y/N): "
            read -r confirm < /dev/tty 2>/dev/null || confirm="n"
            if [[ "$confirm" =~ ^[Yy]$ ]]; then
                exit 0
            fi
            ;;
        CTRL_SHIFT_R)
            echo ""
            printf "🔍 Restart which app (chargenui, desktop)? "
            read -r query < /dev/tty 2>/dev/null || query=""
            matched="$(fuzzy_match_app "$query" "chargenui" "desktop" || true)"
            if [ "$matched" = "chargenui" ]; then
                restart_backend
            elif [ "$matched" = "desktop" ]; then
                restart_desktop
            else
                echo "❌ No app matched '$query'."
            fi
            ;;
    esac
    if [ -n "$DESKTOP_PID" ] && ! kill -0 "$DESKTOP_PID" 2>/dev/null; then
        if [ -z "$AUTO_BACKEND_PID" ]; then
            exit 0
        fi
        echo ""
        echo "⚠️  [desktop] has exited (PID $DESKTOP_PID)."
        printf "Choose: [R]estart desktop, [C]ontinue ignoring, or [Q]uit all apps? (r/c/q): "
        if ! read -r choice < /dev/tty 2>/dev/null; then
            choice="q"
        fi
        case "$choice" in
            r|R)
                echo "🔄 Restarting [desktop]..."
                python3 "$SCRIPT_DIR/app.py" "$@" > >(awk -v tag="[desktop]" '{ print tag, $0; fflush() }') 2>&1 &
                DESKTOP_PID=$!
                ;;
            c|C)
                echo "⏭️  Ignoring [desktop] and continuing..."
                DESKTOP_PID=""
                ;;
            *)
                echo "🛑 Closing all apps..."
                exit 0
                ;;
        esac
    fi
    if [ -n "$AUTO_BACKEND_PID" ] && ! kill -0 "$AUTO_BACKEND_PID" 2>/dev/null; then
        echo ""
        echo "⚠️  [chargenui] has exited (PID $AUTO_BACKEND_PID)."
        printf "Choose: [R]estart chargenui, [C]ontinue ignoring, or [Q]uit all apps? (r/c/q): "
        if ! read -r choice < /dev/tty 2>/dev/null; then
            choice="q"
        fi
        case "$choice" in
            r|R)
                echo "🔄 Restarting [chargenui]..."
                bun run src/server.ts > >(awk -v tag="[chargenui]" '{ print tag, $0; fflush() }') 2>&1 &
                AUTO_BACKEND_PID=$!
                ;;
            c|C)
                echo "⏭️  Ignoring [chargenui] and continuing..."
                AUTO_BACKEND_PID=""
                ;;
            *)
                echo "🛑 Closing all apps..."
                exit 0
                ;;
        esac
    fi
    [ -z "$DESKTOP_PID" ] && [ -z "$AUTO_BACKEND_PID" ] && exit 0
done
