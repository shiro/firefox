/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";

const MAX_HINTS = 2000;
const MIN_SIZE = 4;
const VISIBILITY_TIMEOUT_MS = 200;

// From isElementClickable in Surfingkeys, plus the XUL controls of about: pages.
const CLICKABLE = [
  "a",
  "button",
  "select",
  "input",
  "textarea",
  "summary",
  "[onclick]",
  "[contenteditable=true]",
  "[role=button]",
  "[role=link]",
  "[role=menuitem]",
  "[role=option]",
  "[role=switch]",
  "[role=tab]",
  "[role=checkbox]",
  "[role=combobox]",
  "[role=menuitemcheckbox]",
  "[role=menuitemradio]",
  "checkbox",
  "menulist",
  "radio",
  "richlistitem",
  "toolbarbutton",
].join(",");

const NON_TEXT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

const MOUSE_EVENTS = [
  "mouseover",
  "pointerdown",
  "mousedown",
  "pointerup",
  "mouseup",
  "click",
];

const LISTENED_EVENTS = ["scroll", "resize", "mousedown", "pagehide"];
const LISTENER_OPTIONS = { capture: true, mozSystemGroup: true };

const STYLE = `
  :host { all: initial; }
  div {
    position: fixed;
    box-sizing: border-box;
    padding: 0 2px;
    border: 1px solid #c38a22;
    border-radius: 3px;
    background: linear-gradient(#fff785, #ffc542);
    box-shadow: 0 3px 7px rgb(0 0 0 / 0.3);
    color: #000;
    font: bold 11px sans-serif;
    text-transform: uppercase;
    white-space: nowrap;
  }
  div[hidden] { display: none; }
  span { opacity: 0.3; }
`;

/**
 * Whether keys typed with this node focused are text, or belong to a control.
 *
 * @param {EventTarget} node
 * @returns {boolean}
 */
export function isEditable(node) {
  if (!Element.isInstance(node)) {
    return false;
  }
  switch (node.localName) {
    case "textarea":
    case "select":
      return true;
    case "input":
      return !NON_TEXT_INPUTS.has(node.type);
  }
  return (
    node.isContentEditable ||
    node.matches("[role=textbox], [role=searchbox], menulist, richlistbox")
  );
}

/**
 * Iterates over the elements of a tree, including those in open shadow roots.
 *
 * @param {Document|ShadowRoot} root
 * @yields {Element}
 */
export function* iterateElements(root) {
  for (let element of root.querySelectorAll("*")) {
    yield element;
    if (element.shadowRoot) {
      yield* iterateElements(element.shadowRoot);
    }
  }
}

function parentOf(element) {
  return element.parentElement ?? element.getRootNode().host ?? null;
}

/**
 * The link hints of one document.
 */
export class SurfingkeysHints {
  #content = null;
  #labels = [];
  #onDismiss;
  #targets = [];
  #window;

  constructor(window, onDismiss) {
    this.#window = window;
    this.#onDismiss = onDismiss;
  }

  /**
   * Finds the elements to label.
   *
   * @returns {Promise<number>}
   */
  async collect() {
    let targets = this.#findClickable();
    if (this.#window.browsingContext.parent) {
      targets = await this.#filterVisibleInTab(targets);
    }
    this.#targets = targets.slice(0, MAX_HINTS);
    return this.#targets.length;
  }

  #findClickable() {
    let window = this.#window;
    let { innerWidth, innerHeight } = window;
    let controls = new Set();
    let pointers = new Set();
    for (let element of iterateElements(window.document)) {
      let rect = this.#getRect(element);
      if (
        rect.width <= MIN_SIZE ||
        rect.height <= MIN_SIZE ||
        rect.bottom <= 0 ||
        rect.right <= 0 ||
        rect.top >= innerHeight ||
        rect.left >= innerWidth
      ) {
        continue;
      }
      let isControl = element.matches(CLICKABLE);
      let style = window.getComputedStyle(element);
      if (
        (!isControl && !style.cursor.startsWith("pointer")) ||
        style.visibility != "visible" ||
        element.disabled ||
        element.closest("[inert]") ||
        !this.#isOnTop(element, rect)
      ) {
        continue;
      }
      (isControl ? controls : pointers).add(element);
    }

    // A pointer cursor is inherited, so it counts only for the outermost element
    // and only when there is no real control around or inside it.
    for (let control of controls) {
      let isInsideControl = false;
      for (let node = parentOf(control); node; node = parentOf(node)) {
        pointers.delete(node);
        isInsideControl ||= controls.has(node) && node.matches("a, button");
      }
      if (isInsideControl) {
        controls.delete(control);
      }
    }
    for (let element of pointers) {
      for (let node = parentOf(element); node; node = parentOf(node)) {
        if (pointers.has(node) || controls.has(node)) {
          pointers.delete(element);
          break;
        }
      }
    }
    return [...controls, ...pointers].sort((a, b) => {
      let [first, second] = [this.#getRect(a), this.#getRect(b)];
      return first.top - second.top || first.left - second.left;
    });
  }

  // The first line of a wrapped link, whose bounding box can be mostly empty.
  #getRect(element) {
    let rects = element.localName == "a" ? element.getClientRects() : [];
    for (let rect of rects) {
      if (rect.width > MIN_SIZE && rect.height > MIN_SIZE) {
        return rect;
      }
    }
    return element.getBoundingClientRect();
  }

  #isOnTop(element, rect) {
    let x = Math.min(
      Math.max(rect.left + rect.width / 2, 0),
      this.#window.innerWidth - 1
    );
    let y = Math.min(
      Math.max(rect.top + rect.height / 2, 0),
      this.#window.innerHeight - 1
    );
    let hit = element.getRootNode().elementFromPoint(x, y);
    if (!hit || element.contains(hit) || hit.contains(element)) {
      return true;
    }
    // Styled checkboxes and radio buttons are often covered by their label.
    return Array.from(element.labels ?? []).some(label => label.contains(hit));
  }

  // A frame can't tell by itself whether it is scrolled out of view, but an
  // intersection observer without a root can.
  #filterVisibleInTab(targets) {
    if (!targets.length) {
      return targets;
    }
    let { promise, resolve } = Promise.withResolvers();
    let observer = new this.#window.IntersectionObserver(entries =>
      resolve(
        entries.filter(entry => entry.isIntersecting).map(entry => entry.target)
      )
    );
    targets.forEach(target => observer.observe(target));
    let timer = this.#window.setTimeout(
      () => resolve([]),
      VISIBILITY_TIMEOUT_MS
    );
    return promise.finally(() => {
      this.#window.clearTimeout(timer);
      observer.disconnect();
    });
  }

  /**
   * Draws the labels in anonymous content, which page scripts can't see.
   *
   * @param {string[]} labels
   */
  show(labels) {
    if (!this.#targets.length) {
      return;
    }
    let { document } = this.#window;
    this.#content = document.insertAnonymousContent();
    // The page's CSP applies to style elements in here, but not to this.
    let sheet = new this.#window.CSSStyleSheet();
    sheet.replaceSync(STYLE);
    this.#content.root.adoptedStyleSheets.push(sheet);
    this.#labels = this.#targets.map((target, index) => {
      let node = document.createElement("div");
      let label = { node, target, text: labels[index] };
      node.textContent = label.text;
      this.#content.root.append(node);
      return label;
    });
    this.#place();
    for (let type of LISTENED_EVENTS) {
      this.#window.addEventListener(type, this, LISTENER_OPTIONS);
    }
  }

  handleEvent(event) {
    if (event.type == "scroll" || event.type == "resize") {
      this.#place();
    } else if (event.isTrusted) {
      this.#onDismiss();
    }
  }

  #place() {
    let { innerWidth, innerHeight } = this.#window;
    let taken = new Set();
    for (let { node, target } of this.#labels) {
      let rect = this.#getRect(target);
      let isVisible =
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < innerHeight &&
        rect.left < innerWidth;
      node.style.display = isVisible ? "" : "none";
      let left = Math.round(Math.min(Math.max(rect.left, 0), innerWidth - 24));
      let top = Math.round(Math.min(Math.max(rect.top, 0), innerHeight - 14));
      while (isVisible && taken.has(`${left},${top}`)) {
        left += 12;
      }
      taken.add(`${left},${top}`);
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
    }
  }

  filter(prefix) {
    let { document } = this.#window;
    for (let { node, text } of this.#labels) {
      node.hidden = !text.startsWith(prefix);
      let typed = document.createElement("span");
      typed.textContent = prefix;
      node.replaceChildren(typed, text.slice(prefix.length));
    }
  }

  activate(index, where) {
    let target = this.#targets[index];
    if (!target?.isConnected) {
      return;
    }
    if (target.namespaceURI == XUL_NS) {
      this.#activateXUL(target);
      return;
    }
    target.focus({ focusVisible: true });
    if (isEditable(target)) {
      return;
    }
    let isInTab = where != "current" && target.closest("a[href]");
    let isMac = AppConstants.platform == "macosx";
    let rect = this.#getRect(target);
    this.#window.document.notifyUserGestureActivation();
    for (let type of MOUSE_EVENTS) {
      let EventType =
        type == "click" || type.startsWith("pointer")
          ? this.#window.PointerEvent
          : this.#window.MouseEvent;
      target.dispatchEvent(
        new EventType(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: this.#window,
          detail: 1,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          ctrlKey: isInTab && !isMac,
          metaKey: isInTab && isMac,
          shiftKey: isInTab && where == "foreground",
        })
      );
    }
  }

  #activateXUL(target) {
    target.focus();
    if (target.localName == "menulist") {
      target.openMenu(true);
    } else {
      target.click();
    }
  }

  destroy() {
    for (let type of LISTENED_EVENTS) {
      this.#window.removeEventListener(type, this, LISTENER_OPTIONS);
    }
    if (this.#content) {
      try {
        this.#window.document.removeAnonymousContent(this.#content);
      } catch {}
      this.#content = null;
    }
    this.#labels = [];
  }
}
