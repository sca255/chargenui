#!/usr/bin/env bash
# ==========================================================
#   🔮 CHARGEN HARNESS: Unified Launcher
# ==========================================================
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

# 1. If running inside Android Termux, delegate to Termux launcher
if [ -n "$TERMUX_VERSION" ] || [[ "$PREFIX" == *"com.termux"* ]]; then
    exec ./scripts/termux-start.sh "$@"
fi

# 2. Parse configurable frontend & companion sidecar parameters
START_COMFY_GUI=false
START_COMFY_CLI=false
START_DESKTOP_FRONTEND=false
START_IDEA=false

show_help() {
    echo "🔮 CharGen Harness Launcher"
    echo ""
    echo "Usage: ./start.sh [options]"
    echo ""
    echo "Frontend Options:"
    echo "  (no args)           Start backend with Web UI frontend at http://localhost:3333 (default)"
    echo "  --desktop, --gui    Add native PySide6/QML Desktop Studio frontend to launch list"
    echo ""
    echo "Companion Sidecars:"
    echo "  --all               Launch ALL companion sidecars (ComfyClient + Idea Forge) alongside Web UI"
    echo "  --comfy             Launch ComfyClient GUI (diffusion manager sidecar)"
    echo "  --comfy-cli, --cli  Launch ComClientCLI headless daemon (diffusion manager sidecar)"
    echo "  --idea, --forge     Launch Idea Forge Studio (psychometric brainstorming sidecar)"
    echo ""
    echo "Examples:"
    echo "  ./start.sh                       # Default: Web UI only"
    echo "  ./start.sh --all                 # Web UI + all sidecars (ComfyClient + Idea Forge)"
    echo "  ./start.sh --desktop             # Web UI + Native Desktop QML Studio frontend"
    echo "  ./start.sh --all --desktop       # Web UI + all sidecars + Native Desktop Studio"
    echo "  ./start.sh --desktop --comfy     # Web UI + Native Desktop Studio + ComfyClient"
    echo "  ./start.sh --cli                 # Web UI + headless ComClientCLI daemon (servers & Termux)"
    exit 0
}

for arg in "$@"; do
    case "$arg" in
        --all)
            START_COMFY_GUI=true
            START_IDEA=true
            ;;
        --desktop|--studio|--gui|--qml)
            START_DESKTOP_FRONTEND=true
            ;;
        --comfy|--comfyclient)
            START_COMFY_GUI=true
            ;;
        --comfy-cli|--cli)
            START_COMFY_CLI=true
            ;;
        --idea|--idea-forge|--forge)
            START_IDEA=true
            ;;
        -h|--help)
            show_help
            ;;
        *)
            echo "Unknown option: $arg"
            echo "Run './start.sh --help' for usage."
            exit 1
            ;;
    esac
done

# 3. Check Bun prerequisite
if ! command -v bun >/dev/null 2>&1; then
    echo "❌ Error: Bun is required to run CharGen Harness (https://bun.sh)."
    echo "Please install Bun: curl -fsSL https://bun.sh/install | bash"
    exit 1
fi

echo "=========================================================="
echo "  🔮 CHARGEN HARNESS: Uncensored RP & Vision Forge"
echo "=========================================================="

# 4. Auto-rebuild frontend bundle/HTML if missing or out-of-date
if [ ! -f "$DIR/src/public/dist/bundle.js" ] || [ -n "$(find "$DIR/src/public/js" "$DIR/src/public/partials" -newer "$DIR/src/public/dist/bundle.js" -print -quit 2>/dev/null)" ]; then
    echo "🔨 Rebuilding frontend (index.html & dist/bundle.js)..."
    bun run build
fi

# 5. Source shared hotkey & fuzzy matcher
# shellcheck source=scripts/launcher_keys.sh
source "$DIR/scripts/launcher_keys.sh"
setup_launcher_tty

# 5. Manage child processes & unified lifecycle
CHILD_PIDS=()
SERVER_PID=""

cleanup() {
    restore_launcher_tty
    echo ""
    echo "🛑 Shutting down CharGen services..."
    for pid in "${CHILD_PIDS[@]}"; do
        if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
            kill "$pid" 2>/dev/null || true
        fi
    done
    if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
        kill "$SERVER_PID" 2>/dev/null || true
    fi
    exit 0
}
trap cleanup SIGINT SIGTERM EXIT

echo "⌨️  Hotkeys: Ctrl+Q (stop server+prompt) | Ctrl+R (restart server) | Ctrl+S (start ignored) | Ctrl+A (restart all) | Ctrl+Shift+Q/Q (quit all) | Ctrl+Shift+R/R (fuzzy restart)"

# Start requested companion sidecars first
APP_TAGS=()
APP_PIDS=()
APP_CMDS=()

launch_prefixed() {
    local tag="$1"
    local cmd_str="$2"
    shift 2
    "$@" > >(awk -v tag="[$tag]" '{ print tag, $0; fflush() }') 2>&1 &
    local pid=$!
    CHILD_PIDS+=("$pid")
    APP_TAGS+=("$tag")
    APP_PIDS+=("$pid")
    APP_CMDS+=("$cmd_str")
}

if [ "$START_COMFY_GUI" = true ]; then
    echo "🎨 Launching ComfyClient GUI (Diffusion Sidecar)..."
    launch_prefixed "comfyclient" "./comfyclient/run.sh" ./comfyclient/run.sh
fi

if [ "$START_COMFY_CLI" = true ]; then
    echo "⚡ Launching ComClientCLI daemon (Diffusion Sidecar)..."
    launch_prefixed "comclientcli" "./comclientcli/run.sh daemon" ./comclientcli/run.sh daemon
fi

if [ "$START_IDEA" = true ]; then
    echo "✨ Launching Idea Forge Studio (Brainstorming Sidecar)..."
    launch_prefixed "idea-forge" "./idea_generator/run.sh" ./idea_generator/run.sh
fi

echo "🚀 Starting CharGen Engine backend..."
launch_prefixed "chargenui" "bun run src/server.ts" bun run src/server.ts
SERVER_PID="${APP_PIDS[-1]}"

if [ "$START_DESKTOP_FRONTEND" = true ]; then
    sleep 0.6
    echo "🖥️  Launching Native Desktop Studio (PySide6 / QML Frontend)..."
    launch_prefixed "desktop" "./desktop/run.sh" ./desktop/run.sh
fi

restart_app_by_index() {
    local idx="$1"
    local tag="${APP_TAGS[$idx]}"
    local cmd="${APP_CMDS[$idx]}"
    local old_pid="${APP_PIDS[$idx]}"
    if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
        kill "$old_pid" 2>/dev/null || true
        wait "$old_pid" 2>/dev/null || true
    fi
    echo "🔄 Restarting [$tag]..."
    # shellcheck disable=SC2086
    $cmd > >(awk -v tag="[$tag]" '{ print tag, $0; fflush() }') 2>&1 &
    local new_pid=$!
    CHILD_PIDS+=("$new_pid")
    APP_PIDS[$idx]="$new_pid"
    if [ "$tag" = "chargenui" ]; then
        SERVER_PID="$new_pid"
    fi
}

find_app_index() {
    local target="$1"
    for idx in "${!APP_TAGS[@]}"; do
        if [ "${APP_TAGS[$idx]}" = "$target" ]; then
            echo "$idx"
            return 0
        fi
    done
    return 1
}

# Monitor all launched apps & terminal hotkeys
while [ "${#APP_PIDS[@]}" -gt 0 ]; do
    key_action="$(read_launcher_key)"
    case "$key_action" in
        CTRL_Q)
            srv_idx="$(find_app_index "chargenui" || true)"
            if [ -n "$srv_idx" ] && [ -n "${APP_PIDS[$srv_idx]}" ]; then
                kill "${APP_PIDS[$srv_idx]}" 2>/dev/null || true
                wait "${APP_PIDS[$srv_idx]}" 2>/dev/null || true
                echo ""
                echo "🛑 [chargenui] stopped via Ctrl+Q."
                printf "Restart [chargenui]? [R]estart, [C]ontinue ignoring, or [Q]uit all? (r/c/q): "
                read -r choice < /dev/tty 2>/dev/null || choice="q"
                case "$choice" in
                    r|R) restart_app_by_index "$srv_idx" ;;
                    c|C) APP_PIDS[$srv_idx]="" ;;
                    *) exit 0 ;;
                esac
            fi
            ;;
        CTRL_R)
            srv_idx="$(find_app_index "chargenui" || true)"
            [ -n "$srv_idx" ] && restart_app_by_index "$srv_idx"
            ;;
        CTRL_S)
            stopped_tags=()
            stopped_idxs=()
            for idx in "${!APP_TAGS[@]}"; do
                if [ -z "${APP_PIDS[$idx]}" ]; then
                    stopped_tags+=("${APP_TAGS[$idx]}")
                    stopped_idxs+=("$idx")
                fi
            done
            if [ "${#stopped_tags[@]}" -eq 0 ]; then
                echo "ℹ️  All apps are already running."
            elif [ "${#stopped_tags[@]}" -eq 1 ]; then
                restart_app_by_index "${stopped_idxs[0]}"
            else
                echo ""
                printf "▶️  Start which stopped/ignored app (%s, or 'all')? " "${stopped_tags[*]}"
                read -r query < /dev/tty 2>/dev/null || query=""
                if [ "$query" = "all" ] || [ "$query" = "ALL" ]; then
                    for sidx in "${stopped_idxs[@]}"; do
                        restart_app_by_index "$sidx"
                    done
                else
                    matched="$(fuzzy_match_app "$query" "${stopped_tags[@]}" || true)"
                    if [ -n "$matched" ]; then
                        m_idx="$(find_app_index "$matched" || true)"
                        [ -n "$m_idx" ] && restart_app_by_index "$m_idx"
                    else
                        echo "❌ No stopped app matched '$query'."
                    fi
                fi
            fi
            ;;
        CTRL_A)
            echo ""
            echo "🔄 Restarting ALL apps (Ctrl+A)..."
            for idx in "${!APP_PIDS[@]}"; do
                [ -n "${APP_PIDS[$idx]}" ] && restart_app_by_index "$idx"
            done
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
            printf "🔍 Restart which app (%s)? " "${APP_TAGS[*]}"
            read -r query < /dev/tty 2>/dev/null || query=""
            matched="$(fuzzy_match_app "$query" "${APP_TAGS[@]}" || true)"
            if [ -n "$matched" ]; then
                m_idx="$(find_app_index "$matched" || true)"
                [ -n "$m_idx" ] && restart_app_by_index "$m_idx"
            else
                echo "❌ No app matched '$query'."
            fi
            ;;
    esac

    for i in "${!APP_PIDS[@]}"; do
        pid="${APP_PIDS[$i]}"
        [ -z "$pid" ] && continue
        if ! kill -0 "$pid" 2>/dev/null; then
            tag="${APP_TAGS[$i]}"
            echo ""
            echo "⚠️  [$tag] has exited (PID $pid)."
            printf "Choose: [R]estart %s, [C]ontinue ignoring, or [Q]uit all apps? (r/c/q): " "$tag"
            if ! read -r choice < /dev/tty 2>/dev/null; then
                choice="q"
            fi
            case "$choice" in
                r|R)
                    restart_app_by_index "$i"
                    ;;
                c|C)
                    echo "⏭️  Ignoring [$tag] and continuing..."
                    APP_PIDS[$i]=""
                    ;;
                *)
                    echo "🛑 Closing all apps..."
                    exit 0
                    ;;
            esac
        fi
    done
done
