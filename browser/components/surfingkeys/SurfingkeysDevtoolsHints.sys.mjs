/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hints inside the toolbox.

import { isFocusWithin } from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtools.sys.mjs";
import {
  describe,
  openAttribute,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsEdit.sys.mjs";
import { scrollToRow } from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsTree.sys.mjs";
import { click } from "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs";
import {
  WindowHints,
  getVisibleWindows,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs";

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
 * The hints of one toolbox.
 */
export class DevtoolsHints extends WindowHints {
  #toolbox;

  constructor(toolbox) {
    super(toolbox);
    this.#toolbox = toolbox;
  }

  /**
   * @param {string} command A name from DEVTOOLS_HINT_COMMANDS.
   * @param {?object} inspector The panel, if it has the focus.
   */
  start(command, inspector) {
    return this.show(() =>
      DEVTOOLS_HINT_COMMANDS[command](this.#toolbox, inspector)
    );
  }
}
