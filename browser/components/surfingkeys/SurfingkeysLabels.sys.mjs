/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Where the labels of hints go, and the colors of areas that can be scrolled.

const GAP = 1;
const CELL_SIZE = 64;
const MAX_TRIES = 16;

const FIRST_HUE = 259;
const GOLDEN_ANGLE = 137.508;

export const AREA_BORDER = 4;

// The colors tell the areas apart, so forced colors must not replace them.
export const AREA_STYLE = `
  position: fixed;
  box-sizing: border-box;
  border: ${AREA_BORDER}px solid var(--area-color);
  background: color-mix(in srgb, var(--area-color) 10%, transparent);
  pointer-events: none;
  forced-color-adjust: none;
`;

/**
 * Neighboring indexes get hues that are far apart, however many there are. All
 * are dark enough for white text.
 *
 * @param {number} index
 * @returns {string}
 */
export function getAreaColor(index) {
  let hue = (FIRST_HUE + index * GOLDEN_ANGLE) % 360;
  return `oklch(0.5 0.17 ${hue.toFixed(1)})`;
}

/** @typedef {{left: number, top: number, right: number, bottom: number}} Box */

/**
 * @param {Box} a
 * @param {Box} b
 * @returns {Box} Can be empty, with its right before its left for example.
 */
export function intersect(a, b) {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
}

export const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

const toCell = position => Math.floor(position / CELL_SIZE);

// The boxes placed so far, by the cells of a grid that they touch.
/**
 *
 */
class PlacedBoxes {
  #cells = new Map();

  add(box) {
    for (let x = toCell(box.left); x <= toCell(box.right); x++) {
      for (let y = toCell(box.top); y <= toCell(box.bottom); y++) {
        let key = x * 100000 + y;
        let boxes = this.#cells.get(key);
        if (boxes) {
          boxes.push(box);
        } else {
          this.#cells.set(key, [box]);
        }
      }
    }
  }

  findOverlap({ left, top, right, bottom }) {
    for (let x = toCell(left); x <= toCell(right); x++) {
      for (let y = toCell(top); y <= toCell(bottom); y++) {
        for (let other of this.#cells.get(x * 100000 + y) ?? []) {
          if (
            left < other.right &&
            right > other.left &&
            top < other.bottom &&
            bottom > other.top
          ) {
            return other;
          }
        }
      }
    }
    return null;
  }
}

/**
 * Moves labels as little as possible so that none covers another. The first
 * ones have priority. A label without any space in its limits stays where it
 * wants to be.
 *
 * @param {{left: number, top: number, width: number, height: number, limits: Box}[]} labels
 *   Where each wants to be, and the box it may not leave.
 * @returns {{left: number, top: number}[]}
 */
export function placeLabels(labels) {
  let placed = new PlacedBoxes();
  return labels.map(({ left, top, width, height, limits }) => {
    let maxLeft = limits.right - width;
    let maxTop = limits.bottom - height;
    let wanted = {
      left: Math.round(clamp(left, limits.left, maxLeft)),
      top: Math.round(clamp(top, limits.top, maxTop)),
    };
    let toBox = place => ({
      ...place,
      right: place.left + width,
      bottom: place.top + height,
    });
    // Labels are wider than high, but the next line often has its own.
    let getCost = place =>
      Math.abs(place.left - wanted.left) + 2 * Math.abs(place.top - wanted.top);

    let chosen = wanted;
    let candidates = [wanted];
    let seen = new Set();
    for (let tries = 0; candidates.length && tries < MAX_TRIES; tries++) {
      let best = candidates.reduce((a, b) => (getCost(b) < getCost(a) ? b : a));
      candidates.splice(candidates.indexOf(best), 1);
      let blocker = placed.findOverlap(toBox(best));
      if (!blocker) {
        chosen = best;
        break;
      }
      for (let place of [
        { left: Math.ceil(blocker.right + GAP), top: best.top },
        { left: Math.floor(blocker.left - GAP - width), top: best.top },
        { left: best.left, top: Math.ceil(blocker.bottom + GAP) },
        { left: best.left, top: Math.floor(blocker.top - GAP - height) },
      ]) {
        let key = `${place.left},${place.top}`;
        if (
          !seen.has(key) &&
          place.left >= limits.left &&
          place.left <= maxLeft &&
          place.top >= limits.top &&
          place.top <= maxTop
        ) {
          seen.add(key);
          candidates.push(place);
        }
      }
    }
    placed.add(toBox(chosen));
    return chosen;
  });
}
