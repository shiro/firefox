/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  SCROLL_COMMANDS,
  clampCount,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  iterateElements:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
});

const HIGHLIGHT_MS = 400;
const HIGHLIGHT_STYLE = `
  position: fixed;
  box-sizing: border-box;
  border: 4px solid #0060df;
  background: rgb(0 96 223 / 0.1);
  pointer-events: none;
`;
// Longer than the browser takes for a smooth scroll of any length.
const SMOOTH_SCROLL_MS = 1000;

/**
 * Scrolls one document with its focused, chosen or largest scrollable area.
 */
export class SurfingkeysScroller {
  // An area the user has chosen, and what had the focus at that time.
  #chosen = null;
  #highlight = null;
  #largest = null;
  // Where the smooth scrolling under way will end.
  #pending = null;
  #window;

  constructor(window) {
    this.#window = window;
  }

  get position() {
    let { scrollLeft, scrollTop } =
      this.#find() ?? this.#window.document.documentElement;
    return { scrollLeft, scrollTop };
  }

  set position({ scrollLeft, scrollTop }) {
    this.#find()?.scrollTo({
      left: scrollLeft,
      top: scrollTop,
      behavior: "instant",
    });
  }

  /**
   * @param {string} command
   * @param {number} count
   * @param {{scrollStepSize: number, smoothScroll: boolean}} options
   */
  scroll(command, count, { scrollStepSize, smoothScroll }) {
    let { lines, pages, isHorizontal, isRatio } = SCROLL_COMMANDS[command];
    let area = this.#find(isHorizontal);
    if (!area) {
      return;
    }
    let property = isHorizontal ? "scrollLeft" : "scrollTop";
    let min = area[`${property}Min`];
    let max = area[`${property}Max`];
    count = clampCount(count);
    let target;
    if (isRatio) {
      target = (count / 100) * max;
    } else {
      let isRoot = area == this.#window.document.scrollingElement;
      let page = isRoot ? this.#window.innerHeight : area.clientHeight;
      target =
        this.#getStart(area, property) +
        count * (lines ? lines * scrollStepSize : pages * page);
    }
    target = Math.min(Math.max(target, min), max);
    let isSmooth =
      smoothScroll && Services.prefs.getBoolPref("general.smoothScroll", true);
    this.#pending = isSmooth
      ? { area: new WeakRef(area), property, target, time: ChromeUtils.now() }
      : null;
    area.scrollTo({
      [isHorizontal ? "left" : "top"]: target,
      behavior: isSmooth ? "smooth" : "instant",
    });
  }

  // Keys that are pressed or repeated during smooth scrolling add up.
  #getStart(area, property) {
    let pending = this.#pending;
    return pending?.area.deref() == area &&
      pending.property == property &&
      ChromeUtils.now() - pending.time < SMOOTH_SCROLL_MS
      ? pending.target
      : area[property];
  }

  /**
   * All areas that can be scrolled, the document first.
   *
   * @returns {Element[]}
   */
  getAreas() {
    let { document } = this.#window;
    let areas = [];
    for (let element of lazy.iterateElements(document)) {
      if (
        element != document.scrollingElement &&
        this.#canScroll(element) &&
        this.#isVisible(element)
      ) {
        areas.push(element);
      }
    }
    let root = document.scrollingElement;
    if (root && this.#canScroll(root)) {
      areas.unshift(root);
    }
    return areas;
  }

  /**
   * Makes an area the one that all commands scroll.
   *
   * @param {Element} area
   */
  choose(area) {
    this.#chosen = {
      area: new WeakRef(area),
      place: this.#getFocusPlace(),
    };
    if (area != this.#window.document.scrollingElement) {
      area.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
    this.highlight(area);
  }

  chooseNext() {
    let areas = this.getAreas();
    if (areas.length) {
      this.choose(areas[(areas.indexOf(this.#find()) + 1) % areas.length]);
    }
  }

  reset() {
    this.#chosen = null;
    this.#largest = null;
    let [area] = this.getAreas();
    if (area) {
      this.choose(area);
    }
  }

  /**
   * Shows for a moment where an area is, in anonymous content that page scripts
   * can't see.
   *
   * @param {Element} [area] The whole document by default.
   */
  highlight(area) {
    this.#endHighlight();
    let { document, innerWidth, innerHeight } = this.#window;
    let rect = new this.#window.DOMRect(0, 0, innerWidth, innerHeight);
    if (area && area != document.scrollingElement) {
      rect = area.getBoundingClientRect();
    }
    let content = document.insertAnonymousContent();
    let box = document.createElement("div");
    box.style.cssText = HIGHLIGHT_STYLE;
    for (let side of ["left", "top", "width", "height"]) {
      box.style[side] = `${rect[side]}px`;
    }
    content.root.append(box);
    this.#highlight = content;
    this.#window.setTimeout(() => {
      if (this.#highlight == content) {
        this.#endHighlight();
      }
    }, HIGHLIGHT_MS);
  }

  #endHighlight() {
    if (this.#highlight) {
      try {
        this.#window.document.removeAnonymousContent(this.#highlight);
      } catch {}
      this.#highlight = null;
    }
  }

  // Where the user has last clicked or moved the focus to.
  #getFocusPlace() {
    let { document } = this.#window;
    let focused = Services.focus.focusedElement;
    return focused?.ownerDocument == document
      ? focused
      : document.getSelection()?.focusNode;
  }

  #find(isHorizontal) {
    let { document } = this.#window;
    let place = this.#getFocusPlace();
    let chosen = this.#chosen?.area.deref();
    if (chosen && this.#isUsable(chosen, isHorizontal)) {
      if (place == this.#chosen.place) {
        return chosen;
      }
    }
    for (let node = place; node; node = node.flattenedTreeParentNode) {
      if (Element.isInstance(node) && this.#isUsable(node, isHorizontal)) {
        return node;
      }
    }
    let root = document.scrollingElement;
    if (root && this.#canScroll(root, isHorizontal)) {
      return root;
    }
    let largest = this.#largest?.deref();
    if (largest && this.#isUsable(largest, isHorizontal)) {
      return largest;
    }
    largest = this.getAreas()
      .filter(area => this.#canScroll(area, isHorizontal))
      .reduce(
        (a, b) =>
          a && a.clientWidth * a.clientHeight >= b.clientWidth * b.clientHeight
            ? a
            : b,
        null
      );
    this.#largest = largest && new WeakRef(largest);
    return largest;
  }

  #isUsable(area, isHorizontal) {
    return (
      area.isConnected &&
      this.#canScroll(area, isHorizontal) &&
      this.#isVisible(area)
    );
  }

  #isVisible(area) {
    return (
      area.clientWidth > 16 &&
      area.clientHeight > 16 &&
      area.checkVisibility({ visibilityProperty: true })
    );
  }

  // In either direction if none is given.
  #canScroll(area, isHorizontal) {
    if (isHorizontal === undefined) {
      return this.#canScroll(area, false) || this.#canScroll(area, true);
    }
    let range = isHorizontal
      ? area.scrollLeftMax - area.scrollLeftMin
      : area.scrollTopMax - area.scrollTopMin;
    if (!range) {
      return false;
    }
    let style = this.#window.getComputedStyle(area);
    let overflow = isHorizontal ? style.overflowX : style.overflowY;
    return area == this.#window.document.scrollingElement
      ? !["hidden", "clip"].includes(overflow)
      : ["auto", "scroll"].includes(overflow);
  }
}
