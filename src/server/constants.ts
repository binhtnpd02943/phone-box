// Every tunable of the daemon in one place: ports, limits, timeouts, poll intervals, URLs and file paths.
export const DEFAULT_PORT = 8788;
export const MAX_BODY = 8192;
// hook input carries the whole tool_input (a Write can hold a large file)
export const MAX_HOOK_BODY = 8 * 1024 * 1024;
export const APPROVAL_TIMEOUT_MS = 120_000;
// shown on the phone's card: longer text is cut
export const MAX_DESCRIPTION = 200;
export const MAX_QUESTIONS = 4;
export const MAX_QUESTION = 300;
export const MAX_HEADER = 40;
export const MAX_OPTIONS = 6;
export const MAX_OPTION_LABEL = 80;
export const MAX_OPTION_DESCRIPTION = 200;
export const MAX_RULE_LABEL = 80;

// the usage endpoint is the one behind Claude Code's /usage: poll it gently
export const CLAUDE_POLL_MS = 3 * 60_000;
export const ANTIGRAVITY_POLL_MS = 60_000;
export const WEATHER_POLL_MS = 15 * 60_000;
export const WEATHER_TIMEOUT_MS = 10_000;
export const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
export const CLAUDE_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
export const CLAUDE_FETCH_TIMEOUT_MS = 10_000;
export const ANTIGRAVITY_REQUEST_TIMEOUT_MS = 3000;
// used when a 429/503 from the usage endpoint carries no Retry-After
export const CLAUDE_RETRY_AFTER_FALLBACK_S = 300;

// keeps SSE connections alive through Wi-Fi power saving
export const SSE_PING_MS = 15_000;
// how soon a phone reconnects after the daemon restarts
export const SSE_RETRY_MS = 1500;
// the fastest poll (running apps); slower ones are multiples of it
export const DEFAULT_POLL_MS = 1000;

export const RUN_TIMEOUT_MS = 5000;
export const LATENCY_TIMEOUT_MS = 2000;
export const SWIFTC_TIMEOUT_MS = 120_000;
export const SCREENCAPTURE_TIMEOUT_MS = 120_000;
export const SHORTCUT_TIMEOUT_MS = 60_000;

export const DEFAULT_KILL_PORT = 3000;
export const ICON_PX = 192;
export const ICON_TIMEOUT_MS = 15_000;

export const MAX_DETAIL = 300;
export const MAX_DIFF_LINES = 12;
export const MAX_LINE = 160;

export const LOOPBACK: ReadonlySet<string> = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};

// relative to the working directory (the daemon runs from the repo root under launchd); the helper paths are used as-is, the rest are path.resolve'd by callers
export const DECK_CONFIG_FILE = 'config/deck.json';
export const TOKEN_FILE = 'data/token';
export const BATTERY_FILE = 'data/battery.json';
export const ICON_DIR = 'data/icons';
export const SHORTCUTS_DIR = 'data/shortcuts';
export const PUBLIC_DIR = 'public';
export const HELPER_BIN = 'bin/mac-helper';
export const HELPER_SRC = 'src/server/mac/helper.swift';
