/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const SKIPPED_ELEMENTS = new Set(["noscript", "script", "style", "template"]);
const MIN_SIZE = 4;
// The textAnchorPat of runtime.js in Surfingkeys.
const ANCHOR = /^\s*\S{3,}|\b\S{4,}/g;
const TIMEOUT_MS = 5000;
const POLL_MS = 50;

const MARK_COLORS = ["#000000", "#ffd54f"];
const HIGHLIGHT = "surfingkeys";
// The text that can be selected in a PDF is transparent and in front of the page.
const PDF_MARK_STYLE = `
  ::highlight(${HIGHLIGHT}) { background-color: rgb(255 193 7 / 0.5); }
`;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function getSelectionController(window) {
  return window.docShell
    .QueryInterface(Ci.nsIInterfaceRequestor)
    .getInterface(Ci.nsISelectionDisplay)
    .QueryInterface(Ci.nsISelectionController);
}

/**
 * A place in the text: a match, before it is known where its nodes are.
 *
 * @typedef {object} Match
 * @property {number} index Which of the texts from getTexts it is in.
 * @property {number} start Where it starts there.
 * @property {number} length How long it is.
 */

/**
 * The text of an ordinary document. Each text node is a text of its own, as in
 * Surfingkeys.
 */
export class DocumentText {
  #nodes = [];
  #window;

  constructor(window) {
    this.#window = window;
  }

  get root() {
    let { document } = this.#window;
    return document.body ?? document.documentElement;
  }

  *#walk(root) {
    for (let node of root.childNodes) {
      if (Text.isInstance(node)) {
        yield node;
      } else if (
        Element.isInstance(node) &&
        !SKIPPED_ELEMENTS.has(node.localName)
      ) {
        if (node.openOrClosedShadowRoot) {
          yield* this.#walk(node.openOrClosedShadowRoot);
        }
        yield* this.#walk(node);
      }
    }
  }

  /**
   * All text nodes that can be seen, in the order of the document.
   *
   * @returns {Text[]}
   */
  getNodes() {
    let visible = new Map();
    return Array.from(this.#walk(this.root))
      .filter(node => node.data.trim())
      .filter(node => {
        let parent = node.parentElement ?? node.getRootNode().host;
        if (!visible.has(parent)) {
          let { width, height } = parent.getBoundingClientRect();
          visible.set(
            parent,
            width >= MIN_SIZE &&
              height >= MIN_SIZE &&
              parent.checkVisibility({ visibilityProperty: true })
          );
        }
        return visible.get(parent);
      });
  }

  async getTexts() {
    this.#nodes = this.getNodes();
    return this.#nodes.map(node => node.data);
  }

  getPattern(source, flags) {
    return { source, flags };
  }

  /**
   * @param {Match} match
   * @returns {?Range} Null if it can't be shown at the moment.
   */
  getRange({ index, start, length }) {
    let node = this.#nodes[index];
    if (!node?.isConnected || node.data.length < start + length) {
      return null;
    }
    let range = this.#window.document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + length);
    return range;
  }

  async show(match) {
    return this.getRange(match);
  }

  /**
   * Marks ranges instead of those that are marked. The browser draws this kind of
   * selection, and pages can't see it.
   *
   * @param {Range[]} ranges
   */
  mark(ranges) {
    let selection = getSelectionController(this.#window).getSelection(
      Ci.nsISelectionController.SELECTION_FIND
    );
    selection.removeAllRanges();
    if (ranges.length) {
      selection.setColors(...MARK_COLORS, ...MARK_COLORS);
      ranges.forEach(range => selection.addRange(range));
    }
  }

  /**
   * The first of the matches that is not above the visible part.
   *
   * @param {Match[]} matches
   * @returns {number}
   */
  getFirstVisible(matches) {
    let index = matches.findIndex(
      match => this.getRange(match)?.getBoundingClientRect().top >= 0
    );
    return Math.max(index, 0);
  }

  /**
   * @param {boolean} isEnd
   * @returns {Promise<?Text>} The first or the last text.
   */
  async getEdge(isEnd) {
    return this.getNodes().at(isEnd ? -1 : 0);
  }

  /**
   * The words in the visible part that can get a label.
   *
   * @returns {Range[]}
   */
  getAnchors() {
    let { document, innerHeight, innerWidth } = this.#window;
    let anchors = [];
    for (let node of this.getNodes()) {
      let { top, bottom } = (
        node.parentElement ?? node.getRootNode().host
      ).getBoundingClientRect();
      if (bottom < 0 || top > innerHeight) {
        continue;
      }
      for (let { 0: word, index } of node.data.matchAll(ANCHOR)) {
        let range = document.createRange();
        range.setStart(node, index + word.length - word.trimStart().length);
        range.setEnd(node, index + word.length);
        let rect = range.getBoundingClientRect();
        if (
          rect.width &&
          rect.top >= 0 &&
          rect.left >= 0 &&
          rect.bottom <= innerHeight &&
          rect.right <= innerWidth
        ) {
          anchors.push(range);
        }
      }
    }
    return anchors;
  }
}

/**
 * The text of a PDF. The viewer only has nodes for the pages around the visible
 * one, so this goes by the text that it extracts from the file. Each page is one
 * text, with a line feed for each end of a line.
 */
export class PDFText extends DocumentText {
  #hasStyle = false;
  #pages = null;
  #window;

  static matches(window) {
    return window.document.nodePrincipal.originNoSuffix == "resource://pdf.js";
  }

  constructor(window) {
    super(window);
    this.#window = window;
  }

  get root() {
    return this.#window.document.getElementById("viewer");
  }

  get #app() {
    return Cu.waiveXrays(this.#window).PDFViewerApplication;
  }

  async #extract(pageNumber) {
    let page = await this.#app.pdfDocument.getPage(pageNumber);
    let content = await Cu.waiveXrays(page).getTextContent(
      Cu.cloneInto({ disableNormalization: true }, this.#window)
    );
    let text = "";
    let starts = [];
    for (let { str, hasEOL } of Cu.waiveXrays(content).items) {
      if (str !== undefined) {
        starts.push(text.length);
        text += str + (hasEOL ? "\n" : "");
      }
    }
    return { text, starts };
  }

  async getTexts() {
    if (!this.#pages) {
      await this.#waitFor(() => this.#app?.pdfDocument);
      let numPages = this.#app?.pdfDocument?.numPages ?? 0;
      this.#pages = Promise.all(
        Array.from({ length: numPages }, (_, index) => this.#extract(index + 1))
      );
    }
    try {
      this.#pages = await this.#pages;
    } catch (ex) {
      this.#pages = null;
      throw ex;
    }
    return this.#pages.map(({ text }) => text);
  }

  // Lines are only a matter of layout here, so a space also matches their end, and
  // so does what RegExp.escape makes of one.
  getPattern(source, flags) {
    return {
      source: source.replace(/\\x20|\\[^]| /g, part =>
        part == " " || part == "\\x20" ? "\\s" : part
      ),
      flags: `${flags}m`,
    };
  }

  #getDivs(index) {
    let divs =
      this.#app.pdfViewer.getPageView(index)?._textHighlighter?.textDivs;
    return divs?.length && Array.from(divs).some(div => div.isConnected)
      ? divs
      : null;
  }

  #locate(index, offset, isEnd) {
    let { starts } = this.#pages[index];
    let item = starts.findLastIndex(start =>
      isEnd ? start < offset : start <= offset
    );
    let rest = offset - starts[item];
    // The viewer splits the nodes to highlight what its own find bar finds.
    let walker = this.#window.document.createTreeWalker(
      Cu.unwaiveXrays(this.#getDivs(index)[item]),
      NodeFilter.SHOW_TEXT
    );
    let last = null;
    while (walker.nextNode()) {
      last = walker.currentNode;
      if (rest < last.length || (isEnd && rest == last.length)) {
        return [last, rest];
      }
      rest -= last.length;
    }
    return last && [last, last.length];
  }

  getRange({ index, start, length }) {
    if (!this.#getDivs(index)) {
      return null;
    }
    let from = this.#locate(index, start, false);
    let to = this.#locate(index, start + length, true);
    if (!from || !to) {
      return null;
    }
    let range = this.#window.document.createRange();
    range.setStart(...from);
    range.setEnd(...to);
    return range;
  }

  async #showPage(index) {
    if (!this.#getDivs(index)) {
      this.#app.pdfViewer.currentPageNumber = index + 1;
    }
    await this.#waitFor(() => this.#getDivs(index));
  }

  async #waitFor(condition) {
    for (let time = 0; time < TIMEOUT_MS && !condition(); time += POLL_MS) {
      await wait(POLL_MS);
    }
  }

  async show(match) {
    await this.#showPage(match.index);
    return this.getRange(match);
  }

  mark(ranges) {
    let window = this.#window;
    if (!this.#hasStyle) {
      let sheet = new window.CSSStyleSheet();
      sheet.replaceSync(PDF_MARK_STYLE);
      window.document.adoptedStyleSheets.push(sheet);
      this.#hasStyle = true;
    }
    window.CSS.highlights.set(HIGHLIGHT, new window.Highlight(...ranges));
  }

  getFirstVisible(matches) {
    // The viewer's own number of the page follows later than the scrolling.
    let page = [
      ...this.#window.document.querySelectorAll("#viewer .page"),
    ].findIndex(node => node.getBoundingClientRect().bottom > 0);
    let index = matches.findIndex(match => {
      let range = match.index == page && this.getRange(match);
      return (
        match.index > page || (range && range.getBoundingClientRect().top >= 0)
      );
    });
    return Math.max(index, 0);
  }

  async getEdge(isEnd) {
    let texts = await this.getTexts();
    let index = isEnd ? texts.findLastIndex(text => text.trim()) : 0;
    await this.#showPage(index);
    let divs = this.#getDivs(index);
    let nodes =
      divs &&
      this.getNodes().filter(node => {
        let page = node.parentElement.closest(".page");
        return page?.dataset.pageNumber == index + 1;
      });
    return nodes?.at(isEnd ? -1 : 0);
  }
}
