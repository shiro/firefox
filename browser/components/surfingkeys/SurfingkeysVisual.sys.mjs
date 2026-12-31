/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  CARET,
  RANGE,
  SurfingkeysMotions,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysMotions.sys.mjs";
import {
  DocumentText,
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
const MAX_MATCHES = 10000;
const MAX_MARKS = 2000;
const CARET_STYLE = `
  position: fixed;
  background: rgb(0 96 223 / 0.45);
  outline: 1px solid rgb(0 96 223);
  pointer-events: none;
`;

const STATES = ["", "Visual - Caret", "Visual - Range"];

// The next key says to where, or what.
const CHARACTER_KEYS = new Set(["f", "F", "t", "T", "i", "a"]);
const OBJECT_KEYS = new Set(["i", "a"]);
// What only ends an operator.
const NO_MOTIONS = new Set([
  "p",
  "*",
  "#",
  "zt",
  "zz",
  "zb",
  "<Enter>",
  "<Shift-Enter>",
]);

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
 * keys that move the caret or a selection from there, see SurfingkeysMotions.
 */
export class SurfingkeysVisual {
  #caret = null;
  #current = 0;
  #isPDF;
  #matches = [];
  #motions;
  #onStatus;
  // The count of a "y" that waits for a motion.
  #operator = 0;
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
    this.#motions = new SurfingkeysMotions(window, () => this.#text.root);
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
    let state = this.#motions.isLine() ? "Visual - Line" : STATES[RANGE];
    return [
      this.#state == RANGE ? state : STATES[this.#state],
      count,
      this.#operator && "y",
    ]
      .filter(Boolean)
      .join("   ");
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
      this.#setState(this.#state || CARET);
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
    this.#motions.moveTo(node, offset, this.#state);
    this.#showCaret();
  }

  #showCaret() {
    this.#motions.reveal(this.#state);
    this.#placeCaret();
  }

  #scrollToRange(range) {
    let { top, bottom } = range.getBoundingClientRect();
    if (top < 0 || bottom > this.#window.innerHeight) {
      let element = range.startContainer.parentElement;
      element?.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }

  // Scrolls so that the caret is at a part of the height.
  #scrollTo(part) {
    let rect = this.#motions.getCaretRect(this.#state);
    if (!rect) {
      return;
    }
    let { document, innerHeight } = this.#window;
    let scroller = this.#selection.focusNode.parentElement;
    while (
      scroller &&
      (scroller.scrollHeight <= scroller.clientHeight ||
        !/auto|scroll/.test(this.#window.getComputedStyle(scroller).overflowY))
    ) {
      scroller = scroller.parentElement ?? scroller.getRootNode().host;
    }
    scroller ??= document.scrollingElement;
    let view = scroller.contains(document.body)
      ? { top: 0, height: innerHeight }
      : scroller.getBoundingClientRect();
    let top = view.top + (view.height - rect.height) * part;
    scroller.scrollBy({ top: rect.top - top, behavior: "instant" });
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

  // Starts at the caret with "vi", which waits for what to select.
  selectInside() {
    this.restore();
    this.run("v", 1);
    this.run("i", 1);
  }

  // Forgets the search, and goes on with visual mode if that was active before.
  cancelSearch() {
    if (!this.isActive) {
      this.clear();
      return;
    }
    this.#search++;
    this.#stopWorker();
    this.#clearMarks();
    this.#matches = [];
    this.#onStatus();
    this.#showCaret();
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
    let hadOperator = this.dropOperator();
    if (this.#wanted || hadOperator) {
      this.#wanted = null;
    } else if (this.#state == RANGE) {
      this.#apply("<Esc>", 1);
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
    key = key == "<Space>" ? " " : key;
    if (key.length == 1) {
      wanted(key);
    } else {
      this.dropOperator();
    }
  }

  /**
   * Whether a key means something here. Text objects need a selection or an
   * operator, and are keys of the page otherwise.
   *
   * @param {string} key See VISUAL_KEYS.
   * @returns {boolean}
   */
  accepts(key) {
    return !OBJECT_KEYS.has(key) || this.#state == RANGE || !!this.#operator;
  }

  #setOperator(count) {
    this.#operator = count;
    this.#onStatus();
  }

  /**
   * @returns {boolean} Whether there was a "y" that waited for a motion.
   */
  dropOperator() {
    let hadOperator = !!this.#operator;
    if (hadOperator) {
      this.#setOperator(0);
    }
    return hadOperator;
  }

  /**
   * Runs what Surfingkeys has on a key in visual mode.
   *
   * @param {string} key See VISUAL_KEYS.
   * @param {number} count
   */
  run(key, count) {
    if (CHARACTER_KEYS.has(key)) {
      this.#wanted = character => this.#apply(key, count, character);
      return;
    }
    if (NO_MOTIONS.has(key) && this.dropOperator()) {
      return;
    }
    switch (key) {
      case "O":
        this.#apply("o", 1);
        break;
      case "p":
        this.#apply("i", count, "t");
        break;
      case "y":
        if (this.#state == RANGE) {
          this.#copySelection(key);
        } else if (this.#operator) {
          this.#apply(key, count);
        } else {
          this.#setOperator(count);
        }
        break;
      case "Y":
        if (this.#state == RANGE) {
          this.#copySelection(key);
        } else {
          this.#operator ||= 1;
          this.#apply("y", count);
        }
        break;
      case "gg":
      case "G":
        if (this.#isPDF && !this.#operator) {
          this.#goToEdge(key == "G").catch(console.error);
        } else {
          this.#apply(key, count);
        }
        break;
      case "zt":
        this.#scrollTo(0);
        break;
      case "zz":
        this.#scrollTo(0.5);
        break;
      case "zb":
        this.#scrollTo(1);
        break;
      case "*":
      case "#":
        this.searchWord()
          .then(() => {
            if (this.hasMatches) {
              this.next(key == "*" ? count : -count);
            }
          })
          .catch(console.error);
        break;
      case "<Enter>":
        this.#clickFocus("current");
        break;
      case "<Shift-Enter>":
        this.#clickFocus("foreground");
        break;
      default:
        this.#apply(key, count);
    }
  }

  /**
   * Moves, selects or, after an operator, copies.
   *
   * @param {string} key See SurfingkeysMotions.
   * @param {number} count
   * @param {string} [character]
   */
  #apply(key, count, character) {
    let state = this.#state;
    if (this.#operator) {
      count *= this.#operator;
      this.#setOperator(0);
      let text = this.#motions.yank(key, count, state, character);
      if (text) {
        lazy.copy(this.#window, text, this.#motions.getYanked());
      }
    } else {
      let { status } = this;
      this.#state = this.#motions.run(key, count, state, character) ?? state;
      if (this.status != status) {
        this.#onStatus();
      }
    }
    this.#showCaret();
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

  #copySelection(key) {
    let text = this.#motions.yank(key, 1, RANGE) ?? this.#selection.toString();
    lazy.copy(this.#window, text, this.#motions.getYanked());
    let { modeAfterYank } = this.#options;
    if (modeAfterYank) {
      this.#motions.collapseToStart();
      this.#setState(CARET);
      this.#showCaret();
    }
    if (modeAfterYank == "Normal") {
      this.clear();
    }
  }

  // The viewer has to draw the page of a PDF first.
  async #goToEdge(isEnd) {
    let node = await this.#text.getEdge(isEnd);
    if (!node || !this.isActive) {
      return;
    }
    this.#current = isEnd ? Math.max(this.#matches.length - 1, 0) : 0;
    this.#motions.moveTo(node, isEnd ? node.length : 0, this.#state);
    this.#apply("0", 1);
    this.#onStatus();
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
    let rect = this.#motions.getCaretRect(this.#state);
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
