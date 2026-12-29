/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  KeySequence,
  buildKeymap,
  keyFromEvent,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { Surfingkeys } from "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs";
import { describeCommands } from "moz-src:///browser/components/surfingkeys/SurfingkeysLists.sys.mjs";

const STEP = 70;

const HELP_STYLE = `
  place-self: center;
  z-index: 2;
  box-sizing: border-box;
  width: min(90%, 1100px);
  max-height: 85%;
  overflow: auto;
  padding: 1em 1.5em;
  border: 1px solid ThreeDShadow;
  border-radius: 8px;
  box-shadow: 0 4px 24px rgb(0 0 0 / 0.4);
  outline: none;
  background: Field;
  color: FieldText;
`;
const LIST_STYLE = `
  columns: 22em;
  column-gap: 2em;
  margin: 0;
`;
const ROW_STYLE = `
  display: grid;
  grid-template-columns: 7em 1fr;
  gap: 1em;
  padding: 3px 0;
  break-inside: avoid;
`;

/**
 * All native commands with their keys, over the page. A name works with
 * api.nativeCommand. Where the add-on runs, it has such a list of its own.
 */
class Help {
  #browser;
  #node;

  constructor(win) {
    let { document } = win;
    this.#browser = win.gBrowser.selectedBrowser;
    let create = (name, style, ...children) => {
      let element = document.createElement(name);
      element.style.cssText = style;
      element.append(...children);
      return element;
    };
    let rows = describeCommands().map(({ name, description, keys }) =>
      create(
        "div",
        ROW_STYLE,
        create(
          "dt",
          "text-align: end;",
          ...keys.map(key => create("kbd", "margin-inline-start: 0.6em;", key))
        ),
        create(
          "dd",
          "margin: 0;",
          description,
          create("code", "display: block; opacity: 0.6;", name)
        )
      )
    );
    this.#node = create("div", HELP_STYLE, create("dl", LIST_STYLE, ...rows));
    this.#node.className = "surfingkeys-help";
    this.#node.setAttribute("role", "dialog");
    this.#node.setAttribute("aria-label", "Surfingkeys");
    this.#node.tabIndex = 0;
    this.#node.addEventListener("blur", this);
    this.#node.addEventListener("keydown", this);
    this.#browser.parentElement.append(this.#node);
    this.#node.focus();
  }

  handleEvent(event) {
    let win = this.#node.documentGlobal;
    if (event.type == "blur") {
      // The window can lose the focus without the list doing so.
      if (win.document.activeElement != this.#node) {
        this.#close();
      }
      return;
    }
    let { config } = Surfingkeys;
    let keymap = buildKeymap(config);
    let key = keyFromEvent(event);
    let page = this.#node.clientHeight;
    let distance = {
      scrollDown: STEP,
      scrollUp: -STEP,
      scrollHalfPageDown: page / 2,
      scrollHalfPageUp: -page / 2,
      scrollBottom: this.#node.scrollHeight,
    }[keymap[key]];
    if (
      new KeySequence(keymap, config.options).isEscape(key) ||
      keymap[key] == "showHelp" ||
      key == "q"
    ) {
      this.#close();
      this.#browser.focus();
    } else if (distance) {
      this.#node.scrollBy({ top: distance, behavior: "instant" });
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  #close() {
    this.#node.removeEventListener("blur", this);
    this.#node.remove();
  }
}

export const SurfingkeysHelp = {
  /**
   * @param {Window} win
   */
  open(win) {
    new Help(win);
  },
};
