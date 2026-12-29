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

// The controls of DevTools that nothing marks as clickable.
const DEVTOOLS_CONTROLS = [
  "[editable]",
  "[role=treeitem]",
  "[role=row]",
  ".ruleview-propertyname",
  ".ruleview-propertyvalue",
  ".theme-twisty",
  ".arrow",
].join(",");

const FILTERS = {
  links: "a[href]",
  columns: "table > * > tr:first-child > *, table > tr:first-child > *",
  imagesAndButtons: "img, button, [role=button], toolbarbutton",
};

// Content that is replaced, which can be inspected without any text.
const REPLACED =
  "img, svg, video, canvas, iframe, input, textarea, select, object, embed";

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

const HOVER_EVENTS = ["pointerover", "mouseover", "mouseenter"];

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

function isTextField(element) {
  return (
    isEditable(element) &&
    !element.matches("select, menulist, richlistbox") &&
    !element.readOnly
  );
}

function getVisibleElements(window, filter) {
  let elements = [];
  for (let element of iterateElements(window.document)) {
    if (
      filter(element) &&
      element.checkVisibility({ visibilityProperty: true }) &&
      !element.disabled
    ) {
      elements.push(element);
    }
  }
  return elements;
}

/**
 * Focuses the first text field of a document.
 *
 * @param {Window} window
 */
export function focusInput(window) {
  let [field] = getVisibleElements(window, isTextField);
  field?.focus({ focusVisible: true });
}

/**
 * Clicks the link or button to another page of a series.
 *
 * @param {Window} window
 * @param {string} rel
 * @param {string} pattern Matches the text if there is no link with this rel.
 */
export function followLink(window, rel, pattern) {
  let regexp = new RegExp(pattern, "i");
  let controls = getVisibleElements(window, element =>
    element.matches("a, button, [role=button], toolbarbutton")
  );
  let target =
    controls.find(element => element.matches(`[rel~=${rel}]`)) ??
    controls.find(({ id, title, ariaLabel, textContent }) =>
      [textContent.trim(), ariaLabel, title, id].some(
        text => text && text.length < 50 && regexp.test(text)
      )
    );
  if (target) {
    click(target, "current");
  }
}

/**
 * @param {Element} target
 * @param {string} action See HINT_COMMANDS.
 */
export function click(target, action) {
  let window = target.documentGlobal;
  if (target.namespaceURI == XUL_NS) {
    target.focus();
    if (target.localName == "menulist") {
      target.openMenu(true);
    } else {
      target.click();
    }
    return;
  }
  if (action != "hover") {
    target.focus({ focusVisible: true });
    if (isEditable(target)) {
      return;
    }
  }
  let isInTab =
    (action == "background" || action == "foreground") &&
    target.closest("a[href]");
  let isMac = AppConstants.platform == "macosx";
  let rect = getRect(target);
  window.document.notifyUserGestureActivation();
  for (let type of action == "hover" ? HOVER_EVENTS : MOUSE_EVENTS) {
    let EventType =
      type == "click" || type.startsWith("pointer")
        ? window.PointerEvent
        : window.MouseEvent;
    target.dispatchEvent(
      new EventType(type, {
        bubbles: !type.endsWith("enter"),
        cancelable: true,
        composed: true,
        view: window,
        detail: action == "hover" ? 0 : 1,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
        ctrlKey: isInTab && !isMac,
        metaKey: isInTab && isMac,
        shiftKey: isInTab && action == "foreground",
      })
    );
  }
}

// The first line of a wrapped link, whose bounding box can be mostly empty.
function getRect(element) {
  let rects = element.localName == "a" ? element.getClientRects() : [];
  for (let rect of rects) {
    if (rect.width > MIN_SIZE && rect.height > MIN_SIZE) {
      return rect;
    }
  }
  return element.getBoundingClientRect();
}

/**
 * @param {Window} window
 * @param {string} text
 */
export function copy(window, text) {
  Cc["@mozilla.org/widget/clipboardhelper;1"]
    .getService(Ci.nsIClipboardHelper)
    .copyString(text, window.windowGlobalChild.windowContext);
}

/**
 * The link hints of one document.
 */
export class SurfingkeysHints {
  #content = null;
  #copied = [];
  #isClicking = false;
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
   * @param {string} [filter] See HINT_COMMANDS.
   * @param {(Element|Range)[]} [targets] If they are known already.
   * @returns {Promise<number>}
   */
  async collect(filter, targets) {
    targets ??= this.#findClickable(filter);
    targets.sort((a, b) => {
      let [first, second] = [getRect(a), getRect(b)];
      return first.top - second.top || first.left - second.left;
    });
    if (this.#window.browsingContext.parent) {
      targets = await this.#filterVisibleInTab(targets);
    }
    this.#targets = targets.slice(0, MAX_HINTS);
    return this.#targets.length;
  }

  #isWanted(element, filter) {
    switch (filter) {
      case "textFields":
        return isTextField(element);
      case "elements":
        return (
          element.matches(CLICKABLE) ||
          element.matches(REPLACED) ||
          Array.from(element.childNodes).some(
            node => node.nodeType == node.TEXT_NODE && node.data.trim()
          )
        );
    }
    return element.matches(FILTERS[filter]);
  }

  #findClickable(filter) {
    let clickable = CLICKABLE;
    // Whatever a page would get, and more.
    if (filter == "devtools") {
      clickable += `,${DEVTOOLS_CONTROLS}`;
      filter = undefined;
    }
    let window = this.#window;
    let { innerWidth, innerHeight } = window;
    let isInspecting = filter == "elements";
    let controls = new Set();
    let pointers = new Set();
    for (let element of iterateElements(window.document)) {
      let rect = getRect(element);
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
      let isControl = filter
        ? this.#isWanted(element, filter)
        : element.matches(clickable);
      if (filter && !isControl) {
        continue;
      }
      let style = window.getComputedStyle(element);
      if (
        (!isControl && !style.cursor.startsWith("pointer")) ||
        style.visibility != "visible" ||
        (!isInspecting && (element.disabled || element.closest("[inert]"))) ||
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
        isInsideControl ||=
          !isInspecting && controls.has(node) && node.matches("a, button");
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
    return [...controls, ...pointers];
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
    let elementOf = target => target.startContainer?.parentElement ?? target;
    let observer = new this.#window.IntersectionObserver(entries => {
      let visible = new Set(
        entries.filter(entry => entry.isIntersecting).map(entry => entry.target)
      );
      resolve(targets.filter(target => visible.has(elementOf(target))));
    });
    targets.forEach(target => observer.observe(elementOf(target)));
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
    } else if (event.isTrusted && !this.#isClicking) {
      this.#onDismiss();
    }
  }

  #place() {
    let { innerWidth, innerHeight } = this.#window;
    let taken = new Set();
    for (let { node, target } of this.#labels) {
      let rect = getRect(target);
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

  getTarget(index) {
    return this.#targets[index];
  }

  // Several of one session are copied together.
  #copy(text) {
    this.#copied.push(text);
    copy(this.#window, this.#copied.join("\n"));
  }

  activate(index, action) {
    let target = this.#targets[index];
    if (!(target?.startContainer ?? target)?.isConnected) {
      return;
    }
    switch (action) {
      case "copy":
        this.#copy(target.href);
        return;
      case "copyText": {
        let { data } = target.startContainer;
        let isFirst = !data.slice(0, target.startOffset).trim();
        this.#copy(isFirst ? data.trim() : target.toString());
        return;
      }
      case "copyColumn":
        this.#copy(
          Array.from(target.closest("table").rows, row =>
            row.cells[target.cellIndex]?.innerText.trim()
          ).join("\n")
        );
        return;
    }
    this.#isClicking = true;
    click(target, action);
    this.#isClicking = false;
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
