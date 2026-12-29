/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hints inside the toolbox, whose documents are reached without actors.

import { isFocusWithin } from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtools.sys.mjs";
import {
  describe,
  openAttribute,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsEdit.sys.mjs";
import { scrollToRow } from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsTree.sys.mjs";
import {
  SurfingkeysHints,
  click,
  iterateElements,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs";
import { generateLabels } from "moz-src:///browser/components/surfingkeys/SurfingkeysParent.sys.mjs";

const gSessions = new WeakMap();

// A window and the frames in it that are shown, without those of the page.
function getVisibleWindows(window) {
  let windows = [window];
  for (let element of iterateElements(window.document)) {
    if (
      element.matches("iframe, browser") &&
      element.contentDocument?.nodePrincipal.isSystemPrincipal &&
      element.checkVisibility({ visibilityProperty: true }) &&
      element.getBoundingClientRect().height
    ) {
      windows.push(...getVisibleWindows(element.contentWindow));
    }
  }
  return windows;
}

function clickControl(toolbox, target) {
  let { focusedElement } = Services.focus;
  target.documentGlobal.focus();
  click(target, "current");
  // What can't take the focus doesn't take it away either.
  if (!Services.focus.focusedElement && focusedElement?.isConnected) {
    focusedElement.documentGlobal.focus();
    focusedElement.focus();
  }
  // So that the next key still works.
  if (toolbox.win && !isFocusWithin(toolbox.win)) {
    toolbox.win.focus();
  }
}

function hintAttributes(inspector, run) {
  let container =
    inspector &&
    describe(inspector).editable &&
    inspector.markup.getSelectedContainer();
  if (!container) {
    return { groups: [] };
  }
  scrollToRow(inspector.markup, container, "nearest");
  let targets = Array.from(container.editor.attrElements.values()).filter(
    element => element.checkVisibility()
  );
  return {
    groups: [{ window: inspector.markup.win, targets }],
    activate: target =>
      run(target.closest("li.child").container, target.dataset.attr),
  };
}

export const DEVTOOLS_HINT_COMMANDS = {
  hintControls: toolbox => ({
    groups: getVisibleWindows(toolbox.win).map(window => ({
      window,
      filter: "devtools",
    })),
    activate: target => clickControl(toolbox, target),
  }),
  hintEditAttribute: (toolbox, inspector) =>
    hintAttributes(inspector, (container, name) =>
      openAttribute(container, name)
    ),
  hintEditAttributeValue: (toolbox, inspector) =>
    hintAttributes(inspector, (container, name) =>
      openAttribute(container, name, "value")
    ),
  hintEditQuotedValue: (toolbox, inspector) =>
    hintAttributes(inspector, (container, name) =>
      openAttribute(container, name, "quoted")
    ),
  hintDeleteAttribute: (toolbox, inspector) =>
    hintAttributes(inspector, (container, name) =>
      container.removeAttribute(name)
    ),
};

/**
 * The hints of one toolbox, like a HintSession for a tab.
 */
export class DevtoolsHints {
  #activate;
  #frames = [];
  #isOpen = true;
  #isReady = false;
  #labels = [];
  #prefix = "";
  #queue = [];
  #targets = [];
  #toolbox;

  // Used by tests.
  static get(toolbox) {
    return gSessions.get(toolbox);
  }

  constructor(toolbox) {
    this.#toolbox = toolbox;
    gSessions.set(toolbox, this);
  }

  get isOpen() {
    return this.#isOpen;
  }

  // Used by tests.
  getLabel(target) {
    return this.#isReady ? this.#labels[this.#targets.indexOf(target)] : null;
  }

  /**
   * @param {string} command A name from DEVTOOLS_HINT_COMMANDS.
   * @param {?object} inspector The panel, if it has the focus.
   */
  async start(command, inspector) {
    if (!this.#isOpen) {
      return;
    }
    try {
      let { groups, activate } = DEVTOOLS_HINT_COMMANDS[command](
        this.#toolbox,
        inspector
      );
      this.#activate = activate;
      this.#frames = groups.map(group => ({
        ...group,
        hints: new SurfingkeysHints(group.window, () => this.end()),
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
        this.#finish(this.#targets[0]);
        return;
      }
      this.#labels = generateLabels(this.#targets.length);
      let first = 0;
      this.#frames.forEach(({ hints }, index) => {
        hints.show(this.#labels.slice(first, (first += counts[index])));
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
      this.#finish(this.#targets[index]);
    } else if (this.#labels.some(label => label.startsWith(this.#prefix))) {
      this.#frames.forEach(({ hints }) => hints.filter(this.#prefix));
    } else {
      this.end();
    }
  }

  // The labels go first, so that they don't see the click.
  #finish(target) {
    this.end();
    if (target?.isConnected) {
      this.#activate(target);
    }
  }

  end() {
    this.#isOpen = false;
    this.#frames.forEach(({ hints }) => hints.destroy());
    this.#frames = [];
  }
}
