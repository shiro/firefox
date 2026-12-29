/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  DocumentText,
  getSelectionController,
  PDFText,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysText.sys.mjs";
import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  click: "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  copy: "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
});

const WORKER_URL =
  "moz-src:///browser/components/surfingkeys/SurfingkeysFind.worker.js";
const SEARCH_TIMEOUT_MS = 1500;
const REMARK_DELAY_MS = 100;
const ERROR_MS = 1000;
const LINES = 20;
const MAX_MATCHES = 10000;
const MAX_MARKS = 2000;
const CARET_STYLE = `
  position: fixed;
  background: rgb(0 96 223 / 0.45);
  outline: 1px solid rgb(0 96 223);
  pointer-events: none;
`;

const CARET = 1;
const RANGE = 2;
const STATES = ["", "Visual - Caret", "Visual - Range"];

const MOVES = {
  l: ["forward", "character"],
  h: ["backward", "character"],
  j: ["forward", "line"],
  k: ["backward", "line"],
  w: ["forward", "word"],
  e: ["forward", "word"],
  b: ["backward", "word"],
  0: ["backward", "lineboundary"],
  $: ["forward", "lineboundary"],
};
const UNITS = { w: "word", l: "lineboundary" };

const {
  SCROLL_SYNCHRONOUS,
  SCROLL_VERTICAL_CENTER,
  SCROLL_VERTICAL_END,
  SCROLL_VERTICAL_NEAREST,
  SCROLL_VERTICAL_START,
  SELECTION_FOCUS_REGION,
  SELECTION_NORMAL,
} = Ci.nsISelectionController;

function getWordAt(text, offset) {
  for (let { index, 0: word } of text.matchAll(/\w+/g)) {
    if (index + word.length >= offset) {
      return word;
    }
  }
  return "";
}

/**
 * Find and visual mode for documents without the add-on, with the behavior of
 * visual.js in Surfingkeys: regular expressions, a caret at the current match, and
 * keys that move the caret or a selection from there.
 */
export class SurfingkeysVisual {
  #caret = null;
  #current = 0;
  #isPDF;
  #lastSeek = null;
  #matches = [];
  #onStatus;
  #options;
  #search = 0;
  #state = 0;
  #text;
  #timer = null;
  #wanted = null;
  #window;
  #worker = null;

  /**
   * @param {Window} window
   * @param {(status?: string) => void} onStatus
   *   Called when the status has changed, or with something else to show.
   */
  constructor(window, onStatus) {
    this.#window = window;
    this.#onStatus = onStatus;
    this.#isPDF = PDFText.matches(window);
    this.#text = this.#isPDF ? new PDFText(window) : new DocumentText(window);
    for (let type of ["scroll", "resize", "click"]) {
      window.addEventListener(type, this, {
        capture: true,
        mozSystemGroup: true,
      });
    }
  }

  set options(options) {
    this.#options = options;
  }

  get isActive() {
    return this.#state > 0;
  }

  get hasMatches() {
    return !!this.#matches.length;
  }

  get status() {
    let count = this.hasMatches
      ? `${this.#current + 1} / ${this.#matches.length}`
      : "";
    return [STATES[this.#state], count].filter(Boolean).join("   ");
  }

  get #selection() {
    return this.#window.document.getSelection();
  }

  handleEvent(event) {
    if (event.type == "click") {
      if (event.isTrusted && this.isActive) {
        this.#setState(this.#selection.isCollapsed ? CARET : RANGE);
        this.#placeCaret();
      }
      return;
    }
    this.#placeCaret();
    // The viewer replaces the nodes of its pages when it scrolls or zooms.
    if (this.#isPDF && this.hasMatches) {
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.#mark(), REMARK_DELAY_MS);
    }
  }

  /**
   * Shows the matches of a query while it is typed, or goes to the first one.
   *
   * @param {string} query
   * @param {boolean} [isDone] Whether to enter visual mode.
   */
  async search(query, isDone) {
    let search = ++this.#search;
    let matches = [];
    let error = "";
    if (query && query != ".") {
      try {
        matches = await this.#findMatches(query);
      } catch (ex) {
        error = ex.message;
      }
    }
    if (search != this.#search) {
      return;
    }
    this.#clearMarks();
    this.#matches = matches;
    this.#current = this.#text.getFirstVisible(matches);
    if (isDone) {
      if (!matches.length) {
        this.#onStatus(error || `Pattern not found: ${query}`);
        this.#timer = setTimeout(() => this.#onStatus(), ERROR_MS);
        return;
      }
      this.#setState(CARET);
      await this.#goToMatch();
      return;
    }
    this.#mark();
    let range = this.hasMatches && this.#text.getRange(this.#getCurrent());
    if (range) {
      this.#scrollToRange(range);
    }
    this.#onStatus();
  }

  #getCurrent() {
    return this.#matches[this.#current];
  }

  async #findMatches(query) {
    let { caseSensitive, smartCase } = this.#options;
    let source = query;
    try {
      new RegExp(source);
    } catch {
      source = RegExp.escape(query);
    }
    let isExact = caseSensitive || (smartCase && /[A-Z]/.test(query));
    let texts = await this.#text.getTexts();
    let matches = await this.#runWorker({
      ...this.#text.getPattern(source, isExact ? "g" : "gi"),
      texts,
      limit: MAX_MATCHES,
    });
    return matches.map(([index, start, length]) => ({ index, start, length }));
  }

  #runWorker(message) {
    this.#stopWorker();
    let { promise, resolve, reject } = Promise.withResolvers();
    let worker = new ChromeWorker(WORKER_URL);
    this.#worker = worker;
    let timer = setTimeout(
      () => reject(new Error("The search takes too long")),
      SEARCH_TIMEOUT_MS
    );
    worker.onmessage = ({ data }) => resolve(data.matches);
    worker.onerror = event => {
      event.preventDefault();
      reject(new Error(event.message));
    };
    worker.postMessage(message);
    return promise.finally(() => {
      clearTimeout(timer);
      worker.terminate();
    });
  }

  #stopWorker() {
    this.#worker?.terminate();
    this.#worker = null;
  }

  #mark() {
    let first = Math.max(this.#current - MAX_MARKS / 2, 0);
    let ranges = this.#matches
      .slice(first, first + MAX_MARKS)
      .map(match => this.#text.getRange(match));
    this.#text.mark(ranges.filter(Boolean));
  }

  #clearMarks() {
    clearTimeout(this.#timer);
    this.#text.mark([]);
  }

  /**
   * Goes to another match.
   *
   * @param {number} step Negative to go back.
   */
  async next(step) {
    let { length } = this.#matches;
    this.#current = (((this.#current + step) % length) + length) % length;
    if (!this.isActive) {
      this.#setState(CARET);
    }
    await this.#goToMatch();
  }

  async #goToMatch() {
    let match = this.#getCurrent();
    this.#onStatus();
    let range = await this.#text.show(match);
    if (match != this.#getCurrent()) {
      return;
    }
    this.#mark();
    if (range) {
      this.#moveTo(range.startContainer, range.startOffset);
    }
  }

  #moveTo(node, offset) {
    if (this.#state == RANGE && this.#selection.anchorNode) {
      this.#selection.extend(node, offset);
    } else {
      this.#selection.setPosition(node, offset);
    }
    this.#scrollToFocus();
  }

  #scrollToRange(range) {
    let { top, bottom } = range.getBoundingClientRect();
    if (top < 0 || bottom > this.#window.innerHeight) {
      let element = range.startContainer.parentElement;
      element?.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }

  // Only scrolls as far as needed, except for what is out of view.
  #scrollToFocus() {
    let rect = this.#getCaretRect();
    let isInView =
      rect && rect.top >= 0 && rect.bottom <= this.#window.innerHeight;
    this.#scrollTo(isInView ? SCROLL_VERTICAL_NEAREST : SCROLL_VERTICAL_CENTER);
  }

  #scrollTo(where) {
    getSelectionController(this.#window).scrollSelectionIntoView(
      SELECTION_NORMAL,
      SELECTION_FOCUS_REGION,
      SCROLL_SYNCHRONOUS | where
    );
    this.#placeCaret();
  }

  /**
   * Starts at a place that the user has chosen.
   *
   * @param {Range} range
   * @param {boolean} isSelecting Whether to select the range.
   */
  enter(range, isSelecting) {
    this.#selection.setPosition(range.startContainer, range.startOffset);
    if (isSelecting) {
      let { startContainer: node, startOffset, endOffset } = range;
      let isFirst = !node.data.slice(0, startOffset).trim();
      this.#selection.extend(node, isFirst ? node.length : endOffset);
    }
    this.#setState(isSelecting ? RANGE : CARET);
    this.#placeCaret();
  }

  // Goes on where visual mode was left.
  restore() {
    if (this.#selection.focusNode) {
      this.#setState(this.#selection.isCollapsed ? CARET : RANGE);
      this.#placeCaret();
    }
  }

  // Leaves visual mode and forgets the search.
  clear() {
    this.#search++;
    this.#stopWorker();
    this.#clearMarks();
    this.#matches = [];
    this.#wanted = null;
    this.#removeCaret();
    this.#setState(0);
  }

  escape() {
    if (this.#wanted) {
      this.#wanted = null;
    } else if (this.#state == RANGE) {
      let { anchorNode, anchorOffset } = this.#selection;
      this.#selection.collapse(anchorNode, anchorOffset);
      this.#setState(CARET);
      this.#placeCaret();
    } else {
      this.clear();
    }
  }

  // Whether the next key belongs to the last command.
  get wantsKey() {
    return !!this.#wanted;
  }

  takeKey(key) {
    let wanted = this.#wanted;
    this.#wanted = null;
    if (key.length == 1) {
      wanted(key);
    }
  }

  /**
   * Runs what Surfingkeys has on a key in visual mode.
   *
   * @param {string} key See VISUAL_KEYS.
   * @param {number} count
   */
  run(key, count) {
    if (Object.hasOwn(MOVES, key)) {
      this.#move(MOVES[key], count);
      return;
    }
    let selection = this.#selection;
    switch (key) {
      case "<Ctrl-u>":
      case "<Ctrl-d>":
        this.#move(MOVES[key == "<Ctrl-u>" ? "k" : "j"], count * LINES);
        break;
      case "v":
        if (this.#state == CARET) {
          this.#setState(RANGE);
        } else {
          selection.collapse(selection.focusNode, selection.focusOffset);
          this.clear();
        }
        break;
      case "V":
        this.#wanted = unit => {
          this.#setState(RANGE);
          this.#selectUnit(unit);
          this.#placeCaret();
        };
        break;
      case "o": {
        let { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
        selection.setBaseAndExtent(
          focusNode,
          focusOffset,
          anchorNode,
          anchorOffset
        );
        this.#scrollToFocus();
        break;
      }
      case "p":
        this.#selectParent();
        break;
      case "y":
        if (this.#state == RANGE) {
          this.#copySelection();
        } else {
          this.#wanted = unit => this.#copyUnit(unit);
        }
        break;
      case "gg":
      case "G":
        this.#goToEdge(key == "G").catch(console.error);
        break;
      case "zt":
        this.#scrollTo(SCROLL_VERTICAL_START);
        break;
      case "zz":
        this.#scrollTo(SCROLL_VERTICAL_CENTER);
        break;
      case "zb":
        this.#scrollTo(SCROLL_VERTICAL_END);
        break;
      case "f":
      case "F":
        this.#wanted = character => {
          this.#lastSeek = { character, isBackward: key == "F" };
          this.#seek(this.#lastSeek);
        };
        break;
      case ";":
      case ",":
        if (this.#lastSeek) {
          let { character, isBackward } = this.#lastSeek;
          this.#seek({
            character,
            isBackward: key == "," ? !isBackward : isBackward,
          });
        }
        break;
      case "*":
        this.searchWord().catch(console.error);
        break;
      case "<Enter>":
        this.#clickFocus("current");
        break;
      case "<Shift-Enter>":
        this.#clickFocus("foreground");
        break;
    }
  }

  /**
   * The words that a label can be put on, to start from there.
   *
   * @returns {Range[]}
   */
  getAnchors() {
    return this.#text.getAnchors();
  }

  /**
   * Searches for the word at the caret, or at the last click.
   */
  async searchWord() {
    let { focusNode, focusOffset } = this.#selection;
    let word = Text.isInstance(focusNode)
      ? getWordAt(focusNode.data, focusOffset)
      : "";
    if (!word) {
      return;
    }
    let state = this.#state || CARET;
    await this.search(word);
    this.#setState(state);
    let current = this.#matches.findIndex(
      match =>
        this.#text.getRange(match)?.comparePoint(focusNode, focusOffset) == 0
    );
    this.#current = Math.max(current, 0);
    this.#placeCaret();
    this.#onStatus();
  }

  #setState(state) {
    this.#state = state;
    this.#onStatus();
  }

  #move([direction, unit], count) {
    let selection = this.#selection;
    let alter = this.#state == RANGE ? "extend" : "move";
    for (let i = 0; i < count; i++) {
      let { focusNode, focusOffset } = selection;
      selection.modify(alter, direction, unit);
      if (
        focusNode == selection.focusNode &&
        focusOffset == selection.focusOffset
      ) {
        selection.modify(alter, direction, "word");
      }
    }
    this.#scrollToFocus();
  }

  #selectUnit(unit) {
    if (Object.hasOwn(UNITS, unit)) {
      this.#selection.modify("extend", "forward", UNITS[unit]);
    }
  }

  #copyUnit(unit) {
    let selection = this.#selection;
    let { focusNode, focusOffset } = selection;
    this.#selectUnit(unit);
    lazy.copy(this.#window, selection.toString());
    selection.setPosition(focusNode, focusOffset);
    this.#placeCaret();
  }

  #copySelection() {
    let selection = this.#selection;
    lazy.copy(this.#window, selection.toString());
    if (this.#options.modeAfterYank == "Caret") {
      selection.collapse(selection.focusNode, selection.focusOffset);
      this.#setState(CARET);
      this.#placeCaret();
    } else if (this.#options.modeAfterYank == "Normal") {
      this.run("v", 1);
    }
  }

  async #goToEdge(isEnd) {
    let node = await this.#text.getEdge(isEnd);
    if (!node || !this.isActive) {
      return;
    }
    this.#current = isEnd ? Math.max(this.#matches.length - 1, 0) : 0;
    this.#moveTo(node, isEnd ? node.length : 0);
    this.#onStatus();
  }

  #seek({ character, isBackward }) {
    let { focusNode, focusOffset } = this.#selection;
    let nodes = this.#text.getNodes();
    let index = nodes.indexOf(focusNode);
    if (index == -1) {
      return;
    }
    let step = isBackward ? -1 : 1;
    let offset = isBackward
      ? focusOffset && focusNode.data.lastIndexOf(character, focusOffset - 1)
      : focusNode.data.indexOf(character, focusOffset + 1);
    if (isBackward && !focusOffset) {
      offset = -1;
    }
    while (offset == -1 && nodes[(index += step)]) {
      offset = isBackward
        ? nodes[index].data.lastIndexOf(character)
        : nodes[index].data.indexOf(character);
    }
    if (nodes[index]) {
      this.#moveTo(nodes[index], offset);
    }
  }

  #selectParent() {
    let selection = this.#selection;
    let range = selection.getRangeAt(0);
    let nodes = this.#text.getNodes();
    let parent = selection.focusNode;
    while ((parent = parent.parentElement)) {
      let inside = nodes.filter(node => parent.contains(node));
      let last = inside.at(-1);
      if (
        last &&
        (range.comparePoint(inside[0], 0) == -1 ||
          range.comparePoint(last, last.length) == 1)
      ) {
        selection.setBaseAndExtent(inside[0], 0, last, last.length);
        this.#setState(RANGE);
        this.#scrollToFocus();
        return;
      }
    }
  }

  #clickFocus(action) {
    let element = this.#selection.focusNode?.parentElement;
    let link = element?.closest("a, button, [role=button]") ?? element;
    if (link) {
      lazy.click(link, action);
    }
  }

  // Anonymous content, which page scripts can't see.
  #placeCaret() {
    if (!this.isActive) {
      return;
    }
    let rect = this.#getCaretRect();
    if (!rect) {
      this.#removeCaret();
      return;
    }
    let { document } = this.#window;
    if (!this.#caret) {
      let content = document.insertAnonymousContent();
      let box = document.createElement("div");
      content.root.append(box);
      this.#caret = { box, content };
    }
    let { style } = this.#caret.box;
    style.cssText = CARET_STYLE;
    style.left = `${rect.left}px`;
    style.top = `${rect.top}px`;
    style.width = `${Math.max(rect.width, 2)}px`;
    style.height = `${rect.height}px`;
  }

  #getCaretRect() {
    let { focusNode, focusOffset } = this.#selection;
    if (!focusNode?.isConnected) {
      return null;
    }
    if (!Text.isInstance(focusNode)) {
      return (
        focusNode.childNodes[focusOffset] ?? focusNode
      ).getBoundingClientRect?.();
    }
    let range = this.#window.document.createRange();
    range.setStart(focusNode, focusOffset);
    range.setEnd(focusNode, Math.min(focusOffset + 1, focusNode.length));
    let rects = range.getClientRects();
    return rects.item(rects.length - 1);
  }

  #removeCaret() {
    if (this.#caret) {
      try {
        this.#window.document.removeAnonymousContent(this.#caret.content);
      } catch {}
      this.#caret = null;
    }
  }

  destroy() {
    this.#stopWorker();
    clearTimeout(this.#timer);
  }
}
