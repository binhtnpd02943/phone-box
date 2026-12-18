// Event delegation: markup names its handler in data-action (click) or data-on-<event>; arguments ride in other data-* attributes.
let actions = {};

/** Adds handlers by name; each is called as (element carrying the attribute, event). */
export function registerActions(map) { actions = { ...actions, ...map }; }

const BUBBLING = ['click', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
// these do not bubble: caught on the way down, and only the element itself answers, as its inline handler did
const OWN = ['pointerleave', 'scroll', 'error'];
const attrOf = type => (type === 'click' ? 'data-action' : `data-on-${type}`);

function run(el, type, ev) {
  const name = el.getAttribute(attrOf(type));
  if (!actions[name]) throw new Error(`no action "${name}" for ${type}`);
  actions[name](el, ev);
}

export function installDelegation(root = document) {
  BUBBLING.forEach(type => {
    const sel = `[${attrOf(type)}]`;
    // every marked ancestor runs, innermost first, as nested inline handlers did, until one stops propagation
    root.addEventListener(type, ev => {
      for (let el = ev.target.closest?.(sel); el && !ev.cancelBubble; el = el.parentElement?.closest(sel)) run(el, type, ev);
    });
  });
  OWN.forEach(type => root.addEventListener(type, ev => {
    if (ev.target instanceof Element && ev.target.hasAttribute(attrOf(type))) run(ev.target, type, ev);
  }, true));
}
