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
`;
const GROUP_STYLE = `
  margin: 0 0 0.4em;
  font: inherit;
  font-weight: bold;
  break-after: avoid;
`;
const ROW_STYLE = `
  display: grid;
  grid-template-columns: 7em 1fr;
  gap: 1em;
  padding: 3px 0;
  break-inside: avoid;
`;
const PICKER_STYLE = `
  display: flex;
  flex-direction: column;
  gap: 0.5em;
  overflow: hidden;
  width: min(90%, 600px);
`;

function createElement(document, name, css, ...children) {
  let element = document.createElement(name);
  element.style.cssText = css;
  element.append(...children);
  return element;
}

function createKeys(document, keys) {
  return keys.map(key =>
    createElement(document, "kbd", "margin-inline-start: 0.6em;", key)
  );
}

/**
 * Commands with their keys, over the page or over DevTools. A name works with
 * api.nativeCommand. Rows of the add-on come in groups and can lack a name.
 */
class Help {
  #focusBack;
  #node;

  constructor({ parent, rows, focusBack, style = "" }) {
    let document = parent.ownerDocument;
    this.#focusBack = focusBack;
    let create = createElement.bind(null, document);
    let createRow = ({ name, description, keys }) =>
      create(
        "div",
        ROW_STYLE,
        create("dt", "text-align: end;", ...createKeys(document, keys)),
        create(
          "dd",
          "margin: 0;",
          description,
          ...(name
            ? [create("code", "display: block; opacity: 0.6;", name)]
            : [])
        )
      );
    let lists = Array.from(
      Map.groupBy(rows, ({ group }) => group),
      ([group, own]) => {
        let list = create("dl", "margin: 0 0 1.5em;", ...own.map(createRow));
        return group
          ? create("section", "", create("h2", GROUP_STYLE, group), list)
          : list;
      }
    );
    this.#node = create(
      "div",
      HELP_STYLE + style,
      create("div", LIST_STYLE, ...lists)
    );
    this.#node.className = "surfingkeys-help";
    this.#node.setAttribute("role", "dialog");
    this.#node.setAttribute("aria-label", "Surfingkeys");
    this.#node.tabIndex = 0;
    this.#node.addEventListener("blur", this);
    this.#node.addEventListener("keydown", this);
    parent.append(this.#node);
    this.#node.focus();
  }

  get isOpen() {
    return this.#node.isConnected;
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
      this.#focusBack();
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

/**
 * The same commands with a field that filters them, to run one of them.
 */
class Picker {
  #focusBack;
  #input;
  #items;
  #list;
  #node;
  #pick;
  #selected;
  #shown;

  constructor({ parent, rows, focusBack, pick, style = "" }) {
    let document = parent.ownerDocument;
    let create = createElement.bind(null, document);
    this.#focusBack = focusBack;
    this.#pick = pick;
    this.#items = rows.map(({ name, description, keys }, index) => {
      let element = create(
        "div",
        ROW_STYLE,
        create("span", "text-align: end;", ...createKeys(document, keys)),
        create(
          "span",
          "",
          description,
          create("code", "display: block; opacity: 0.6;", name)
        )
      );
      element.id = `surfingkeys-command-${index}`;
      element.setAttribute("role", "option");
      element.addEventListener("click", () => this.#run(name));
      let text = `${description} ${name} ${keys.join(" ")}`.toLowerCase();
      return { element, name, text };
    });
    this.#input = create("input", "font: inherit;");
    this.#input.setAttribute("role", "combobox");
    this.#input.setAttribute("aria-label", "Search for a command");
    this.#input.setAttribute("aria-controls", "surfingkeys-commands");
    this.#input.setAttribute("aria-expanded", "true");
    this.#list = create("div", "overflow: auto; min-height: 0;");
    this.#list.id = "surfingkeys-commands";
    this.#list.setAttribute("role", "listbox");
    this.#list.setAttribute("aria-label", "Commands");
    this.#node = create(
      "div",
      HELP_STYLE + PICKER_STYLE + style,
      this.#input,
      this.#list
    );
    this.#node.className = "surfingkeys-commands";
    this.#node.setAttribute("role", "dialog");
    this.#node.setAttribute("aria-label", "Surfingkeys");
    this.#node.addEventListener("mousedown", this);
    this.#input.addEventListener("input", this);
    this.#input.addEventListener("blur", this);
    this.#input.addEventListener("keydown", this);
    parent.append(this.#node);
    this.#filter();
    this.#input.focus();
  }

  get isOpen() {
    return this.#node.isConnected;
  }

  handleEvent(event) {
    switch (event.type) {
      case "mousedown":
        // The field keeps the focus, which closes the list otherwise.
        if (event.target != this.#input) {
          event.preventDefault();
        }
        break;
      case "input":
        this.#filter();
        break;
      case "blur":
        if (this.#node.ownerDocument.activeElement != this.#input) {
          this.#close();
        }
        break;
      case "keydown":
        this.#onKeyDown(event);
        break;
    }
  }

  #onKeyDown(event) {
    let key = keyFromEvent(event);
    if (event.isComposing || !key) {
      return;
    }
    let step = {
      "<ArrowDown>": 1,
      "<Ctrl-n>": 1,
      "<Tab>": 1,
      "<ArrowUp>": -1,
      "<Ctrl-p>": -1,
      "<Shift-Tab>": -1,
    }[key];
    if (step) {
      let count = this.#shown.length;
      let index = this.#shown.indexOf(this.#selected) + step;
      this.#select(this.#shown[(index + count) % count]);
    } else if (key == "<Enter>") {
      if (this.#selected) {
        this.#run(this.#selected.name);
      }
    } else if (Surfingkeys.config.escapeKeys.includes(key)) {
      this.#close();
      this.#focusBack();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  #filter() {
    let words = this.#input.value.toLowerCase().split(/\s+/);
    this.#shown = this.#items.filter(({ text }) =>
      words.every(word => text.includes(word))
    );
    this.#list.replaceChildren(...this.#shown.map(({ element }) => element));
    this.#select(this.#shown[0]);
  }

  #select(item) {
    if (this.#selected) {
      this.#selected.element.style.cssText = ROW_STYLE;
      this.#selected.element.setAttribute("aria-selected", "false");
    }
    this.#selected = item;
    if (!item) {
      this.#input.removeAttribute("aria-activedescendant");
      return;
    }
    item.element.style.cssText = `${ROW_STYLE}
      background: SelectedItem;
      color: SelectedItemText;
    `;
    item.element.setAttribute("aria-selected", "true");
    item.element.scrollIntoView({ block: "nearest" });
    this.#input.setAttribute("aria-activedescendant", item.element.id);
  }

  #run(name) {
    this.#close();
    this.#focusBack();
    this.#pick(name);
  }

  #close() {
    this.#input.removeEventListener("blur", this);
    this.#node.remove();
  }
}

export const SurfingkeysHelp = {
  /**
   * Lists the keys of the selected tab.
   *
   * @param {Window} win
   * @param {object[]} [rows] See show. All native commands by default.
   */
  open(win, rows = describeCommands()) {
    let browser = win.gBrowser.selectedBrowser;
    new Help({
      parent: browser.parentElement,
      rows,
      focusBack: () => browser.focus(),
    });
  },

  /**
   * @param {object} options
   * @param {Element} options.parent
   * @param {object[]} options.rows
   *   With a name, a description and keys each, and a group if there are several.
   * @param {Function} options.focusBack Takes the focus when the list closes.
   * @param {string} [options.style] More style for the list.
   * @returns {{isOpen: boolean}}
   */
  show(options) {
    return new Help(options);
  },

  /**
   * @param {object} options Those of show, and:
   * @param {Function} options.pick Gets the name of the chosen command.
   * @returns {{isOpen: boolean}}
   */
  pick(options) {
    return new Picker(options);
  },
};
