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

# 4. If default mode (no extra frontend/sidecars requested), launch web server directly
if [ "$START_COMFY_GUI" = false ] && [ "$START_COMFY_CLI" = false ] && [ "$START_DESKTOP_FRONTEND" = false ] && [ "$START_IDEA" = false ]; then
    echo "Starting CharGen Web Server (Web UI frontend at http://localhost:3333)..."
    exec bun run src/server.ts
fi

# 5. Multi-component mode: Manage child processes & unified lifecycle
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

# Monitor all launched apps; prompt if any closes
while [ "${#APP_PIDS[@]}" -gt 0 ]; do
    sleep 1
    for i in "${!APP_PIDS[@]}"; do
        pid="${APP_PIDS[$i]}"
        [ -z "$pid" ] && continue
        if ! kill -0 "$pid" 2>/dev/null; then
            tag="${APP_TAGS[$i]}"
            cmd="${APP_CMDS[$i]}"
            echo ""
            echo "⚠️  [$tag] has exited (PID $pid)."
            printf "Choose: [R]estart %s, [C]ontinue ignoring, or [Q]uit all apps? (r/c/q): " "$tag"
            if ! read -r choice < /dev/tty 2>/dev/null; then
                choice="q"
            fi
            case "$choice" in
                r|R)
                    echo "🔄 Restarting [$tag]..."
                    # shellcheck disable=SC2086
                    $cmd > >(awk -v tag="[$tag]" '{ print tag, $0; fflush() }') 2>&1 &
                    new_pid=$!
                    CHILD_PIDS+=("$new_pid")
                    APP_PIDS[$i]="$new_pid"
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
