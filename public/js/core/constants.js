// Page-wide enumerations and tuning values.
export const MODE = Object.freeze({ APPS: 'apps', MACROS: 'macros', QUOTA: 'quota', STANDBY: 'standby' });
export const THEME = Object.freeze({ DARK: 'dark', LIGHT: 'light' });

export const KEYS_PER_PAGE = 8;
export const HIST_LEN = 30;
export const THERMAL = [['Cool', '#10b981'], ['Warm', '#f59e0b'], ['Hot', '#f97316'], ['Critical', '#ef4444']];
export const RISK_LABEL = { danger: '▲ destructive', network: '● network', write: '● writes files', read: '● read-only', exec: '● runs code' };
export const SCRUB_GAP_MS = 80;
export const OLED_SHIFT_MS = 60_000;

const PACE_H = 3600e3;
export const PACE_D = 24 * PACE_H;
export const PACE_WINDOWS = { session: 5 * PACE_H, week: 7 * PACE_D };

// Scale the 316px-tall V.11 screen to fill the real display between the notch and the home bar.
export const DESIGN_H = 316;
// iOS reserves 44px on both long sides and 21px for the home bar, but only one side has the notch.
// Keep the notch side as given; elsewhere leave just enough to clear the rounded display corners.
export const SIDE_CLEAR = 8;     // clears the 39pt rounded display corners
export const HOME_BAR_CLEAR = 6; // the home indicator floats over content; only keep it off the cards' edge
export const NOTCH_KEY = 'pb-notch-side';
