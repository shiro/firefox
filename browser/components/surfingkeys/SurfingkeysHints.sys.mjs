/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";
import {
  AREA_BORDER,
  AREA_STYLE,
  clamp,
  getAreaColor,
  intersect,
  placeLabels,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysLabels.sys.mjs";

const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";

const MAX_HINTS = 2000;
const MIN_SIZE = 4;
// How far a label may be from its element to make space for others.
const MAX_SHIFT = 48;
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

// The same for the browser window.
const BROWSER_CONTROLS = ["menubar > menu", ".tabbrowser-tab"].join(",");

// Popups are searched by themselves, and "x" closes tabs.
const BROWSER_EXCLUDED =
  "panel, menupopup, tooltip, .tabbrowser-tab .tab-close-button";
const PANEL_EXCLUDED = "menupopup, tooltip";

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

const PANEL_HOST_STYLE =
  "position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";

const HOVER_EVENTS = ["pointerover", "mouseover", "mouseenter"];

const LISTENED_EVENTS = ["scroll", "resize", "mousedown", "pagehide"];
const LISTENER_OPTIONS = { capture: true, mozSystemGroup: true };

const STYLE = `
  :host { all: initial; }
  .label {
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
  .label.for-area {
    padding: 2px 8px;
    border-color: #fff;
    background: var(--area-color);
    color: #fff;
    font-size: 18px;
    forced-color-adjust: none;
  }
  .area { ${AREA_STYLE} }
  div[hidden] { display: none; }
  span { opacity: 0.3; }
  .for-area > span { opacity: 0.6; }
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
 * @param {Document|ShadowRoot|Element} root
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
 * Like closest, but also out of shadow roots.
 *
 * @param {Element} element
 * @param {string} selector
 * @returns {boolean}
 */
export function isInside(element, selector) {
  for (let node = element; node; node = parentOf(node)) {
    if (node.matches(selector)) {
      return true;
    }
  }
  return false;
}

// XUL elements such as toolbar buttons only have the attribute.
function isDisabled(element) {
  return (
    element.disabled ||
    (element.namespaceURI == XUL_NS &&
      element.getAttribute("disabled") == "true")
  );
}

/**
 * @param {Element} root
 * @returns {boolean} Whether there is something in it to click.
 */
export function containsControl(root) {
  return iterateElements(root).some(element => element.matches(CLICKABLE));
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
  pressMouse(target, action);
}

/**
 * Sends the events of a click or of hovering, without moving the focus.
 *
 * @param {Element} target
 * @param {string} action See HINT_COMMANDS.
 */
export function pressMouse(target, action) {
  let window = target.documentGlobal;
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
 * @param {?(Element|Range)} source What the text is from.
 */
export function copy(window, text, source) {
  Cc["@mozilla.org/widget/clipboardhelper;1"]
    .getService(Ci.nsIClipboardHelper)
    .copyString(text, window.windowGlobalChild.windowContext);
  window.windowGlobalChild
    .getActor("Surfingkeys")
    .notify(null, undefined, source);
}

/**
 * The link hints of one document.
 */
export class SurfingkeysHints {
  #content = null;
  #copied = [];
  #first = 0;
  #isClicking = false;
  #isForAreas = false;
  #labels = [];
  #onDismiss;
  #panel;
  #targets = [];
  #window;

  /**
   * @param {Window} window
   * @param {() => void} onDismiss
   * @param {XULPopupElement} [panel]
   *   An open panel of the window, to label what is in there instead.
   */
  constructor(window, onDismiss, panel = null) {
    this.#window = window;
    this.#onDismiss = onDismiss;
    this.#panel = panel;
  }

  // What the labels can cover. A panel can reach out of its window.
  get #bounds() {
    let { innerWidth, innerHeight } = this.#window;
    return (
      this.#panel?.getBoundingClientRect() ?? {
        left: 0,
        top: 0,
        right: innerWidth,
        bottom: innerHeight,
      }
    );
  }

  /**
   * Finds the elements to label. Can be called again after scrolling.
   *
   * @param {string} [filter] See HINT_COMMANDS.
   * @param {(Element|Range)[]} [targets] If they are known already.
   * @returns {Promise<number>}
   */
  async collect(filter, targets) {
    this.destroy();
    this.#isForAreas = filter == "scrollAreas";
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
    let isBrowser = filter == "browser";
    // Whatever a page would get, and more.
    if (isBrowser || filter == "devtools") {
      clickable += `,${isBrowser ? BROWSER_CONTROLS : DEVTOOLS_CONTROLS}`;
      filter = undefined;
    }
    let window = this.#window;
    let bounds = this.#bounds;
    let excluded = this.#panel ? PANEL_EXCLUDED : BROWSER_EXCLUDED;
    let isInspecting = filter == "elements";
    let controls = new Set();
    let pointers = new Set();
    for (let element of iterateElements(this.#panel ?? window.document)) {
      let rect = getRect(element);
      if (
        rect.width <= MIN_SIZE ||
        rect.height <= MIN_SIZE ||
        rect.bottom <= bounds.top ||
        rect.right <= bounds.left ||
        rect.top >= bounds.bottom ||
        rect.left >= bounds.right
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
        (!isInspecting &&
          (isDisabled(element) || element.closest("[inert]"))) ||
        (isBrowser && isInside(element, excluded)) ||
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

  // Nothing in a panel can be found by its position.
  #isInView(element, rect) {
    let x = rect.left + rect.width / 2;
    let y = rect.top + rect.height / 2;
    for (
      let node = parentOf(element);
      node && node != this.#panel;
      node = parentOf(node)
    ) {
      let { overflowX, display } = this.#window.getComputedStyle(node);
      if (overflowX == "visible" || display == "contents") {
        continue;
      }
      let area = node.getBoundingClientRect();
      if (x < area.left || x > area.right || y < area.top || y > area.bottom) {
        return false;
      }
    }
    return true;
  }

  #isOnTop(element, rect) {
    if (this.#panel) {
      return this.#isInView(element, rect);
    }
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
   * Draws the labels in anonymous content, which page scripts can't see. That
   * is below all panels, so theirs are inside of them.
   *
   * @param {string[]} labels
   * @param {number} [first]
   *   The number of labels in other documents before these, so that areas of
   *   different documents get different colors too.
   */
  show(labels, first = 0) {
    this.#first = first;
    if (!this.#targets.length) {
      return;
    }
    let { document } = this.#window;
    let root;
    if (this.#panel) {
      this.#content = document.createElement("div");
      this.#content.className = "surfingkeys-hints";
      this.#content.style.cssText = PANEL_HOST_STYLE;
      root = this.#content.attachShadow({ mode: "open" });
      this.#panel.append(this.#content);
      this.#panel.addEventListener("popuphiding", this);
    } else {
      this.#content = document.insertAnonymousContent();
      ({ root } = this.#content);
    }
    // The page's CSP applies to style elements in here, but not to this.
    let sheet = new this.#window.CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets.push(sheet);
    this.#labels = this.#targets.map((target, index) => {
      let node = document.createElement("div");
      node.className = "label";
      node.textContent = labels[index];
      let frame = null;
      if (this.#isForAreas) {
        frame = document.createElement("div");
        frame.className = "area";
        node.classList.add("for-area");
        for (let element of [frame, node]) {
          element.style.setProperty(
            "--area-color",
            getAreaColor(this.getColorIndex(index))
          );
        }
      }
      return { node, frame, target, text: labels[index] };
    });
    // The labels are above all frames.
    root.append(
      ...this.#labels.map(({ frame }) => frame).filter(Boolean),
      ...this.#labels.map(({ node }) => node)
    );
    for (let label of this.#labels) {
      let { width, height } = label.node.getBoundingClientRect();
      Object.assign(label, { width, height });
    }
    this.#place();
    for (let type of LISTENED_EVENTS) {
      this.#window.addEventListener(type, this, LISTENER_OPTIONS);
    }
  }

  handleEvent(event) {
    if (event.type == "popuphiding") {
      if (event.target == this.#panel) {
        this.#onDismiss();
      }
    } else if (event.type == "scroll" || event.type == "resize") {
      this.#place();
    } else if (event.isTrusted && !this.#isClicking) {
      this.#onDismiss();
    }
  }

  // The part of an area that is not scrolled out of the areas around it.
  #getVisibleBox(area, bounds) {
    let { document } = this.#window;
    if (area == document.scrollingElement) {
      return bounds;
    }
    let box = intersect(area.getBoundingClientRect(), bounds);
    let { position } = this.#window.getComputedStyle(area);
    for (
      let node = area.flattenedTreeParentNode;
      node && node != this.#panel && position != "fixed";
      node = node.flattenedTreeParentNode
    ) {
      if (
        !Element.isInstance(node) ||
        node == document.documentElement ||
        node == document.body
      ) {
        continue;
      }
      let style = this.#window.getComputedStyle(node);
      if (position == "absolute" && style.position == "static") {
        continue;
      }
      ({ position } = style);
      if (style.overflowX != "visible" && style.display != "contents") {
        box = intersect(box, node.getBoundingClientRect());
      }
    }
    return box;
  }

  // A label is at the start of its element, or in the center of its area.
  #getWantedPlace({ target, width, height }, bounds) {
    if (!this.#isForAreas) {
      let box = getRect(target);
      let left = clamp(box.left, bounds.left, bounds.right - width);
      let top = clamp(box.top, bounds.top, bounds.bottom - height);
      let near = {
        left: left - MAX_SHIFT,
        top: top - MAX_SHIFT,
        right: left + width + MAX_SHIFT,
        bottom: top + height + MAX_SHIFT,
      };
      return { box, left, top, limits: intersect(near, bounds) };
    }
    let box = this.#getVisibleBox(target, bounds);
    let fits = box.right - box.left >= width && box.bottom - box.top >= height;
    return {
      box,
      left: (box.left + box.right - width) / 2,
      top: (box.top + box.bottom - height) / 2,
      limits: fits ? box : bounds,
    };
  }

  #place() {
    let bounds = this.#bounds;
    let origin = this.#panel
      ? this.#content.getBoundingClientRect()
      : { left: 0, top: 0 };
    let shown = [];
    let hidden = [];
    for (let label of this.#labels) {
      let place = this.#getWantedPlace(label, bounds);
      let { left, top, right, bottom } = intersect(place.box, bounds);
      let isVisible = left < right && top < bottom;
      (isVisible ? shown : hidden).push({ ...label, ...place });
    }
    if (this.#isForAreas) {
      this.#placeFrames(shown, origin);
      // A label has less space to move to in a small area.
      let getSize = ({ box }) =>
        (box.right - box.left) * (box.bottom - box.top);
      shown.sort((a, b) => getSize(a) - getSize(b));
    }
    let places = placeLabels(shown);
    shown.forEach(({ node, frame }, index) => {
      node.style.display = "";
      frame?.style.removeProperty("display");
      node.style.left = `${places[index].left - origin.left}px`;
      node.style.top = `${places[index].top - origin.top}px`;
    });
    for (let { node, frame } of hidden) {
      node.style.display = "none";
      frame?.style.setProperty("display", "none");
    }
  }

  // Of areas with the same box, the later ones are drawn inside the others.
  #placeFrames(labels, origin) {
    let counts = new Map();
    for (let { frame, box } of labels) {
      let key = [box.left, box.top, box.right, box.bottom]
        .map(Math.round)
        .join();
      let count = counts.get(key) ?? 0;
      counts.set(key, count + 1);
      let inset = count * AREA_BORDER;
      frame.style.left = `${box.left - origin.left + inset}px`;
      frame.style.top = `${box.top - origin.top + inset}px`;
      frame.style.width = `${Math.max(0, box.right - box.left - 2 * inset)}px`;
      frame.style.height = `${Math.max(0, box.bottom - box.top - 2 * inset)}px`;
    }
  }

  filter(prefix) {
    let { document } = this.#window;
    for (let { node, frame, text } of this.#labels) {
      node.hidden = !text.startsWith(prefix);
      if (frame) {
        frame.hidden = node.hidden;
      }
      let typed = document.createElement("span");
      typed.textContent = prefix;
      node.replaceChildren(typed, text.slice(prefix.length));
    }
  }

  // The page keeps its labels in place, only out of sight.
  peek(isPeeking) {
    for (let { node, frame } of this.#labels) {
      for (let element of [node, frame]) {
        element?.style.setProperty(
          "visibility",
          isPeeking ? "hidden" : "visible"
        );
      }
    }
  }

  getTarget(index) {
    return this.#targets[index];
  }

  /**
   * @param {number} index
   * @returns {number} See getAreaColor.
   */
  getColorIndex(index) {
    return this.#first + index;
  }

  // Several of one session are copied together.
  #copy(text, target) {
    this.#copied.push(text);
    copy(this.#window, this.#copied.join("\n"), target);
  }

  activate(index, action) {
    let target = this.#targets[index];
    if (!(target?.startContainer ?? target)?.isConnected) {
      return;
    }
    switch (action) {
      case "copy":
        this.#copy(target.href, target);
        return;
      case "copyText": {
        let { data } = target.startContainer;
        let isFirst = !data.slice(0, target.startOffset).trim();
        this.#copy(isFirst ? data.trim() : target.toString(), target);
        return;
      }
      case "copyColumn":
        this.#copy(
          Array.from(target.closest("table").rows, row =>
            row.cells[target.cellIndex]?.innerText.trim()
          ).join("\n"),
          target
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
    if (this.#panel) {
      this.#panel.removeEventListener("popuphiding", this);
      this.#content?.remove();
      this.#content = null;
    } else if (this.#content) {
      try {
        this.#window.document.removeAnonymousContent(this.#content);
      } catch {}
      this.#content = null;
    }
    this.#labels = [];
  }
}
