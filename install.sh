#!/usr/bin/env bash
set -euo pipefail

MCP_URL="http://YOUR_MCP_HOST:3100/mcp"
SERVER_NAME="inventory"
CODEX_TOKEN_ENV_VAR="INVENTORY_TOKEN"

echo ""
echo "  Inventory MCP Server Setup"
echo "  =========================="
echo ""

HAS_CLAUDE=0
HAS_CODEX=0

if command -v claude &>/dev/null; then
    HAS_CLAUDE=1
fi

if command -v codex &>/dev/null; then
    HAS_CODEX=1
fi

print_manual_setup() {
    echo ""
    echo "  Manual configuration"
    echo "  --------------------"
    echo ""
    echo "  Claude Desktop / Claude Code:"
    echo "  {"
    echo "    \"mcpServers\": {"
    echo "      \"$SERVER_NAME\": {"
    echo "        \"type\": \"http\","
    echo "        \"url\": \"$MCP_URL\","
    echo "        \"headers\": { \"Authorization\": \"Bearer YOUR_TOKEN\" }"
    echo "      }"
    echo "    }"
    echo "  }"
    echo ""
    echo "  Codex (~/.codex/config.toml):"
    echo "  [mcp_servers.$SERVER_NAME]"
    echo "  url = \"$MCP_URL\""
    echo "  bearer_token_env_var = \"$CODEX_TOKEN_ENV_VAR\""
    echo ""
    echo "  Then set the token before starting Codex:"
    echo "    bash/zsh: export $CODEX_TOKEN_ENV_VAR=YOUR_TOKEN"
    echo "    fish:     set -gx $CODEX_TOKEN_ENV_VAR YOUR_TOKEN"
    echo ""
}

if [ "$HAS_CLAUDE" -eq 0 ] && [ "$HAS_CODEX" -eq 0 ]; then
    echo "  Error: neither Claude Code nor Codex CLI was found."
    echo "  Claude Code: https://docs.anthropic.com/en/docs/claude-code"
    echo "  Codex CLI: https://openai.com/codex/"
    print_manual_setup
    exit 1
fi

# Get token from argument or prompt
TOKEN="${1:-}"
CLIENT_TARGET_RAW="${2:-}"
CLIENT_TARGET="$(printf '%s' "$CLIENT_TARGET_RAW" | tr '[:upper:]' '[:lower:]')"
# The server proxies to your OWN Inventory API host (no hosted default — D-03).
# 3rd positional, additive + backward-compatible; prompted when empty.
INVENTORY_API_URL_INPUT="${3:-}"
if [ -z "$TOKEN" ]; then
    echo "  Enter your API token (get one at YOUR_WHEREIPUT_APEX/settings?tab=integrations):"
    echo -n "  > "
    read -r TOKEN < /dev/tty
fi

if [ -z "$TOKEN" ]; then
    echo "  Error: Token is required."
    exit 1
fi

if [[ ! "$TOKEN" =~ ^inv_ ]]; then
    echo "  Error: Token must start with 'inv_'"
    exit 1
fi

if [ -z "$INVENTORY_API_URL_INPUT" ]; then
    echo ""
    echo "  Enter your Inventory API base URL (the server the MCP proxies to)."
    echo "    single-origin: http://localhost:8088"
    echo "    split api host: https://api.yourdomain"
    echo -n "  > "
    read -r INVENTORY_API_URL_INPUT < /dev/tty
fi

if [ -z "$INVENTORY_API_URL_INPUT" ]; then
    echo "  Error: Inventory API base URL is required (set INVENTORY_API_URL)."
    exit 1
fi

if [ -n "$CLIENT_TARGET" ]; then
    case "$CLIENT_TARGET" in
        claude|codex|both)
            ;;
        *)
            echo "  Error: second argument must be one of: claude, codex, both"
            exit 1
            ;;
    esac
fi

echo ""
INSTALL_CLAUDE=0
INSTALL_CODEX=0

if [ "$CLIENT_TARGET" = "claude" ]; then
    if [ "$HAS_CLAUDE" -eq 0 ]; then
        echo "  Error: Claude Code CLI not found."
        exit 1
    fi
    INSTALL_CLAUDE=1
elif [ "$CLIENT_TARGET" = "codex" ]; then
    if [ "$HAS_CODEX" -eq 0 ]; then
        echo "  Error: Codex CLI not found."
        exit 1
    fi
    INSTALL_CODEX=1
elif [ "$CLIENT_TARGET" = "both" ]; then
    if [ "$HAS_CLAUDE" -eq 0 ] || [ "$HAS_CODEX" -eq 0 ]; then
        echo "  Error: both clients were requested, but one is not installed."
        exit 1
    fi
    INSTALL_CLAUDE=1
    INSTALL_CODEX=1
elif [ "$HAS_CLAUDE" -eq 1 ] && [ "$HAS_CODEX" -eq 0 ]; then
    INSTALL_CLAUDE=1
elif [ "$HAS_CLAUDE" -eq 0 ] && [ "$HAS_CODEX" -eq 1 ]; then
    INSTALL_CODEX=1
else
    echo "  Which client should be configured?"
    echo "    1) Claude Code"
    echo "    2) Codex"
    echo "    3) Both"
    echo -n "  > "
    read -r CLIENT_CHOICE < /dev/tty

    case "$CLIENT_CHOICE" in
        1) INSTALL_CLAUDE=1 ;;
        2) INSTALL_CODEX=1 ;;
        3) INSTALL_CLAUDE=1; INSTALL_CODEX=1 ;;
        *)
            echo "  Error: invalid choice."
            exit 1
            ;;
    esac
fi

persist_codex_token() {
    local profile
    local shell_name
    local fish_profile
    local managed_block_start="# >>> inventory mcp >>>"
    local managed_block_end="# <<< inventory mcp <<<"
    local sh_block="$managed_block_start
export $CODEX_TOKEN_ENV_VAR=\"$TOKEN\"
$managed_block_end"
    local fish_block="$managed_block_start
set -gx $CODEX_TOKEN_ENV_VAR \"$TOKEN\"
$managed_block_end"
    local wrote_profile=0

    upsert_profile_block() {
        local target_profile="$1"
        local block="$2"

        python3 - "$target_profile" "$managed_block_start" "$managed_block_end" "$block" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
start = sys.argv[2]
end = sys.argv[3]
block = sys.argv[4]
text = path.read_text() if path.exists() else ""

if start in text and end in text:
    before, rest = text.split(start, 1)
    _, after = rest.split(end, 1)
    text = before.rstrip() + "\n" + block + after
else:
    if text and not text.endswith("\n"):
        text += "\n"
    text += block + "\n"

path.write_text(text)
PY
        echo "  Updated $target_profile with $CODEX_TOKEN_ENV_VAR."
    }

    shell_name="$(basename "${SHELL:-}")"
    fish_profile="${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish"

    if [ "$shell_name" = "fish" ] || [ -d "$(dirname "$fish_profile")" ]; then
        mkdir -p "$(dirname "$fish_profile")"
        touch "$fish_profile"
        upsert_profile_block "$fish_profile" "$fish_block"
        wrote_profile=1
    fi

    for profile in "$HOME/.bashrc" "$HOME/.zshrc"; do
        if [ -f "$profile" ]; then
            upsert_profile_block "$profile" "$sh_block"
            wrote_profile=1
        fi
    done

    if [ "$wrote_profile" -eq 1 ]; then
        return
    fi

    case "$shell_name" in
        fish)
            mkdir -p "$(dirname "$fish_profile")"
            touch "$fish_profile"
            upsert_profile_block "$fish_profile" "$fish_block"
            ;;
        zsh)
            profile="$HOME/.zshrc"
            touch "$profile"
            upsert_profile_block "$profile" "$sh_block"
            ;;
        *)
            profile="$HOME/.bashrc"
            touch "$profile"
            upsert_profile_block "$profile" "$sh_block"
            ;;
    esac
}

if [ "$INSTALL_CLAUDE" -eq 1 ]; then
    echo ""
    echo "  Claude scope:"
    echo "    1) User (global — available in all projects)"
    echo "    2) Project (current directory only)"
    echo -n "  > "
    read -r SCOPE_CHOICE < /dev/tty

    SCOPE="user"
    if [ "$SCOPE_CHOICE" = "2" ]; then
        SCOPE="project"
    fi

    claude mcp remove "$SERVER_NAME" --scope "$SCOPE" 2>/dev/null || true

    claude mcp add "$SERVER_NAME" \
        --transport http \
        --scope "$SCOPE" \
        "$MCP_URL" \
        -H "Authorization: Bearer $TOKEN"
fi

if [ "$INSTALL_CODEX" -eq 1 ]; then
    codex mcp remove "$SERVER_NAME" 2>/dev/null || true
    codex mcp add --url "$MCP_URL" --bearer-token-env-var "$CODEX_TOKEN_ENV_VAR" "$SERVER_NAME"
    persist_codex_token
fi

echo ""
echo "  Done! Restart your client to activate."
if [ "$INSTALL_CODEX" -eq 1 ]; then
    echo "  Codex reads $CODEX_TOKEN_ENV_VAR from your shell profile."
fi
echo ""
echo "  Set this on the MCP server process (it proxies to your Inventory API):"
echo "    bash/zsh: export INVENTORY_API_URL=$INVENTORY_API_URL_INPUT"
echo "    fish:     set -gx INVENTORY_API_URL $INVENTORY_API_URL_INPUT"
echo ""
echo "  Available tools (filtered by your token's scopes):"
echo "    list_areas       - Areas you can access"
echo "    list_locations   - Locations within an area"
echo "    search_items     - Find an item across your areas"
echo "    get_item         - Item details with location"
echo "    create_item      - Add an item to a location"
echo "    create_area      - Add an area"
echo "    create_location  - Add a location to an area"
echo "    recognize_photo  - AI item suggestions from a photo"
echo "    save_recognized  - Bulk-save recognized items"
echo ""
