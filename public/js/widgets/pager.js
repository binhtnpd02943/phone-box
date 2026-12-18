// Paged key grid: 8 keys a page, swipe or dot to turn, page kept across re-renders.
import { state } from '../core/state.js';
import { KEYS_PER_PAGE } from '../core/constants.js';

export function renderPager(kind, items, renderKey) {
  const pages = [];
  for (let i = 0; i < items.length; i += KEYS_PER_PAGE) pages.push(items.slice(i, i + KEYS_PER_PAGE));
  const cur = Math.min(state.page[kind] || 0, pages.length - 1);
  const blank = `<div class="lcd-socket opacity-40 pointer-events-none"><div class="lcd-lens lcd-dormant"></div></div>`;
  return `
    <div class="flex-1 min-h-0 flex flex-col">
      <div class="key-pager flex-1 min-h-0" data-kind="${kind}" data-on-scroll="onPagerScroll">
        ${pages.map(p => `
          <div class="key-page">
            <div class="grid grid-cols-4 grid-rows-2 gap-y-[9px] key-stage" style="column-gap: var(--key-gap-x)">
              ${p.map(renderKey).join('')}
              ${blank.repeat(KEYS_PER_PAGE - p.length)}
            </div>
          </div>`).join('')}
      </div>
      ${pages.length > 1 ? `
        <div class="flex items-center justify-center gap-1.5 h-[8px] pt-[3px]">
          ${pages.map((_, i) => `<button data-action="gotoPage" data-kind="${kind}" data-page="${i}" aria-label="Page ${i + 1}" class="page-dot ${i === cur ? 'page-dot-on' : ''} cursor-pointer"></button>`).join('')}
        </div>` : ''}
    </div>
  `;
}

export function onPagerScroll(el) {
  const idx = Math.round(el.scrollLeft / el.clientWidth);
  const kind = el.dataset.kind;
  if (state.page[kind] === idx) return;
  state.page[kind] = idx;
  el.parentElement.querySelectorAll('.page-dot').forEach((d, i) => d.classList.toggle('page-dot-on', i === idx));
}

export function gotoPage(kind, idx) {
  const el = document.querySelector(`.key-pager[data-kind="${kind}"]`);
  if (el) el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
}

export function restorePagers() {
  document.querySelectorAll('.key-pager').forEach(el => {
    el.scrollLeft = (state.page[el.dataset.kind] || 0) * el.clientWidth;
  });
}
