#!/usr/bin/env bash
# Shared terminal hotkey reader & fuzzy app matcher for start.sh and desktop/run.sh.

SAVED_STTY=""

setup_launcher_tty() {
    if [ -t 0 ] && command -v stty >/dev/null 2>&1; then
        SAVED_STTY="$(stty -g 2>/dev/null || true)"
        # Disable XON/XOFF so Ctrl+Q reaches the script instead of freezing terminal output
        stty -ixon 2>/dev/null || true
    fi
}

restore_launcher_tty() {
    if [ -n "$SAVED_STTY" ] && [ -t 0 ] && command -v stty >/dev/null 2>&1; then
        stty "$SAVED_STTY" 2>/dev/null || true
    fi
}

# Reads a keypress with 0.5s timeout. Prints action name:
#   CTRL_Q, CTRL_R, CTRL_A, CTRL_SHIFT_Q, CTRL_SHIFT_R, or empty.
read_launcher_key() {
    local ch=""
    [ -t 0 ] || { sleep 0.5; return 0; }
    IFS= read -rsn1 -t 0.5 ch < /dev/tty 2>/dev/null || return 0
    local code
    code=$(printf '%d' "'$ch" 2>/dev/null || echo 0)
    case "$code" in
        17) echo "CTRL_Q"; return 0 ;;   # Ctrl+Q (0x11)
        18) echo "CTRL_R"; return 0 ;;   # Ctrl+R (0x12)
        19) echo "CTRL_S"; return 0 ;;   # Ctrl+S (0x13)
        1)  echo "CTRL_A"; return 0 ;;   # Ctrl+A (0x01)
        81) echo "CTRL_SHIFT_Q"; return 0 ;; # 'Q'
        82) echo "CTRL_SHIFT_R"; return 0 ;; # 'R'
        27)
            # Check CSI-u sequences for Ctrl+Shift+Q (\e[81;6u / \e[113;6u) or Ctrl+Shift+R (\e[82;6u / \e[114;6u)
            local seq=""
            IFS= read -rsn8 -t 0.05 seq < /dev/tty 2>/dev/null || true
            case "$seq" in
                *"81;6u"*|*"113;6u"*) echo "CTRL_SHIFT_Q"; return 0 ;;
                *"82;6u"*|*"114;6u"*) echo "CTRL_SHIFT_R"; return 0 ;;
            esac
            ;;
    esac
}

# Fuzzy match a query against a list of app tags. Prints the best matching tag.
fuzzy_match_app() {
    local query
    query="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
    shift
    [ -z "$query" ] && return 1
    local tag lower_tag
    # 1. Exact or prefix match
    for tag in "$@"; do
        lower_tag="$(printf '%s' "$tag" | tr '[:upper:]' '[:lower:]')"
        if [ "$lower_tag" = "$query" ] || [[ "$lower_tag" == "$query"* ]]; then
            echo "$tag"
            return 0
        fi
    done
    # 2. Substring match
    for tag in "$@"; do
        lower_tag="$(printf '%s' "$tag" | tr '[:upper:]' '[:lower:]')"
        if [[ "$lower_tag" == *"$query"* ]]; then
            echo "$tag"
            return 0
        fi
    done
    # 3. Subsequence fuzzy match (e.g. "cfc" -> "comfyclient", "cg" -> "chargenui")
    for tag in "$@"; do
        lower_tag="$(printf '%s' "$tag" | tr '[:upper:]' '[:lower:]')"
        local qi=0 ti=0 qlen=${#query} tlen=${#lower_tag}
        while [ "$qi" -lt "$qlen" ] && [ "$ti" -lt "$tlen" ]; do
            if [ "${query:$qi:1}" = "${lower_tag:$ti:1}" ]; then
                qi=$((qi + 1))
            fi
            ti=$((ti + 1))
        done
        if [ "$qi" -eq "$qlen" ]; then
            echo "$tag"
            return 0
        fi
    done
    return 1
}
