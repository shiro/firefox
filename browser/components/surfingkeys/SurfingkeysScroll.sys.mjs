/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  SCROLL_COMMANDS,
  clampCount,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import {
  AREA_STYLE,
  getAreaColor,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysLabels.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  iterateElements:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
});

const PANEL_HOST_STYLE =
  "position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
const HIGHLIGHT_MS = 400;
// Where the browser does the smooth scrolling, longer than any takes.
const SMOOTH_SCROLL_MS = 1000;

// As in Surfingkeys.
const getDuration = distance =>
  Math.max(100, 20 * Math.log(Math.abs(distance)));

/**
 * Scrolls one document with its focused, chosen or largest scrollable area.
 */
export class SurfingkeysScroller {
  // The smooth scrolling under way.
  #animation = null;
  // An area the user has chosen, and what had the focus at that time.
  #chosen = null;
  #highlight = null;
  #isBrowser;
  #largest = null;
  // Where the browser's own smooth scrolling will end.
  #pending = null;
  #window;

  /**
   * @param {Window} window
   * @param {object} [options]
   * @param {boolean} [options.isBrowser]
   *   Whether this is a window of the browser itself, where only a chosen area
   *   is scrolled, wherever the focus is.
   */
  constructor(window, { isBrowser = false } = {}) {
    this.#window = window;
    this.#isBrowser = isBrowser;
  }

  get hasChosen() {
    let chosen = this.#chosen?.area.deref();
    return !!chosen && this.#isUsable(chosen);
  }

  /**
   * @param {Node} node
   * @returns {boolean} Whether it is in the chosen area.
   */
  isInChosen(node) {
    let area = this.#chosen?.area.deref();
    while (node && node != area) {
      node = node.flattenedTreeParentNode;
    }
    return !!node;
  }

  get position() {
    let { scrollLeft, scrollTop } =
      this.#find() ?? this.#window.document.documentElement;
    return { scrollLeft, scrollTop };
  }

  set position({ scrollLeft, scrollTop }) {
    this.#animation = null;
    this.#find()?.scrollTo({
      left: scrollLeft,
      top: scrollTop,
      behavior: "instant",
    });
  }

  /**
   * @param {string} command
   * @param {number} count
   * @param {object} options
   * @param {number} options.scrollFriction
   *   The number of frames to wait before a held key goes on scrolling.
   * @param {number} options.scrollStepSize
   * @param {boolean} options.smoothScroll
   * @param {{code: string, repeat: boolean}} [key]
   *   The key that is down, which goes on scrolling until release is called.
   */
  scroll(
    command,
    count,
    { scrollFriction, scrollStepSize, smoothScroll },
    key
  ) {
    let { lines, pages, isHorizontal, isRatio } = SCROLL_COMMANDS[command];
    let area = this.#find(isHorizontal);
    if (!area) {
      return;
    }
    let property = isHorizontal ? "scrollLeft" : "scrollTop";
    let isRelative = !isRatio && Number.isFinite(pages ?? lines);
    if (key?.repeat && isRelative && this.#isGliding(area, property)) {
      return;
    }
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
      smoothScroll &&
      Services.prefs.getBoolPref("general.smoothScroll", true) &&
      !this.#window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Each step of an animation would snap back to where it started.
    let snaps = this.#window.getComputedStyle(area).scrollSnapType != "none";
    if (isSmooth && !snaps) {
      this.#animate(area, property, target, {
        friction: scrollFriction,
        heldKey: isRelative ? key?.code : null,
        isRelative,
      });
      return;
    }
    this.#animation = null;
    this.#pending = isSmooth
      ? { area: new WeakRef(area), property, target, time: ChromeUtils.now() }
      : null;
    area.scrollTo({
      [isHorizontal ? "left" : "top"]: target,
      behavior: isSmooth ? "smooth" : "instant",
    });
  }

  /**
   * Has to be called when a key is no longer down.
   *
   * @param {string} code
   */
  release(code) {
    if (this.#animation?.heldKey == code) {
      this.#animation.heldKey = null;
    }
  }

  #isAnimating(area, property) {
    let animation = this.#animation;
    return animation?.area == area && animation.property == property;
  }

  #isGliding(area, property) {
    return this.#isAnimating(area, property) && !!this.#animation.heldKey;
  }

  // Moves at an even speed, as Surfingkeys does.
  #animate(area, property, target, options) {
    let isRunning = this.#isAnimating(area, property);
    let position = isRunning ? this.#animation.position : area[property];
    let distance = target - position;
    if (!distance) {
      this.#animation = null;
      return;
    }
    let animation = {
      area,
      property,
      target,
      position,
      seen: area[property],
      speed: distance / getDuration(distance),
      time: isRunning ? this.#animation.time : ChromeUtils.now(),
      waited: 0,
      ...options,
    };
    this.#animation = animation;
    this.#window.requestAnimationFrame(() => this.#step(animation));
  }

  #step(animation) {
    if (animation != this.#animation) {
      return;
    }
    let { area, property, speed } = animation;
    let min = area[`${property}Min`];
    let max = area[`${property}Max`];
    let now = ChromeUtils.now();
    // The mouse wheel or a page that still loads can have moved it as well.
    let moved = area[property] - animation.seen;
    animation.position += moved + speed * (now - animation.time);
    animation.time = now;
    if (animation.isRelative) {
      animation.target += moved;
    }
    let isDone = (animation.target - animation.position) * speed <= 0;
    if (isDone) {
      if (!animation.heldKey || !this.#window.document.hasFocus()) {
        animation.position = animation.target;
      } else {
        isDone = false;
        if (animation.waited < animation.friction) {
          animation.waited++;
          animation.position = animation.target;
        } else {
          animation.target = animation.position;
        }
      }
    }
    let end = speed > 0 ? max : min;
    if ((end - animation.position) * speed <= 0) {
      animation.position = end;
      isDone = true;
    }
    area.scrollTo({
      [property == "scrollLeft" ? "left" : "top"]: animation.position,
      behavior: "instant",
    });
    animation.seen = area[property];
    if (isDone) {
      this.#animation = null;
    } else {
      this.#window.requestAnimationFrame(() => this.#step(animation));
    }
  }

  // Keys that are pressed during smooth scrolling add up.
  #getStart(area, property) {
    if (this.#isAnimating(area, property)) {
      return this.#animation.target;
    }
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
   * @param {Element} [within] Only those in this element.
   * @returns {Element[]}
   */
  getAreas(within) {
    let { document } = this.#window;
    let areas = [];
    for (let element of lazy.iterateElements(within ?? document)) {
      if (
        element != document.scrollingElement &&
        this.#canScroll(element) &&
        this.#isVisible(element)
      ) {
        areas.push(element);
      }
    }
    let root = document.scrollingElement;
    if (!within && root && this.#canScroll(root)) {
      areas.unshift(root);
    }
    return areas;
  }

  /**
   * Makes an area the one that all commands scroll.
   *
   * @param {Element} area
   * @param {number} [colorIndex] See getAreaColor.
   */
  choose(area, colorIndex) {
    this.#chosen = {
      area: new WeakRef(area),
      place: this.#getFocusPlace(),
    };
    if (area != this.#window.document.scrollingElement) {
      area.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
    this.highlight(area, colorIndex);
  }

  chooseNext() {
    let areas = this.getAreas();
    if (areas.length) {
      let index = (areas.indexOf(this.#find()) + 1) % areas.length;
      this.choose(areas[index], index);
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
   * @param {number} [colorIndex] See getAreaColor.
   */
  highlight(area, colorIndex = 0) {
    this.#endHighlight();
    let { document, innerWidth, innerHeight } = this.#window;
    let rect = new this.#window.DOMRect(0, 0, innerWidth, innerHeight);
    if (area && area != document.scrollingElement) {
      rect = area.getBoundingClientRect();
    }
    // Anonymous content is below all panels.
    let panel = this.#isBrowser && area?.closest("panel");
    let content;
    let root;
    if (panel) {
      content = document.createElement("div");
      content.style.cssText = PANEL_HOST_STYLE;
      panel.append(content);
      root = content;
      let origin = content.getBoundingClientRect();
      rect = new this.#window.DOMRect(
        rect.left - origin.left,
        rect.top - origin.top,
        rect.width,
        rect.height
      );
    } else {
      content = document.insertAnonymousContent();
      ({ root } = content);
    }
    let box = document.createElement("div");
    box.style.cssText = AREA_STYLE;
    box.style.setProperty("--area-color", getAreaColor(colorIndex));
    for (let side of ["left", "top", "width", "height"]) {
      box.style[side] = `${rect[side]}px`;
    }
    root.append(box);
    this.#highlight = content;
    this.#window.setTimeout(() => {
      if (this.#highlight == content) {
        this.#endHighlight();
      }
    }, HIGHLIGHT_MS);
  }

  #endHighlight() {
    if (Element.isInstance(this.#highlight)) {
      this.#highlight.remove();
      this.#highlight = null;
    } else if (this.#highlight) {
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
    let chosen = this.#chosen?.area.deref();
    if (this.#isBrowser) {
      return chosen && this.#isUsable(chosen, isHorizontal) ? chosen : null;
    }
    let place = this.#getFocusPlace();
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
