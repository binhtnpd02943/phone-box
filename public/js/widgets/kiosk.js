// Kiosk fit: scales the deck between the notch and the home bar, and drifts it against OLED burn-in.
import { NOTCH_KEY, SIDE_CLEAR, HOME_BAR_CLEAR, DESIGN_H, OLED_SHIFT_MS } from '../core/constants.js';
import { restorePagers } from './pager.js';

// window.orientation is the device turn (90 = notch on the left); screen.orientation.angle counts the other way on iOS.
// A landscape launch on iOS 16 reports 0, so the last side seen is remembered (left when never seen).
function notchSide() {
  const side = window.orientation === 90 ? 'left' : window.orientation === -90 ? 'right' : null;
  try {
    if (side) localStorage.setItem(NOTCH_KEY, side);
    return side || localStorage.getItem(NOTCH_KEY) || 'left';
  } catch {
    return side || 'left';
  }
}
function screenInsets(px) {
  let left = px('paddingLeft'), right = px('paddingRight');
  if (left || right) {
    if (notchSide() === 'left') right = Math.min(right, SIDE_CLEAR);
    else left = Math.min(left, SIDE_CLEAR);
  }
  return { left, right, top: px('paddingTop'), bottom: Math.min(px('paddingBottom'), HOME_BAR_CLEAR) };
}

export function fitKiosk() {
  const probe = getComputedStyle(document.getElementById('safe-probe'));
  const px = k => parseFloat(probe[k]) || 0;
  // iOS 16 home-screen apps can report a bogus innerWidth/innerHeight (980x865); the root element's client box is the real viewport
  const root = document.documentElement;
  const vw = root.clientWidth, vh = root.clientHeight;
  const { left, right, top } = screenInsets(px);
  // A landscape home-screen launch on iOS 16 gives the web view only 812x331 (checked on the device: nothing paints below,
  // even unclipped) until the phone is rotated. The home bar sits in that lost strip, so its margin is not taken twice.
  const shortSide = Math.min(screen.width, screen.height);
  const bottom = vh < shortSide - 20 ? 0 : screenInsets(px).bottom;
  const availW = vw - left - right;
  const availH = vh - top - bottom;
  const s = availH / DESIGN_H;
  const host = document.getElementById('device-host');
  host.style.width = (availW / s) + 'px';
  host.style.height = DESIGN_H + 'px';
  host.style.transform = `translate(${left}px, ${top}px) scale(${s})`;
  restorePagers();
}

// shift the deck a pixel or two every minute so the static rail and keys do not burn into the OLED
const DRIFT = [[0, 0], [1, 1], [2, 0], [1, -1], [0, -2], [-1, -1], [-2, 0], [-1, 1]];
let drift = 0;
export function startOledDrift() {
  setInterval(() => {
    const [dx, dy] = DRIFT[++drift % DRIFT.length];
    document.getElementById('glass-inner').style.transform = `translate(${dx}px, ${dy}px)`;
  }, OLED_SHIFT_MS);
}
