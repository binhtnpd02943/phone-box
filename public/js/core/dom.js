// Small string helpers for building the page's HTML.
export const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const withAlpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, '0');
