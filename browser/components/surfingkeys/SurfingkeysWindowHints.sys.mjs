/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hints on the browser's own documents, which are reached without actors.

import {
  SurfingkeysHints,
  containsControl,
  isEditable,
  isInside,
  iterateElements,
  pressMouse,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs";
import { generateLabels } from "moz-src:///browser/components/surfingkeys/SurfingkeysParent.sys.mjs";
import { SurfingkeysScroller } from "moz-src:///browser/components/surfingkeys/SurfingkeysScroll.sys.mjs";

const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";

// Lists below a field, and what is only shown while the mouse is over a tab.
const IGNORED_PANELS = [
  "[type^=autocomplete]",
  "#tab-preview-panel",
  "#tabgroup-preview-panel",
  "#tab-note-preview-panel",
  "#sidebar-opentabs-preview",
].join(",");

const gSessions = new WeakMap();

/**
 * A window and the frames in it that are shown, without those of the page.
 *
 * @param {Window} window
 * @param {(frame: Element) => boolean} [isExcluded]
 * @returns {Window[]}
 */
export function getVisibleWindows(window, isExcluded = () => false) {
  let windows = [window];
  for (let element of iterateElements(window.document)) {
    if (
      element.matches("iframe, browser") &&
      element.contentDocument?.nodePrincipal.isSystemPrincipal &&
      element.checkVisibility({ visibilityProperty: true }) &&
      element.getBoundingClientRect().height &&
      !isExcluded(element)
    ) {
      windows.push(...getVisibleWindows(element.contentWindow, isExcluded));
    }
  }
  return windows;
}

/**
 * @param {Window} win
 * @returns {XULPopupElement[]} Such as the menu and the prompts of the browser.
 */
export function getOpenPanels(win) {
  return Array.from(win.document.querySelectorAll("panel")).filter(
    panel => panel.state == "open" && !panel.matches(IGNORED_PANELS)
  );
}

/**
 * @param {Window} win
 * @returns {?MozBrowser} The document of the popup of an add-on, if one is open.
 */
export function getPopupBrowser(win) {
  return (
    getOpenPanels(win)
      .flatMap(panel =>
        Array.from(panel.querySelectorAll(".webextension-popup-browser"))
      )
      .find(browser => browser.checkVisibility()) ?? null
  );
}

/**
 * The hints of one toolbox or browser window, like a HintSession for a tab.
 */
export class WindowHints {
  #activate;
  #frames = [];
  #isOpen = true;
  #isReady = false;
  #labels = [];
  #prefix = "";
  #queue = [];
  #targets = [];

  // Used by tests.
  static get(owner) {
    return gSessions.get(owner);
  }

  /**
   * @param {object} owner The toolbox or the window.
   */
  constructor(owner) {
    gSessions.set(owner, this);
  }

  get isOpen() {
    return this.#isOpen;
  }

  // Used by tests.
  getLabel(target) {
    return this.#isOpen && this.#isReady
      ? this.#labels[this.#targets.indexOf(target)]
      : null;
  }

  /**
   * @param {() => {groups: object[], activate: (target: Element, index: number) => any}} find
   *   Each group has a window, maybe a panel in it, and a filter or the
   *   targets, see SurfingkeysHints.
   */
  async show(find) {
    if (!this.#isOpen) {
      return;
    }
    try {
      let { groups, activate } = find();
      this.#activate = activate;
      this.#frames = groups.map(group => ({
        ...group,
        hints: new SurfingkeysHints(
          group.window,
          () => this.end(),
          group.panel
        ),
      }));
      let counts = await Promise.all(
        this.#frames.map(({ hints, filter, targets }) =>
          hints.collect(filter, targets)
        )
      );
      if (!this.#isOpen) {
        return;
      }
      this.#targets = this.#frames.flatMap(({ hints }, index) =>
        Array.from({ length: counts[index] }, (_, i) => hints.getTarget(i))
      );
      if (this.#targets.length < 2) {
        this.#finish(0);
        return;
      }
      this.#labels = generateLabels(this.#targets.length);
      let first = 0;
      this.#frames.forEach(({ hints }, index) => {
        let end = first + counts[index];
        hints.show(this.#labels.slice(first, end), first);
        first = end;
      });
      this.#isReady = true;
      this.#queue.splice(0).forEach(key => this.press(key));
    } catch (ex) {
      console.error(ex);
      this.end();
    }
  }

  press(key) {
    if (!this.#isOpen) {
      return;
    }
    if (!this.#isReady) {
      this.#queue.push(key);
      return;
    }
    if (key == "<Backspace>") {
      this.#prefix = this.#prefix.slice(0, -1);
    } else {
      this.#prefix += key.toLowerCase();
    }
    let index = this.#labels.indexOf(this.#prefix);
    if (index != -1) {
      this.#finish(index);
    } else if (this.#labels.some(label => label.startsWith(this.#prefix))) {
      this.#frames.forEach(({ hints }) => hints.filter(this.#prefix));
    } else {
      this.end();
    }
  }

  // See HintSession.
  peek(isPeeking) {
    this.#frames.forEach(({ hints }) => hints.peek(isPeeking));
  }

  // The labels go first, so that they don't see the click.
  #finish(index) {
    let target = this.#targets[index];
    this.end();
    if (target?.isConnected) {
      this.#activate(target, index);
    }
  }

  end() {
    this.#isOpen = false;
    this.#frames.forEach(({ hints }) => hints.destroy());
    this.#frames = [];
  }
}

// Only a field takes the focus away from the page.
function clickControl(target) {
  if (target.matches("menu, menulist, toolbarbutton[type=menu]")) {
    target.openMenu(true);
  } else if (isEditable(target)) {
    target.documentGlobal.focus();
    target.focus({ focusVisible: true });
    target.select?.();
  } else if (target.namespaceURI == XUL_NS) {
    target.click();
  } else {
    pressMouse(target, "current");
  }
}

// Whether a click elsewhere would close one of them.
const hasClosingPanel = panels =>
  panels.some(panel => panel.getAttribute("noautohide") != "true");

function getAreas(window, panel) {
  let { innerWidth, innerHeight } = window;
  return new SurfingkeysScroller(window, { isBrowser: true })
    .getAreas(panel)
    .filter(area => {
      if (panel) {
        return true;
      }
      let rect = area.getBoundingClientRect();
      return (
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < innerWidth &&
        rect.top < innerHeight &&
        !isInside(area, "panel, menupopup, #tabbrowser-tabpanels")
      );
    });
}

// Without pages, and DevTools, which has hints of its own.
function getBrowserWindows(win) {
  return getVisibleWindows(win, frame =>
    win.gBrowser.tabpanels.contains(frame)
  );
}

// What can be scrolled, as groups for WindowHints.
function getScrollGroups(win) {
  let groups = getOpenPanels(win)
    .map(panel => ({
      window: win,
      panel,
      filter: "scrollAreas",
      targets: getAreas(win, panel),
    }))
    .filter(({ targets }) => targets.length);
  if (!hasClosingPanel(groups.map(({ panel }) => panel))) {
    for (let window of getBrowserWindows(win)) {
      groups.push({
        window,
        filter: "scrollAreas",
        targets: getAreas(window),
      });
    }
  }
  return groups;
}

/**
 * @param {XULPopupElement} panel
 * @returns {?Element} The area of the panel that gets the first label.
 */
export function getPanelScrollArea(panel) {
  return getAreas(panel.documentGlobal, panel)[0] ?? null;
}

/**
 * @param {Window} win
 * @returns {?Element} The area of the window that gets the first label.
 */
export function getFirstScrollArea(win) {
  return getScrollGroups(win).flatMap(({ targets }) => targets)[0] ?? null;
}

/**
 * Hints on the browser window itself: its toolbars, tabs, sidebar and panels.
 * An open panel that a click elsewhere would close is labelled alone.
 */
export class BrowserHints extends WindowHints {
  #win;

  constructor(win) {
    super(win);
    this.#win = win;
  }

  start() {
    return this.show(() => {
      let panels = getOpenPanels(this.#win).filter(containsControl);
      let windows = hasClosingPanel(panels) ? [] : getBrowserWindows(this.#win);
      return {
        groups: [
          ...panels.map(panel => ({ window: this.#win, panel })),
          ...windows.map(window => ({ window })),
        ].map(group => ({ ...group, filter: "browser" })),
        activate: clickControl,
      };
    });
  }

  /**
   * Labels what can be scrolled.
   *
   * @param {(area: Element, colorIndex: number) => void} choose
   */
  startScrollAreas(choose) {
    return this.show(() => ({
      groups: getScrollGroups(this.#win),
      activate: choose,
    }));
  }
}
