/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { clampCount } from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { getSelectionController } from "moz-src:///browser/components/surfingkeys/SurfingkeysText.sys.mjs";

export const CARET = 1;
export const RANGE = 2;

const SKIPPED_ELEMENTS = new Set([
  "audio",
  "canvas",
  "iframe",
  "noscript",
  "object",
  "option",
  "script",
  "select",
  "style",
  "svg",
  "template",
  "textarea",
  "video",
]);

// Vim keeps the scripts of Japanese and Korean apart, as if they were kinds of
// punctuation.
const WORD =
  /\p{sc=Hira}[\p{sc=Hira}ー]*|\p{sc=Kana}[\p{sc=Kana}ー]*|\p{sc=Han}+|\p{sc=Hang}+|[[\p{L}\p{M}\p{N}_]--[\p{sc=Hira}\p{sc=Kana}\p{sc=Han}\p{sc=Hang}]]+|[^\p{L}\p{M}\p{N}_\s]+/gv;
const BIG_WORD = /\S+/g;
const SENTENCE_END = /[.!?]+[\])"'”’»]*(?=\s|$)|[。！？｡]+[」』）”’]*/g;
const BLANK_LINES = /\n[ \t]*\n\s*/g;
const BRACKETS = "()[]{}";
const PAIRS = {
  "(": "()",
  ")": "()",
  b: "()",
  "[": "[]",
  "]": "[]",
  "{": "{}",
  "}": "{}",
  B: "{}",
  "<": "<>",
  ">": "<>",
};
// An apostrophe isn't a quote.
const QUOTES = {
  '"': [/"[^"]*"/g, /“[^“”]*”/g],
  "'": [
    /(?<![\p{L}\p{N}])'(?:[^']|(?<=\p{L})'(?=\p{L}))*'(?!\p{L})/gu,
    /‘(?:[^‘’]|(?<=\p{L})’(?=\p{L}))*’/gu,
  ],
  "`": [/`[^`]*`/g],
};
QUOTES.q = Object.values(QUOTES).flat();

// A line is what is drawn as one here, so those that differ in Vim are the same.
const SAME_KEYS = new Map([
  ["<ArrowLeft>", "h"],
  ["<ArrowRight>", "l"],
  ["<ArrowDown>", "j"],
  ["<ArrowUp>", "k"],
  ["<Home>", "0"],
  ["<End>", "$"],
  ["<PageDown>", "<Ctrl-f>"],
  ["<PageUp>", "<Ctrl-b>"],
  ["gj", "j"],
  ["gk", "k"],
  ["g0", "0"],
  ["g^", "^"],
  ["g$", "$"],
]);

// How far to look for a bracket, and how many lines a window can have.
const MAX_BLOCKS = 500;
const MAX_LINES = 400;
// The same line can have larger and smaller text.
const MIN_OVERLAP = 0.4;
// How far up to look for a cell that spans rows.
const MAX_ROWS = 100;
// How far apart the points are at which "H", "M" and "L" look for a line.
const LINE_STEP = 4;
// Text for screen readers only is in a box of one pixel.
const MIN_SIZE = 1;

const {
  SCROLL_SYNCHRONOUS,
  SCROLL_VERTICAL_CENTER,
  SCROLL_VERTICAL_NEAREST,
  SELECTION_FOCUS_REGION,
  SELECTION_NORMAL,
} = Ci.nsISelectionController;

// The cell of a table that something is in, unless the page draws no table.
function getCell(node) {
  let cell = node;
  do {
    cell = cell.parentElement?.closest("td, th");
  } while (
    cell &&
    (cell.documentGlobal.getComputedStyle(cell).display != "table-cell" ||
      !HTMLTableRowElement.isInstance(cell.parentElement) ||
      !cell.closest("table"))
  );
  return cell ?? null;
}

/**
 * The text of a paragraph, a table cell and the like as it is drawn: without what
 * white space collapses, and with a line feed for each forced end of a line.
 */
class Block {
  // Which part of the text comes from where: { node, offset, start, length }.
  #parts = [];
  #spans = new Map();
  text = "";

  /**
   * @param {Node} first The first of its text nodes and line breaks.
   * @param {Node} last
   */
  constructor(first, last) {
    this.first = first;
    this.last = last;
  }

  #push(node, offset, text) {
    let start = this.text.length;
    this.#parts.push({ node, offset, start, length: text.length });
    this.text += text;
  }

  /**
   * @param {Text} node
   * @param {string} whiteSpace A value of white-space-collapse.
   */
  addText(node, whiteSpace) {
    let { data } = node;
    this.#push(node, 0, "");
    if (/^(preserve|break-spaces)$/.test(whiteSpace)) {
      this.#push(node, 0, data);
      return;
    }
    let spaces = whiteSpace == "preserve-breaks" ? /[ \t]+/g : /[ \t\n\f\r]+/g;
    let end = 0;
    for (let { 0: run, index } of data.matchAll(spaces)) {
      if (index > end) {
        this.#push(node, end, data.slice(end, index));
      }
      if (this.text && !/[ \n]$/.test(this.text)) {
        this.#push(node, index, " ");
      }
      end = index + run.length;
    }
    if (end < data.length) {
      this.#push(node, end, data.slice(end));
    }
  }

  addBreak(element) {
    let { parentNode } = element;
    this.#push(parentNode, [...parentNode.childNodes].indexOf(element), "\n");
  }

  finish() {
    this.text = this.text.trimEnd();
  }

  /**
   * @param {Text} node One of the nodes of this block.
   * @param {number} offset
   * @returns {number}
   *   The index of what is at the offset, or of what comes next.
   */
  indexOf(node, offset) {
    let index = 0;
    let isFound = false;
    for (let part of this.#parts) {
      if (part.node == node) {
        isFound = true;
        if (offset < part.offset + part.length) {
          return part.start + Math.max(offset - part.offset, 0);
        }
        index = part.start + part.length;
      } else if (isFound) {
        break;
      }
    }
    return index;
  }

  #getPart(index) {
    let low = 0;
    let high = this.#parts.length - 1;
    while (low < high) {
      let middle = (low + high + 1) >> 1;
      if (this.#parts[middle].start <= index) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return this.#parts[low];
  }

  /**
   * @param {number} index
   * @returns {[Node, number]} A place in the document.
   */
  getPlace(index) {
    let { node, offset, start } = this.#getPart(index);
    return [node, offset + index - start];
  }

  // The end of the character that a caret at the index is on.
  getEnd(index) {
    let characters = this.text.slice(index, index + 32);
    let [{ segment }] = new Intl.Segmenter(undefined, {
      granularity: "grapheme",
    }).segment(characters);
    return index + segment.length;
  }

  // The start of the character that ends at an index.
  getStart(end) {
    let from = Math.max(end - 32, 0);
    let segments = new Intl.Segmenter(undefined, {
      granularity: "grapheme",
    }).segment(this.text.slice(from, end));
    return from + segments.containing(end - from - 1).index;
  }

  /**
   * @param {RegExp} pattern
   * @returns {[number, number][]} Where each match starts and ends.
   */
  getSpans(pattern) {
    let spans = this.#spans.get(pattern);
    if (!spans) {
      spans = Array.from(this.text.matchAll(pattern), ({ 0: match, index }) => [
        index,
        index + match.length,
      ]);
      this.#spans.set(pattern, spans);
    }
    return spans;
  }

  // The part between forced ends of a line, which is a line for Vim.
  getLine(index) {
    let start = index ? this.text.lastIndexOf("\n", index - 1) + 1 : 0;
    let end = this.text.indexOf("\n", index);
    return [start, end == -1 ? this.text.length : end];
  }

  getParagraphs() {
    let start = 0;
    let paragraphs = [];
    for (let [from, to] of this.getSpans(BLANK_LINES)) {
      if (from > start) {
        paragraphs.push([start, from]);
      }
      start = to;
    }
    paragraphs.push([start, this.text.length]);
    return paragraphs;
  }

  getSentences() {
    return this.getParagraphs().flatMap(([from, to]) => {
      let sentences = [];
      let start = from;
      for (let { 0: match, index } of this.text
        .slice(from, to)
        .matchAll(SENTENCE_END)) {
        let end = from + index + match.length;
        sentences.push([start, end]);
        start = end + /^\s*/.exec(this.text.slice(end, to))[0].length;
      }
      if (start < to) {
        sentences.push([start, to]);
      }
      return sentences;
    });
  }
}

/**
 * A character: its place in the text of a block.
 *
 * @typedef {object} Position
 * @property {Block} block
 * @property {number} index
 */

/**
 * Vim's motions and text objects for the text of a document. As in Vim, the caret
 * is on a character, and that character is part of the selection. Where they are is
 * read from the selection of the document each time, so that the user can also
 * change it with the mouse.
 *
 * A line is what is drawn as one. A paragraph is a block of text, or in preformatted
 * text what is between blank lines.
 */
export class SurfingkeysMotions {
  // Where the last selection was, for "gv".
  #area = null;
  #blocks = new Map();
  #lastSeek = null;
  // What the selection doesn't tell, for as long as nobody else changes it.
  #memory = null;
  #root;
  #styles = new Map();
  // The document or shadow root that the selection can't leave.
  #tree = null;
  #window;
  #yanked = null;

  /**
   * @param {Window} window
   * @param {() => Element} getRoot What has the text.
   */
  constructor(window, getRoot) {
    this.#window = window;
    this.#root = getRoot;
  }

  get #selection() {
    return this.#window.document.getSelection();
  }

  // Walking the document.

  #getStyle(element) {
    let info = this.#styles.get(element);
    if (!info) {
      let style = this.#window.getComputedStyle(element);
      let { display, overflowX, userSelect } = style;
      // Each piece of a line is a box of its own in the text of a PDF.
      let isPiece = !!element.parentElement?.closest(".textLayer");
      let isSkipped =
        display == "none" ||
        display.startsWith("ruby-text") ||
        style.contentVisibility == "hidden" ||
        SKIPPED_ELEMENTS.has(element.localName);
      if (!isSkipped && overflowX != "visible" && display != "inline") {
        let { width, height } = element.getBoundingClientRect();
        isSkipped = width <= MIN_SIZE || height <= MIN_SIZE;
      }
      info = {
        isBlock: !isPiece && !/^(inline|contents|ruby)/.test(display),
        isSkipped,
        isVisible:
          style.visibility == "visible" &&
          userSelect != "none" &&
          (display == "contents" || element.checkVisibility()),
        whiteSpace: style.whiteSpaceCollapse,
      };
      this.#styles.set(element, info);
    }
    return info;
  }

  #getSibling(node, isBackward) {
    let slot = node.openOrClosedAssignedSlot;
    if (slot) {
      let nodes = slot.assignedNodes();
      return nodes[nodes.indexOf(node) + (isBackward ? -1 : 1)];
    }
    return isBackward ? node.previousSibling : node.nextSibling;
  }

  #getChild(element, isBackward) {
    let nodes = element.localName == "slot" ? element.assignedNodes() : [];
    if (!nodes.length) {
      nodes = (element.openOrClosedShadowRoot ?? element).childNodes;
    }
    return nodes[isBackward ? nodes.length - 1 : 0];
  }

  // The text nodes and line breaks before or after a node, and null for each edge
  // of a block.
  *#walk(node, isBackward) {
    let root = this.#root();
    while (node && node != root) {
      let next = this.#getSibling(node, isBackward);
      if (!next) {
        node = node.openOrClosedAssignedSlot ?? node.parentNode;
        if (ShadowRoot.isInstance(node)) {
          node = node.host;
        }
        if (!node || node == root) {
          return;
        }
        if (Element.isInstance(node) && this.#getStyle(node).isBlock) {
          yield null;
        }
        continue;
      }
      node = next;
      while (Element.isInstance(node)) {
        let { isBlock, isSkipped } = this.#getStyle(node);
        if (isSkipped) {
          break;
        }
        if (node.localName == "br") {
          yield node;
          break;
        }
        if (isBlock) {
          yield null;
        }
        let child = this.#getChild(node, isBackward);
        if (!child) {
          break;
        }
        node = child;
      }
      if (Text.isInstance(node) && this.#hasText(node)) {
        yield node;
      }
    }
  }

  #hasText(node) {
    let parent = node.parentElement ?? node.getRootNode().host;
    return (
      parent &&
      this.#getStyle(parent).isVisible &&
      (!this.#tree || node.getRootNode() == this.#tree)
    );
  }

  /**
   * @param {Text} node
   * @returns {Block} The block that the node is in.
   */
  #getBlock(node) {
    if (this.#blocks.has(node)) {
      return this.#blocks.get(node);
    }
    let nodes = [node];
    for (let isBackward of [true, false]) {
      for (let other of this.#walk(node, isBackward)) {
        if (!other) {
          break;
        }
        nodes[isBackward ? "unshift" : "push"](other);
      }
    }
    let block = new Block(nodes[0], nodes.at(-1));
    for (let other of nodes) {
      if (Text.isInstance(other)) {
        let parent = other.parentElement ?? other.getRootNode().host;
        block.addText(other, this.#getStyle(parent).whiteSpace);
        this.#blocks.set(other, block);
      } else if (block.text) {
        block.addBreak(other);
      }
    }
    block.finish();
    return block;
  }

  // The next block with text.
  #getNextBlock(block, isBackward) {
    return this.#findBlock(isBackward ? block.first : block.last, isBackward);
  }

  #findBlock(from, isBackward) {
    for (let node of this.#walk(from, isBackward)) {
      if (Text.isInstance(node) && node.data.trim()) {
        let block = this.#getBlock(node);
        if (block.text) {
          return block;
        }
      }
    }
    return null;
  }

  #getEdge(isEnd) {
    let node = this.#getChild(this.#root(), isEnd);
    let block =
      node && (this.#findInside(node, isEnd) ?? this.#findBlock(node, isEnd));
    return block ? this.#getBlockEdge(block, isEnd) : null;
  }

  #getBlockEdge(block, isEnd) {
    return { block, index: isEnd ? block.getStart(block.text.length) : 0 };
  }

  // The first or last block with text in a node, or that the node is in itself.
  #findInside(node, isBackward) {
    if (Text.isInstance(node)) {
      let block =
        this.#hasText(node) && node.data.trim() && this.#getBlock(node);
      return block || null;
    }
    if (!Element.isInstance(node) || this.#getStyle(node).isSkipped) {
      return null;
    }
    let child = this.#getChild(node, isBackward);
    let block = null;
    while (child && !block) {
      block = this.#findInside(child, isBackward);
      child = this.#getSibling(child, isBackward);
    }
    return block;
  }

  // Positions and the selection.

  /**
   * @param {Node} node
   * @param {number} offset
   * @param {boolean} [isEnd] Whether to find what is before it.
   * @returns {?Position}
   */
  #locate(node, offset, isEnd = false) {
    if (!Text.isInstance(node)) {
      let child = node.childNodes[isEnd ? offset - 1 : offset];
      let block =
        (child && this.#findInside(child, isEnd)) ??
        this.#findBlock(child ?? node, isEnd);
      return block && this.#getBlockEdge(block, isEnd);
    }
    let block = this.#getBlock(node);
    let index = block.indexOf(node, offset);
    let { length } = block.text;
    if (length && (index || !isEnd)) {
      // As in Vim, the caret is only on the end of a line if that is empty.
      let isAfter =
        isEnd ||
        index >= length ||
        (block.text[index] == "\n" && block.getLine(index)[0] < index);
      return {
        block,
        index: isAfter ? block.getStart(Math.min(index, length)) : index,
      };
    }
    block = this.#findBlock(node, isEnd);
    return block && this.#getBlockEdge(block, isEnd);
  }

  #compare(a, b) {
    if (a.block == b.block) {
      return a.index - b.index;
    }
    return a.block.first.compareDocumentPosition(b.block.first) &
      Node.DOCUMENT_POSITION_PRECEDING
      ? 1
      : -1;
  }

  // Where the caret is, and where the selection started.
  #read(state) {
    let {
      anchorNode,
      anchorOffset,
      direction,
      focusNode,
      focusOffset,
      isCollapsed,
    } = this.#selection;
    if (!focusNode?.isConnected) {
      return null;
    }
    this.#tree = null;
    if (state == RANGE) {
      this.#tree = anchorNode.getRootNode();
      let { isLine, places } = this.#getMemory() ?? {};
      if (isLine) {
        let [anchor, caret] = places.map(place => this.#locate(...place));
        return anchor && caret && { anchor, caret, isLine };
      }
    }
    if (state == CARET || isCollapsed) {
      let caret =
        this.#locate(focusNode, focusOffset) ??
        this.#locate(focusNode, focusOffset, true);
      return caret && { anchor: caret, caret };
    }
    let isBackward = direction == "backward";
    let anchor = this.#locate(anchorNode, anchorOffset, isBackward);
    let caret = this.#locate(focusNode, focusOffset, !isBackward);
    return anchor && caret && { anchor, caret };
  }

  #getPlaces() {
    let { anchorNode, anchorOffset, focusNode, focusOffset } = this.#selection;
    return [anchorNode, anchorOffset, focusNode, focusOffset];
  }

  #getMemory() {
    let places = this.#getPlaces();
    return this.#memory?.selected.every((part, i) => part == places[i])
      ? this.#memory
      : null;
  }

  #getPlace({ block, index }) {
    return block.getPlace(index);
  }

  #getEndPlace({ block, index }) {
    let end = block.getEnd(index);
    let [node, offset] = block.getPlace(end - 1);
    return [node, offset + 1];
  }

  /**
   * @param {Position} anchor
   * @param {Position} caret
   * @param {boolean} [isLine] Whether to select whole lines.
   * @param {number} [x] Which column "j" and "k" go for.
   */
  #select(anchor, caret, isLine = false, x = null) {
    let isBackward = this.#compare(anchor, caret) > 0;
    let [from, to] = isBackward ? [caret, anchor] : [anchor, caret];
    if (isLine) {
      from = this.#getLineEdge(from, false);
      to = this.#getLineEdge(to, true);
    }
    let start = this.#getPlace(from);
    let end = this.#getEndPlace(to);
    let selection = this.#selection;
    if (isBackward) {
      selection.setBaseAndExtent(...end, ...start);
    } else {
      selection.setBaseAndExtent(...start, ...end);
    }
    this.#memory = {
      isLine,
      places: [this.#getPlace(anchor), this.#getPlace(caret)],
      selected: this.#getPlaces(),
      x,
    };
    this.#area = this.#memory;
  }

  #setCaret(caret, x = null) {
    let place = this.#getPlace(caret);
    this.#selection.setPosition(...place);
    this.#memory = {
      isLine: false,
      places: [place, place],
      selected: this.#getPlaces(),
      x,
    };
  }

  // Layout.

  #getRect({ block, index }) {
    let range = this.#window.document.createRange();
    range.setStart(...block.getPlace(index));
    range.setEnd(...this.#getEndPlace({ block, index }));
    let rects = range.getClientRects();
    return rects.item(rects.length - 1);
  }

  #isSameLine(a, b) {
    if (!a?.height || !b?.height) {
      return true;
    }
    let overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return overlap > MIN_OVERLAP * Math.min(a.height, b.height);
  }

  /**
   * The first or the last character of the drawn line that a position is in.
   */
  #getLineEdge({ block, index }, isEnd) {
    let rect = this.#getRect({ block, index });
    let [start, end] = block.getLine(index);
    let limit = isEnd ? Math.max(end - 1, start) : start;
    let direction = isEnd ? 1 : -1;
    for (let step = 16; step; step >>= 1) {
      let next = index + step * direction;
      while (
        (limit - next) * direction >= 0 &&
        this.#isSameLine(rect, this.#getRect({ block, index: next }))
      ) {
        index = next;
        next += step * direction;
      }
    }
    // The space at which a line was wrapped isn't drawn.
    if (
      isEnd &&
      index > start &&
      index < limit &&
      block.text[index] == " " &&
      block.text[index - 1] != " "
    ) {
      index--;
    }
    return { block, index: isEnd ? block.getStart(index + 1) : index };
  }

  // The character of a line that is at a column.
  #getColumn(position, x) {
    let { block, index } = this.#getLineEdge(position, false);
    let end = this.#getLineEdge(position, true).index;
    while (index < end && this.#getRect({ block, index })?.right <= x) {
      index = block.getEnd(index);
    }
    return { block, index: Math.min(index, end) };
  }

  // The next drawn line in the same block, or null.
  #getNextLine(position, isBackward) {
    let { block, index } = this.#getLineEdge(position, !isBackward);
    let { text } = block;
    let isEmpty = place => text[place] == "\n" && text[place - 1] == "\n";
    // There is no text for a caret in the empty line between two <br>.
    let isBreak = place =>
      text[place] == "\n" && !Text.isInstance(block.getPlace(place)[0]);
    if (isBackward) {
      index--;
      while (index > 0 && (isBreak(index) || /[ \n]/.test(text[index]))) {
        if (isEmpty(index) && !isBreak(index)) {
          break;
        }
        index--;
      }
      return index >= 0 ? { block, index } : null;
    }
    if (text[index] != "\n") {
      index = block.getEnd(index);
    }
    index++;
    if (!/\s/.test(text[index - 1])) {
      index--;
    }
    while (isBreak(index)) {
      index++;
    }
    return index < text.length ? { block, index } : null;
  }

  /**
   * Moves by a drawn line. What is below a block is the browser's own idea.
   *
   * @returns {?Position} Null if there is no such line.
   */
  #moveLine(position, isBackward, x) {
    let inBlock = this.#getNextLine(position, isBackward);
    if (inBlock) {
      return this.#getColumn(inBlock, x);
    }
    let selection = this.#selection;
    let rect = this.#getRect(position);
    selection.setPosition(...this.#getPlace(position));
    // At a wrapped line, the start of the line and not the end of the last one.
    selection.interlinePosition = true;
    selection.modify("move", isBackward ? "backward" : "forward", "line");
    let { focusNode, focusOffset } = selection;
    if (!this.#contains(focusNode)) {
      return null;
    }
    let next = this.#locate(focusNode, focusOffset);
    if (!selection.interlinePosition) {
      // The end of a line has the same place as the start of the next one.
      let last = this.#locate(focusNode, focusOffset, true);
      if (
        next?.block == last?.block &&
        !this.#isSameLine(this.#getRect(next), this.#getRect(last))
      ) {
        next = last;
      }
    }
    if (next && this.#isSameLine(rect, this.#getRect(next))) {
      next = null;
    }
    next = this.#moveInTable(position, next, isBackward, x);
    return next && this.#getColumn(next, x);
  }

  // Without this a line motion leaves a table after a single row.
  #moveInTable({ block, index }, next, isBackward, x) {
    let origin = block.first;
    let rect = this.#getRect({ block, index });
    let from = isBackward ? block.first : block.last;
    let table = null;
    for (let cell = getCell(from); cell; cell = getCell(table)) {
      if (next && cell.contains(next.block.first)) {
        break;
      }
      let other = this.#findBlock(from, isBackward);
      let edge = other && this.#getBlockEdge(other, isBackward);
      if (
        edge &&
        cell.contains(other.first) &&
        !this.#isSameLine(rect, this.#getRect(edge))
      ) {
        next = edge;
        break;
      }
      table = cell.closest("table");
      let { rowIndex } = cell.parentElement;
      // A span of 0 is one to the end.
      let start = isBackward
        ? rowIndex - 1
        : rowIndex + (cell.rowSpan || table.rows.length);
      let { left, right } = table.getBoundingClientRect();
      if (x <= left || x >= right) {
        x = cell.getBoundingClientRect().left + 1;
      }
      let found =
        this.#findRow(table, start, isBackward, x) ??
        this.#getCaption(table, isBackward, isBackward);
      if (found) {
        return found;
      }
      from = table;
    }
    let caption = origin.parentElement?.closest("caption");
    if (caption && this.#isAbove(caption) != isBackward) {
      if (next && caption.contains(next.block.first)) {
        return next;
      }
      table = caption.closest("table");
      return this.#enterTable(table, isBackward, x) ?? next;
    }
    if (next && table?.contains(next.block.first)) {
      let other = this.#findBlock(table, isBackward);
      next = other && this.#getBlockEdge(other, isBackward);
    }
    if (!next) {
      return null;
    }

    // The browser enters a table in its first row, also from below.
    let entered = null;
    let element = next.block.first.parentElement;
    while ((element = element?.closest("table")) && !element.contains(origin)) {
      entered = getCell(next.block.first) ? element : null;
      element = element.parentElement;
    }
    return (
      (entered &&
        (this.#getCaption(entered, !isBackward, isBackward) ??
          this.#enterTable(entered, isBackward, x))) ??
      next
    );
  }

  #enterTable(table, isBackward, x) {
    let start = isBackward ? table.rows.length - 1 : 0;
    return this.#findRow(table, start, isBackward, x);
  }

  #isAbove(caption) {
    let { captionSide } = this.#window.getComputedStyle(caption);
    return captionSide == "top";
  }

  // The text of the caption, if that is above or else below the rows.
  #getCaption({ caption }, isAbove, isBackward) {
    let isThere = caption && this.#isAbove(caption) == isAbove;
    let block = isThere && this.#findInside(caption, isBackward);
    return block ? this.#getBlockEdge(block, isBackward) : null;
  }

  // The text at a column in a row, or in the next row that has any.
  #findRow(table, start, isBackward, x) {
    let { rows } = table;
    for (let i = start; i >= 0 && i < rows.length; i += isBackward ? -1 : 1) {
      let found = this.#getTextInRow(rows, i, isBackward, x);
      if (found) {
        return found;
      }
    }
    return null;
  }

  #getTextInRow(rows, index, isBackward, x) {
    let getDistance = cell => {
      let { left, right } = cell.getBoundingClientRect();
      if (left <= x && x < right) {
        return 0;
      }
      // As in Vim, a line that is too short for the column has the caret at its end.
      return right <= x ? x - right + 1 : Infinity;
    };
    let cells = Array.from(rows[index].cells, cell => [
      getDistance(cell),
      cell,
    ]);
    let isMissing = cells.every(([distance]) => distance);
    let last = isMissing ? Math.max(index - MAX_ROWS, 0) : index;
    for (let i = index - 1; i >= last; i--) {
      for (let cell of rows[i].cells) {
        let isSpanning = !cell.rowSpan || i + cell.rowSpan > index;
        if (isSpanning && !getDistance(cell)) {
          cells.push([0, cell]);
        }
      }
    }
    cells.sort(([a], [b]) => (a == b ? 0 : a - b));
    for (let [, cell] of cells) {
      let block = this.#findInside(cell, isBackward);
      if (!block) {
        continue;
      }
      // The cell can have a table itself.
      let inner = getCell(block.first);
      let found =
        inner != cell &&
        cell.contains(inner) &&
        this.#getTextInRow(
          inner.closest("table").rows,
          inner.parentElement.rowIndex,
          isBackward,
          x
        );
      return found || this.#getBlockEdge(block, isBackward);
    }
    return null;
  }

  #contains(node) {
    let root = this.#root();
    while (node && node != root) {
      node = ShadowRoot.isInstance(node) ? node.host : node.parentNode;
    }
    return !!node;
  }

  /**
   * Scrolls to the caret, only as far as needed unless it is out of view.
   *
   * @param {number} state
   */
  reveal(state) {
    let { focusNode } = this.#selection;
    // The page can have emptied or hidden the text, and that can't be scrolled to.
    if (Text.isInstance(focusNode)) {
      let range = this.#window.document.createRange();
      range.selectNodeContents(focusNode);
      if (!range.getClientRects().length) {
        return;
      }
    }
    let rect = this.getCaretRect(state);
    let isInView =
      rect && rect.top >= 0 && rect.bottom <= this.#window.innerHeight;
    try {
      getSelectionController(this.#window).scrollSelectionIntoView(
        SELECTION_NORMAL,
        SELECTION_FOCUS_REGION,
        SCROLL_SYNCHRONOUS |
          (isInView ? SCROLL_VERTICAL_NEAREST : SCROLL_VERTICAL_CENTER)
      );
    } catch {
      // The page has removed the text, and its parent isn't drawn.
    }
  }

  /**
   * @param {number} state
   * @returns {?DOMRect} The character that the caret is on.
   */
  getCaretRect(state) {
    this.#forget();
    let { caret } = this.#read(state) ?? {};
    return caret ? this.#getRect(caret) : null;
  }

  // The document can have changed since.
  #forget() {
    this.#blocks.clear();
    this.#styles.clear();
  }

  /**
   * @returns {boolean} Whether whole lines are selected.
   */
  isLine() {
    return !!this.#getMemory()?.isLine;
  }

  // Motions. Each returns where it leads to, or null.

  #step({ block, index }, isBackward) {
    if (isBackward) {
      if (index) {
        index = block.getStart(index);
        return block.text[index] == "\n"
          ? this.#step({ block, index }, true)
          : { block, index };
      }
      block = this.#getNextBlock(block, true);
      return block && { block, index: block.getStart(block.text.length) };
    }
    index = block.getEnd(index);
    if (index < block.text.length) {
      return block.text[index] == "\n"
        ? this.#step({ block, index }, false)
        : { block, index };
    }
    block = this.#getNextBlock(block, false);
    return block && { block, index: 0 };
  }

  #moveWord({ block, index }, key) {
    let isBackward = /b/i.test(key);
    let isEnd = /e$/i.test(key);
    if (key.startsWith("g")) {
      isBackward = true;
    }
    let pattern = /[WBE]/.test(key) ? BIG_WORD : WORD;
    while (block) {
      let places = block
        .getSpans(pattern)
        .map(([start, end]) => (isEnd ? block.getStart(end) : start));
      let found = isBackward
        ? places.findLast(place => place < index)
        : places.find(place => place > index);
      if (found !== undefined) {
        return { block, index: found };
      }
      block = this.#getNextBlock(block, isBackward);
      index = isBackward ? Infinity : -1;
    }
    return null;
  }

  // To the start or the end of a sentence or paragraph, or of the next one.
  #moveSpan({ block, index }, name, isBackward, isToEnd) {
    while (block) {
      let places = block[name]().map(([start, end]) =>
        isToEnd ? block.getStart(end) : start
      );
      let found = isBackward
        ? places.findLast(place => place < index)
        : places.find(place => place > index);
      if (found !== undefined) {
        return { block, index: found };
      }
      block = this.#getNextBlock(block, isBackward);
      index = isBackward ? Infinity : -1;
    }
    return null;
  }

  #seek(position, { character, isBackward, isTill }, count, isRepeated) {
    let { block, index } = position;
    let [start, end] = block.getLine(index);
    let { text } = block;
    let step = isBackward ? -1 : 1;
    let found = index;
    if (isRepeated && isTill && text[index + step] == character) {
      found += step;
    }
    for (; count > 0; count--) {
      found = isBackward
        ? found > start && text.lastIndexOf(character, found - 1)
        : text.indexOf(character, found + 1);
      if (found === false || found < start || found >= end) {
        return null;
      }
    }
    return { block, index: isTill ? found - step : found };
  }

  #findBracket(position, pair, isBackward) {
    let [opening, closing] = isBackward ? pair : [pair[1], pair[0]];
    let { block, index } = position;
    let depth = 0;
    let step = isBackward ? -1 : 1;
    for (let i = 0; block && i < MAX_BLOCKS; i++) {
      let { text } = block;
      for (; index >= 0 && index < text.length; index += step) {
        if (text[index] == closing) {
          depth++;
        } else if (text[index] == opening && !depth--) {
          return { block, index };
        }
      }
      block = this.#getNextBlock(block, isBackward);
      index = isBackward && block ? block.text.length - 1 : 0;
    }
    return null;
  }

  #matchBracket({ block, index }) {
    let end = block.getLine(index)[1];
    for (; index < end; index++) {
      let place = BRACKETS.indexOf(block.text[index]);
      if (place != -1) {
        let isBackward = place % 2 == 1;
        let pair = BRACKETS.slice(place & ~1, (place & ~1) + 2);
        return this.#findBracket(
          { block, index: index + (isBackward ? -1 : 1) },
          pair,
          isBackward
        );
      }
    }
    return null;
  }

  // Whether it stays where it is when the page scrolls, such as a header.
  #isFixed(position) {
    let [node] = this.#getPlace(position);
    while ((node = node.parentElement ?? node.getRootNode().host)) {
      let { position: value } = this.#window.getComputedStyle(node);
      if (value == "fixed" || value == "sticky") {
        return true;
      }
    }
    return false;
  }

  /**
   * The line at the top, the middle or the bottom of the window, in the column of
   * text that the caret is in and where nothing else covers it.
   */
  #getVisibleLine(position, key, count) {
    let { document, innerHeight, innerWidth } = this.#window;
    let { left = 0 } = this.#getRect(this.#getLineEdge(position, false)) ?? {};
    let x = Math.min(Math.max(left + 1, 0), innerWidth - 1);
    let isFixed = this.#isFixed(position);
    let found = null;
    for (let i = 0; i * LINE_STEP < innerHeight; i++) {
      let y = i * LINE_STEP;
      if (key == "L") {
        y = innerHeight - 1 - y;
      } else if (key == "M") {
        y = (innerHeight + (i % 2 ? -y : y)) / 2;
      }
      let { offsetNode, offset } = document.caretPositionFromPoint(x, y) ?? {};
      if (
        !Text.isInstance(offsetNode) ||
        !this.#hasText(offsetNode) ||
        !this.#contains(offsetNode)
      ) {
        continue;
      }
      let line = this.#locate(offsetNode, offset);
      let rect = line && this.#getRect(line);
      if (
        !rect ||
        rect.top > y ||
        rect.bottom < y ||
        rect.top < 0 ||
        rect.bottom > innerHeight ||
        this.#getRect(this.#getLineEdge(line, true))?.right < left ||
        (!isFixed && this.#isFixed(line))
      ) {
        continue;
      }
      line = this.#getLineEdge(line, false);
      if (!found || this.#compare(line, found)) {
        found = line;
        if (key == "M" || !--count) {
          break;
        }
      }
    }
    return found;
  }

  #moveWindow(position, isBackward, x, share) {
    let { top } = this.#getRect(position) ?? {};
    let distance = this.#window.innerHeight * share;
    let result = null;
    for (let i = 0; i < MAX_LINES; i++) {
      let next = this.#moveLine(result ?? position, isBackward, x);
      if (!next) {
        break;
      }
      result = next;
      if (Math.abs(this.#getRect(result)?.top - top) >= distance) {
        break;
      }
    }
    return result;
  }

  // The first character of a line that isn't blank.
  #getLineText(position) {
    let { block, index } = this.#getLineEdge(position, false);
    let end = this.#getLineEdge(position, true).index;
    while (index < end && /\s/.test(block.text[index])) {
      index++;
    }
    return { block, index };
  }

  /**
   * @param {string} key
   * @param {Position} from
   * @param {number} count
   * @param {?string} character What comes after "f" and the like.
   * @returns {?object}
   *   Null if the key is no motion. "to" is null if it leads nowhere.
   */
  #move(key, from, count, character) {
    key = SAME_KEYS.get(key) ?? key;
    let repeat = move => {
      let to = null;
      for (let i = 0; i < count; i++) {
        let next = move(to ?? from);
        if (!next) {
          break;
        }
        to = next;
      }
      return to;
    };
    switch (key) {
      case "h":
      case "l":
        return { to: repeat(at => this.#step(at, key == "h")) };
      case "j":
      case "k":
      case "<Ctrl-d>":
      case "<Ctrl-u>":
      case "<Ctrl-f>":
      case "<Ctrl-b>": {
        let x = this.#getMemory()?.x ?? this.#getRect(from)?.left + 1;
        let isBackward = /[kub]/.test(key.at(-2) ?? key);
        let to = repeat(at =>
          key.length == 1
            ? this.#moveLine(at, isBackward, x)
            : this.#moveWindow(at, isBackward, x, /[fb]/.test(key.at(-2)) ? 1 : 0.5)
        );
        return { to, x, isLine: true };
      }
      case "w":
      case "b":
      case "e":
      case "ge":
      case "W":
      case "B":
      case "E":
      case "gE": {
        let to = repeat(at => this.#moveWord(at, key));
        let isInclusive = /e/i.test(key);
        if (/w/i.test(key)) {
          let { block, index } = from;
          let end = block.getLine(index)[1];
          let isPast = !to || to.block != block || to.index > end;
          let last = end > index ? block.getStart(end) : index;
          return {
            to: to ?? this.#moveWord(from, key == "w" ? "e" : "E") ?? from,
            // As in Vim, an operator stops at the end of the line.
            until: isPast &&
              (!to || count == 1) && { block, index: last },
          };
        }
        return { to, isInclusive };
      }
      case "(":
      case ")":
        return {
          to:
            repeat(at => this.#moveSpan(at, "getSentences", key == "(")) ??
            (key == ")" ? this.#getEdge(true) : null),
        };
      case "{":
      case "}":
        return {
          to: repeat(at =>
            this.#moveSpan(at, "getParagraphs", key == "{", key == "}")
          ),
          isInclusive: key == "}",
        };
      case "0":
        return { to: this.#getLineEdge(from, false) };
      case "^":
        return { to: this.#getLineText(from) };
      case "+":
      case "-":
      case "_": {
        let left = this.#getRect(from)?.left ?? 0;
        let to = key == "_" ? from : null;
        for (let i = key == "_" ? 1 : 0; i < count; i++) {
          to = this.#moveLine(to ?? from, key == "-", left) ?? to;
        }
        return { to: to && this.#getLineText(to), isLine: true };
      }
      case "|": {
        let { block, index } = this.#getLineEdge(from, false);
        let end = this.#getLineEdge(from, true).index;
        for (let i = 1; i < count && index < end; i++) {
          index = block.getEnd(index);
        }
        return { to: { block, index: Math.min(index, end) } };
      }
      case "$":
      case "g_": {
        let to = repeat(at =>
          at == from
            ? from
            : this.#moveLine(at, false, this.#getRect(at)?.left ?? 0)
        );
        let { block, index } = this.#getLineEdge(to, true);
        let start = this.#getLineEdge(to, false).index;
        while (key == "g_" && index > start && /\s/.test(block.text[index])) {
          index--;
        }
        return {
          to: { block, index },
          x: key == "$" ? Infinity : null,
          isInclusive: true,
        };
      }
      case "gg":
        return { to: this.#getEdge(false), isLine: true };
      case "G": {
        let to = this.#getEdge(true);
        return { to: to && this.#getLineEdge(to, false), isLine: true };
      }
      case "H":
      case "M":
      case "L":
        return { to: this.#getVisibleLine(from, key, count), isLine: true };
      case "%":
        return { to: this.#matchBracket(from), isInclusive: true };
      case "f":
      case "F":
      case "t":
      case "T":
        this.#lastSeek = {
          character,
          isBackward: /[FT]/.test(key),
          isTill: /t/i.test(key),
        };
        return {
          to: this.#seek(from, this.#lastSeek, count, false),
          isInclusive: !this.#lastSeek.isBackward,
        };
      case ";":
      case ",": {
        if (!this.#lastSeek) {
          return { to: null };
        }
        let seek = { ...this.#lastSeek };
        if (key == ",") {
          seek.isBackward = !seek.isBackward;
        }
        return {
          to: this.#seek(from, seek, count, true),
          isInclusive: !seek.isBackward,
        };
      }
    }
    return null;
  }

  // Text objects. Each returns the first and the last character, or null.

  // Words, sentences and paragraphs, with what is between them for "a".
  #getItems(block, kind) {
    let spans = {
      w: () => block.getSpans(WORD),
      W: () => block.getSpans(BIG_WORD),
      s: () => block.getSentences(),
      p: () => block.getParagraphs(),
    }[kind]();
    let items = [];
    let last = 0;
    for (let [start, end] of spans) {
      if (start > last) {
        items.push({ start: last, end: start, isSpace: true });
      }
      items.push({ start, end });
      last = end;
    }
    if (last < block.text.length) {
      items.push({ start: last, end: block.text.length, isSpace: true });
    }
    return items;
  }

  #getItemObject({ from, to, isBackward, isExtending }, isAround, kind, count) {
    let position = isBackward ? from : to;
    if (isExtending) {
      position = this.#step(position, isBackward);
      if (!position) {
        return null;
      }
    }
    let { block, index } = position;
    let start = null;
    let end = null;
    let take = ({ start: first, end: last }) => {
      start = start && !isBackward ? start : { block, index: first };
      end = end && isBackward ? end : { block, index: block.getStart(last) };
    };
    for (let i = 0; i < count; i++) {
      let items = this.#getItems(block, kind);
      if (isBackward) {
        items.reverse();
      }
      let place = items.findIndex(
        item => item.start <= index && index < item.end
      );
      if (place == -1) {
        break;
      }
      let item = items[place];
      let next = items[place + 1];
      take(item);
      if (isAround && next && !!item.isSpace != !!next.isSpace) {
        take(next);
        place++;
      } else if (isAround && !item.isSpace && !i && !isExtending) {
        let before = items[place - 1];
        if (before?.isSpace) {
          start = { block, index: before.start };
        }
      }
      let following = items[place + 1];
      if (following) {
        index = isBackward ? following.end - 1 : following.start;
      } else {
        let other = this.#getNextBlock(block, isBackward);
        if (!other) {
          break;
        }
        block = other;
        index = isBackward ? block.text.length - 1 : 0;
      }
    }
    if (!start) {
      return null;
    }
    return isExtending
      ? { from: isBackward ? start : from, to: isBackward ? to : end }
      : { from: start, to: end };
  }

  #getQuoteObject({ from, to, isExtending }, isAround, quote) {
    let { block, index } = from;
    let { text } = block;
    let [start, end] = block.getLine(index);
    let line = text.slice(start, end);
    let spans = QUOTES[quote]
      .flatMap(pattern =>
        Array.from(line.matchAll(pattern), match => [
          start + match.index,
          start + match.index + match[0].length,
        ])
      )
      .filter(([, last]) => last > index)
      .sort(([a], [b]) => a - b);
    // The innermost around the caret, or else the next.
    let found = spans.findLast(([first]) => first <= index) ?? spans[0];
    if (!found) {
      return null;
    }
    let [first, last] = found;
    let isInnerSelected =
      isExtending && from.index == first + 1 && to.index == last - 2;
    if (!isAround && !isInnerSelected) {
      first++;
      last--;
    } else if (isAround) {
      let after = /^[ \t]*/.exec(text.slice(last, end))[0].length;
      last += after;
      if (!after) {
        first -= /[ \t]*$/.exec(text.slice(start, first))[0].length;
      }
    }
    return first < last
      ? {
          from: { block, index: first },
          to: { block, index: block.getStart(last) },
        }
      : null;
  }

  #getBracketObject({ from, to, isExtending }, isAround, pair, count) {
    let result = null;
    let isSelected = object =>
      isExtending &&
      this.#compare(object.from, from) >= 0 &&
      this.#compare(object.to, to) <= 0;
    let at = from;
    if (at.block.text[at.index] == pair[1]) {
      at = { block: at.block, index: at.index - 1 };
    }
    while (count > 0) {
      let opening = this.#findBracket(at, pair, true);
      let closing =
        opening &&
        this.#findBracket(
          { block: opening.block, index: opening.index + 1 },
          pair,
          false
        );
      if (!closing) {
        return null;
      }
      result = { from: opening, to: closing };
      if (!isAround) {
        result = this.#getInside(opening, closing);
      }
      if (!result || !isSelected(result)) {
        count--;
      }
      at = { block: opening.block, index: opening.index - 1 };
    }
    return result;
  }

  // What is between two brackets, without the ends of lines next to them.
  #getInside(opening, closing) {
    let { block, index } = opening;
    if (
      block == closing.block &&
      !block.text.slice(index + 1, closing.index).trim()
    ) {
      return null;
    }
    index++;
    let rest = block.text.slice(index);
    if (rest.trim()) {
      index += /^(?:[ \t]*\n)?/.exec(rest)[0].length;
    } else {
      block = this.#getNextBlock(block, false);
      index = 0;
    }
    let from = { block, index };
    ({ block, index } = closing);
    rest = block.text.slice(0, index);
    if (rest.trim()) {
      index -= /(?:\n[ \t]*)?$/.exec(rest)[0].length;
    } else {
      block = this.#getNextBlock(block, true);
      index = block.text.length;
    }
    let to = { block, index: block.getStart(index) };
    // Without any text between them, these are the brackets themselves.
    return this.#compare(from, to) > 0 ? null : { from, to };
  }

  // The text of the smallest element that is more than what is selected.
  #getElementObject({ from, to, isExtending }, count) {
    let [element] = this.#getPlace(from);
    let result = null;
    while (count > 0) {
      element = element.parentElement ?? element.getRootNode().host;
      if (!element || !this.#contains(element)) {
        break;
      }
      let first = this.#findTextIn(element, false);
      let last = this.#findTextIn(element, true);
      if (
        !first ||
        !last ||
        this.#compare(first, from) > 0 ||
        this.#compare(last, to) < 0
      ) {
        continue;
      }
      let selected = result ?? (isExtending ? { from, to } : null);
      if (
        !selected ||
        this.#compare(first, selected.from) ||
        this.#compare(last, selected.to)
      ) {
        result = { from: first, to: last };
        count--;
      }
    }
    return result;
  }

  #findTextIn(element, isEnd) {
    let nodes = [];
    let walker = this.#window.document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT
    );
    while (walker.nextNode()) {
      nodes.push(walker.currentNode);
    }
    let node = nodes[isEnd ? "findLast" : "find"](
      ({ data, parentElement }) =>
        data.trim() && parentElement && this.#isShown(parentElement)
    );
    return (
      node && this.#locate(node, isEnd ? node.data.trimEnd().length : 0, isEnd)
    );
  }

  #isShown(element) {
    if (!this.#getStyle(element).isVisible) {
      return false;
    }
    for (; element; element = element.parentElement) {
      if (this.#getStyle(element).isSkipped) {
        return false;
      }
    }
    return true;
  }

  /**
   * @param {string} key What comes after "i" or "a".
   * @param {boolean} isAround
   * @param {object} selected
   * @param {number} count
   * @returns {?{from: Position, to: Position}}
   */
  #getObject(key, isAround, selected, count) {
    if (/^[wWsp]$/.test(key)) {
      return this.#getItemObject(selected, isAround, key, count);
    }
    if (Object.hasOwn(QUOTES, key)) {
      return this.#getQuoteObject(selected, isAround, key);
    }
    if (Object.hasOwn(PAIRS, key)) {
      return this.#getBracketObject(selected, isAround, PAIRS[key], count);
    }
    return key == "t" ? this.#getElementObject(selected, count) : null;
  }

  /**
   * Moves the caret or changes the selection.
   *
   * @param {string} key
   *   A motion, "i" or "a" for a text object, "v", "V", "o", "gv" or "<Esc>".
   * @param {number} count
   * @param {number} state CARET or RANGE
   * @param {string} [character] What was typed after the key, if it takes that.
   * @returns {?number} The new state, or null if nothing has changed.
   */
  run(key, count, state, character) {
    count = clampCount(count);
    this.#forget();
    let current = this.#read(state);
    if (!current) {
      return null;
    }
    let { anchor, caret, isLine = false } = current;
    if (key == "i" || key == "a") {
      let isBackward = this.#compare(anchor, caret) > 0;
      let object = this.#getObject(
        character,
        key == "a",
        {
          from: isBackward ? caret : anchor,
          to: isBackward ? anchor : caret,
          isBackward,
          isExtending: state == RANGE && this.#compare(anchor, caret) != 0,
        },
        count
      );
      if (!object) {
        return null;
      }
      if (isBackward && /^[wWsp]$/.test(character)) {
        this.#select(object.to, object.from);
      } else {
        this.#select(object.from, object.to);
      }
      return RANGE;
    }
    switch (key) {
      case "v":
        if (state == RANGE && !isLine) {
          this.#setCaret(caret);
          return CARET;
        }
        this.#select(anchor, caret);
        return RANGE;
      case "V":
        if (isLine) {
          this.#setCaret(caret);
          return CARET;
        }
        this.#select(anchor, caret, true);
        return RANGE;
      case "<Esc>":
        this.#setCaret(caret);
        return CARET;
      case "o":
        if (state == RANGE) {
          this.#select(caret, anchor, isLine);
        }
        return state;
      case "gv": {
        if (!this.#area?.places.every(([node]) => this.#contains(node))) {
          return null;
        }
        this.#tree = this.#area.places[0][0].getRootNode();
        let places = this.#area.places.map(place => this.#locate(...place));
        if (places.some(place => !place)) {
          return null;
        }
        this.#select(...places, this.#area.isLine);
        return RANGE;
      }
    }
    // Finding a line moves the selection of the document for a moment.
    let selected = this.#getPlaces();
    let { to, x } = this.#move(key, caret, count, character) ?? {};
    if (!to) {
      this.#selection.setBaseAndExtent(...selected);
      return null;
    }
    if (state == RANGE) {
      this.#select(anchor, to, isLine, x);
    } else {
      this.#setCaret(to, x);
    }
    if (key == "gg") {
      // The first text can be in a fixed header.
      this.#window.document.scrollingElement?.scrollTo({
        top: 0,
        behavior: "instant",
      });
    }
    return state;
  }

  /**
   * Goes to a place, such as that of a match.
   *
   * @param {Node} node
   * @param {number} offset
   * @param {number} state
   */
  moveTo(node, offset, state) {
    this.#forget();
    let { anchor, isLine } = (state == RANGE && this.#read(state)) || {};
    if (anchor && node.getRootNode() != this.#tree) {
      return;
    }
    let to = this.#locate(node, offset);
    if (anchor && to) {
      this.#select(anchor, to, isLine);
    } else if (to) {
      this.#setCaret(to);
    }
  }

  /**
   * Gets the text for an operator, and puts the caret where Vim does.
   *
   * @param {string} key
   *   A motion, "i" or "a" for a text object, or "y" for lines. With a selection
   *   only "y" for what is selected, or "Y" for its lines.
   * @param {number} count
   * @param {number} state
   * @param {string} [character] See run.
   * @returns {?string}
   */
  yank(key, count, state, character) {
    count = clampCount(count);
    this.#forget();
    let current = this.#read(state);
    if (!current) {
      return null;
    }
    let { caret } = current;
    let selection = this.#selection;
    let selected = this.#getPlaces();
    let area = this.#area;
    let restore = () => {
      selection.setBaseAndExtent(...selected);
      this.#area = area;
    };
    if (state == RANGE) {
      if (key == "Y") {
        this.#select(current.anchor, caret, true);
      }
      let text = this.#keepYanked();
      restore();
      return text;
    }
    let start = caret;
    if (key == "i" || key == "a") {
      if (this.run(key, count, CARET, character) != RANGE) {
        return null;
      }
      start = this.#locate(selection.anchorNode, selection.anchorOffset);
    } else if (key == "y") {
      let to = caret;
      for (let i = 1; i < count; i++) {
        to = this.#moveLine(to, false, this.#getRect(to)?.left ?? 0) ?? to;
      }
      this.#select(caret, to, true);
    } else {
      let motion = this.#move(key, caret, count, character);
      let { to, until, isInclusive, isLine } = motion ?? {};
      if (!to) {
        restore();
        return null;
      }
      let isBackward = this.#compare(to, caret) < 0;
      let [from, last] = isBackward ? [to, caret] : [caret, to];
      if (until) {
        last = until;
      } else if (!isInclusive && !isLine) {
        if (!this.#compare(from, last)) {
          restore();
          return null;
        }
        last = this.#step(last, true);
      }
      this.#select(from, last, isLine);
      if (isBackward) {
        start = to;
      }
    }
    let text = this.#keepYanked();
    this.#area = area;
    this.#setCaret(start);
    return text;
  }

  #keepYanked() {
    let selection = this.#selection;
    this.#yanked = selection.rangeCount ? selection.getRangeAt(0) : null;
    this.#yanked &&= this.#yanked.cloneRange();
    return selection.toString();
  }

  // What yank has returned the text of last, until this is called.
  getYanked() {
    let yanked = this.#yanked;
    this.#yanked = null;
    return yanked;
  }

  /**
   * Puts the caret at the start of what was selected, as Vim does after "y".
   */
  collapseToStart() {
    this.#forget();
    let { anchor, caret } = this.#read(RANGE) ?? {};
    if (anchor) {
      this.#setCaret(this.#compare(anchor, caret) > 0 ? caret : anchor);
    }
  }
}
