/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Surfingkeys } from "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs";
import {
  buildKeymap,
  KeySequence,
  keyFromEvent,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

const MAX_HISTORY = 50;
const REFOCUS_MS = 300;

const PROMPT_STYLE = `
  align-self: end;
  z-index: 1;
  justify-self: stretch;
  display: flex;
  gap: 0.5em;
  padding: 6px 10px;
  border-top: 1px solid ThreeDShadow;
  background: Field;
  color: FieldText;
`;
const INPUT_STYLE = `
  flex: 1;
  border: none;
  outline: none;
  padding: 0;
  background: none;
  color: inherit;
  font: inherit;
`;

/**
 * The prompt of Surfingkeys' search, for all pages. SurfingkeysVisual does the
 * search itself, in the document that had the focus.
 */
class Prompt {
  #browser;
  #context;
  // How much was typed before the prompt had the focus.
  #early = 0;
  #history = [];
  #id;
  #index = -1;
  #input;
  #node;
  #openTime = Date.now();
  #status;
  #typed = "";

  constructor(win, browser, context, id) {
    this.#browser = browser;
    this.#context = context;
    this.#id = id;
    let { document } = win;
    this.#node = document.createElement("div");
    this.#node.className = "surfingkeys-find";
    this.#node.style.cssText = PROMPT_STYLE;
    this.#input = document.createElement("input");
    this.#input.style.cssText = INPUT_STYLE;
    this.#input.setAttribute("aria-label", "Find in the page");
    this.#status = document.createElement("span");
    this.#node.append("/", this.#input, this.#status);
    for (let type of ["blur", "input", "keydown"]) {
      this.#input.addEventListener(type, this);
    }
    browser.parentElement.append(this.#node);
    this.#input.focus();
    getHistory(win).then(history => {
      this.#history = history;
    }, console.error);
  }

  handleEvent(event) {
    switch (event.type) {
      case "input":
        this.#typed = this.#input.value;
        this.#index = -1;
        this.#search();
        break;
      case "blur":
        this.#onBlur();
        break;
      case "keydown":
        if (!event.isComposing) {
          this.#onKeyDown(event);
        }
        break;
    }
  }

  #onBlur() {
    let win = this.#input.documentGlobal;
    let { activeElement } = win.document;
    // The window can lose the focus without the prompt doing so.
    if (activeElement == this.#input) {
      return;
    }
    // If the page had just got the focus, its process can ask for it again.
    if (
      activeElement == this.#browser &&
      win.gBrowser.selectedBrowser == this.#browser &&
      Date.now() - this.#openTime < REFOCUS_MS
    ) {
      this.#input.focus();
      return;
    }
    this.#cancel();
  }

  #onKeyDown(event) {
    let sequence = new KeySequence(
      buildKeymap(Surfingkeys.config),
      Surfingkeys.config.options
    );
    if (sequence.isEscape(keyFromEvent(event))) {
      this.#cancel();
      this.#browser.focus();
    } else if (event.key == "Enter") {
      this.#finish(event.ctrlKey);
    } else if (event.key == "ArrowUp" || event.key == "ArrowDown") {
      this.#recall(event.key == "ArrowUp" ? 1 : -1);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  // Goes through the older searches that start with what was typed.
  #recall(step) {
    let history = this.#history.filter(query => query.startsWith(this.#typed));
    this.#index = Math.min(
      Math.max(this.#index + step, -1),
      history.length - 1
    );
    this.#input.value = history[this.#index] ?? this.#typed;
    this.#search();
  }

  #search() {
    send(this.#context, "Find", { query: this.#input.value });
  }

  /**
   * Takes a key that was typed before the prompt had the focus.
   *
   * @param {string} key
   */
  type(key) {
    if (key == "Escape") {
      this.#cancel();
      this.#browser.focus();
    } else if (key == "Enter") {
      this.#finish(false);
    } else {
      this.#input.setRangeText(key, this.#early, this.#early, "end");
      this.#early += key.length;
      this.#typed = this.#input.value;
      this.#search();
    }
  }

  showStatus(status) {
    this.#status.textContent = status;
  }

  #finish(isWord) {
    let query = this.#input.value;
    if (!query || query == ".") {
      return;
    }
    query = isWord ? `\\b${query}\\b` : query;
    this.#close();
    this.#browser.focus();
    addToHistory(this.#browser.documentGlobal, query);
    send(this.#context, "Find", {
      query,
      isDone: true,
      prompt: this.#id,
    });
  }

  #cancel() {
    this.#close();
    send(this.#context, "ClearFind", { prompt: this.#id });
  }

  #close() {
    gPrompts.delete(this.#browser);
    this.#input.removeEventListener("blur", this);
    this.#node.remove();
  }
}

const gPrompts = new WeakMap();

// The last searches, the newest first, for while the add-on is off.
let gHistory = [];

async function getHistory(win) {
  let history = await Surfingkeys.askAddon("getFindHistory");
  if (Array.isArray(history)) {
    gHistory = history.filter(query => typeof query == "string");
  }
  return lazy.PrivateBrowsingUtils.isWindowPrivate(win)
    ? [...(gPrivateHistory.get(win) ?? []), ...gHistory]
    : gHistory;
}

const gPrivateHistory = new WeakMap();

function addToHistory(win, query) {
  let add = history =>
    [query, ...history.filter(other => other != query)].slice(0, MAX_HISTORY);
  if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
    gPrivateHistory.set(win, add(gPrivateHistory.get(win) ?? []));
    return;
  }
  gHistory = add(gHistory);
  Surfingkeys.askAddon("addFindHistory", { query }).catch(console.error);
}

export function send(context, name, data) {
  try {
    context.currentWindowGlobal
      .getActor("Surfingkeys")
      .sendAsyncMessage(name, data);
  } catch {}
}

// The frame that the user is in.
export function getContext({ gBrowser }) {
  let { browsingContext } = gBrowser.selectedBrowser;
  let focused = Services.focus.focusedContentBrowsingContext;
  return focused?.top == browsingContext ? focused : browsingContext;
}

export const SurfingkeysFind = {
  /**
   * @param {Window} win
   * @param {number} [id] What the document calls the prompt.
   */
  open(win, id) {
    let context = getContext(win);
    let browser = win.gBrowser.selectedBrowser;
    gPrompts.set(browser, new Prompt(win, browser, context, id));
  },

  /**
   * @param {MozBrowser} browser
   * @param {string} key
   */
  type(browser, key) {
    gPrompts.get(browser)?.type(key);
  },

  /**
   * Shows the number of matches beside the prompt, which covers the usual place.
   *
   * @param {MozBrowser} browser
   * @param {string} status
   * @returns {boolean} False if there is no prompt.
   */
  showStatus(browser, status) {
    let prompt = gPrompts.get(browser);
    prompt?.showStatus(status);
    return !!prompt;
  },

  /**
   * Goes to another match of the last search.
   *
   * @param {Window} win
   * @param {number} step Negative to go back.
   */
  async next(win, step) {
    let context = getContext(win);
    let [query] = await getHistory(win);
    send(context, "FindNext", { step, query });
  },
};
