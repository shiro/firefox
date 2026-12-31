/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const COPIED = "Copied to clipboard";

const COPIED_MS = 500;
const MIN_MS = 1200;
const MS_PER_CHARACTER = 40;
const MAX_MS = 8000;
const MAX_LENGTH = 300;
const MAX_NOTICES = 8;

// How far a notice moves up, in pixels.
const RISE = 18;
const GAP = 4;
const MARGIN = 8;

// Themes set the first color with "icons_attention". Without one it is the accent
// color of Firefox.
const STYLE = `
  position: fixed;
  inset: auto;
  box-sizing: border-box;
  width: max-content;
  margin: 0;
  border: none;
  padding: 0 4px;
  overflow: visible;
  pointer-events: none;
  background: none;
  color: var(
    --toolbarbutton-icon-fill-attention,
    var(--color-accent-primary, AccentColor)
  );
  font: 600 16px/1.3 system-ui, sans-serif;
  letter-spacing: 0.02em;
  text-align: center;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

const gNotices = new Set();

/**
 * Finds where a notice about something in a document has to go.
 *
 * @param {Element|Range} target
 * @returns {?object}
 *   The first of its boxes that is in view, in device pixels of the window that
 *   the user sees. Can be sent to another process.
 */
export function getNoticeRect(target) {
  let window = (target.startContainer ?? target).documentGlobal;
  let box = Array.from(target.getClientRects()).find(
    ({ width, height, top, bottom }) =>
      width && height && bottom > 0 && top < window.innerHeight
  );
  if (!box) {
    return null;
  }
  let { x, y, width, height } = window.windowUtils.toTopLevelWidgetRect(
    box.x,
    box.y,
    box.width,
    box.height
  );
  return { x, y, width, height };
}

// Where the rectangle is in the window, unless none of it is within the bounds.
function locate({ x, y, width, height }, win, bounds) {
  if (![x, y, width, height].every(Number.isFinite)) {
    return null;
  }
  let origin = win.windowUtils.toTopLevelWidgetRect(0, 0, 0, 0);
  let scale = win.devicePixelRatio;
  let left = Math.max((x - origin.x) / scale, bounds.left);
  let top = Math.max((y - origin.y) / scale, bounds.top);
  let right = Math.min((x + width - origin.x) / scale, bounds.right);
  let bottom = Math.min((y + height - origin.y) / scale, bounds.bottom);
  return left < right && top < bottom ? { left, top, right } : null;
}

const clamp = (value, min, max) => Math.max(Math.min(value, max), min);

/**
 * Shows a text that moves up while it fades in and out.
 *
 * @param {Window} win
 * @param {object} [options] Also from a content process.
 * @param {string} [options.text] That something was copied without one.
 * @param {number} [options.duration] In milliseconds. As the text needs at least.
 * @param {object} [options.rect]
 *   What the notice is about, see getNoticeRect. It goes to the top without one.
 * @param {Element} [area] The part of the window that it belongs to.
 */
export function showNotice(win, { text, duration, rect } = {}, area) {
  let isOwnText = typeof text != "string";
  text = isOwnText ? COPIED : text.trim().slice(0, MAX_LENGTH);
  if (!text) {
    return;
  }
  let { document, innerWidth, innerHeight } = win;
  let bounds = (area ?? document.documentElement).getBoundingClientRect();
  let place = rect && locate(rect, win, bounds);

  let node = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
  node.className = "surfingkeys-notice";
  node.setAttribute("role", "alert");
  node.style.cssText = STYLE;
  node.style.maxWidth = `${Math.max(bounds.width - 2 * MARGIN, 0)}px`;
  node.textContent = text;
  // Above everything else in the window, also in full screen.
  node.popover = "manual";
  (document.body ?? document.documentElement).append(node);
  node.showPopover();

  let { width, height } = node.getBoundingClientRect();
  let center = place
    ? (place.left + place.right) / 2
    : (bounds.left + bounds.right) / 2;
  let left = clamp(
    center - width / 2,
    bounds.left + MARGIN,
    bounds.right - width - MARGIN
  );
  // Only the browser's own words can reach over its toolbars.
  let highest = (isOwnText ? 0 : bounds.top) + RISE;
  let top = clamp(
    place ? place.top - height - GAP : bounds.top + RISE + MARGIN,
    highest,
    Math.min(innerHeight, bounds.bottom) - height
  );
  node.style.left = `${Math.min(left, innerWidth)}px`;
  node.style.top = `${top}px`;

  for (let other of gNotices) {
    let isSame =
      other.documentGlobal == win &&
      other.style.left == node.style.left &&
      other.style.top == node.style.top;
    if (isSame || gNotices.size >= MAX_NOTICES) {
      gNotices.delete(other);
      other.remove();
    }
  }
  gNotices.add(node);

  let isStill = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let fullDuration =
    text == COPIED
      ? COPIED_MS
      : clamp(
          Number.isFinite(duration) ? duration : 0,
          clamp(text.length * MS_PER_CHARACTER, MIN_MS, MAX_MS),
          MAX_MS
        );
  let animation = node.animate(
    {
      opacity: [0, 1, 1, 0],
      offset: [0, 0.08, 0.8, 1],
    },
    { duration: fullDuration, fill: "forwards" }
  );
  if (!isStill) {
    node.animate(
      { translate: ["0 0", `0 ${-RISE}px`] },
      { duration: fullDuration, fill: "forwards" }
    );
  }
  animation.finished
    .catch(() => {})
    .then(() => {
      gNotices.delete(node);
      node.remove();
    });
}

/**
 * Says above an element of the browser itself, such as one of DevTools, that it
 * was copied.
 *
 * @param {Element} element
 */
export function showCopied(element) {
  let win = element.documentGlobal.browsingContext.topChromeWindow;
  showNotice(win, { rect: getNoticeRect(element) });
}
