/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  DEVTOOLS_DESCRIPTIONS,
  DevtoolsSequence,
  KEY_ARGUMENT_COMMANDS,
  buildDevtoolsKeymap,
  keyFromEvent,
  parseDevtoolsKeys,
  splitCommand,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import {
  COUNTED,
  JUMPS,
  SelectionHistory,
  TREE_COMMANDS,
  addCompactStyle,
  focusTree,
  showSelected,
  showStart,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsTree.sys.mjs";
import { XPCOMUtils } from "resource://gre/modules/XPCOMUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  DEVTOOLS_HINT_COMMANDS:
    "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsHints.sys.mjs",
  DevToolsShim: "chrome://devtools-startup/content/DevToolsShim.sys.mjs",
  DevtoolsHints:
    "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsHints.sys.mjs",
  EDIT_COMMANDS:
    "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsEdit.sys.mjs",
  REPEATABLE:
    "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsEdit.sys.mjs",
  RULES_COMMANDS:
    "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsRules.sys.mjs",
  SurfingkeysHelp:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHelp.sys.mjs",
  isEditable:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  Surfingkeys: "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs",
});

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "enabled",
  "browser.surfingkeys.enabled",
  false
);

// Selections that the tree itself scrolls to, or should not: a click must not move
// the row, a search scrolls to what it finds, and the last one scrolls smoothly.
const SCROLLED_BY_TREE = new Set([
  "treepanel",
  "inspectorsearch",
  "reveal-from-slot",
]);

const DOCK_HOSTS = new Set(["bottom", "left", "right", "window"]);

// The key, key code and code of the keys that "send:" commands can name.
const SENT_KEYS = {
  Down: ["ArrowDown", 40],
  Up: ["ArrowUp", 38],
  Left: ["ArrowLeft", 37],
  Right: ["ArrowRight", 39],
  Home: ["Home", 36],
  End: ["End", 35],
  PageDown: ["PageDown", 34],
  PageUp: ["PageUp", 33],
  F8: ["F8", 119],
  F10: ["F10", 121],
  F11: ["F11", 122],
  B: ["b", 66, "KeyB"],
  F: ["f", 70, "KeyF"],
  Esc: ["Escape", 27],
};

const LINE_HEIGHT = 20;

// The tools with a field that filters what they show.
const FILTERED_TOOLS = new Set([
  "netmonitor",
  "webconsole",
  "storage",
  "styleeditor",
]);

export function isFocusWithin(win) {
  let context = Services.focus.focusedWindow?.browsingContext;
  while (context && context != win.browsingContext) {
    context = context.parent;
  }
  return !!context;
}

function switchTool(toolbox, id) {
  let isKnown =
    id == "options" ||
    toolbox.component.panelDefinitions.some(tool => tool.id == id);
  return isKnown ? toolbox.selectTool(id) : undefined;
}

function getInspector(toolbox) {
  let panel = toolbox.getPanel("inspector");
  return toolbox.currentToolId == "inspector" && panel?.markup ? panel : null;
}

async function selectInspector(toolbox) {
  if (toolbox.currentToolId != "inspector") {
    await toolbox.selectTool("inspector");
  }
  return getInspector(toolbox);
}

function clickButton(toolbox, name) {
  return toolbox.toolbarButtons
    .find(button => button.id == `command-button-${name}`)
    ?.onClick({});
}

function getSidebarTabs(inspector) {
  return Array.from(
    inspector.panelDoc.querySelectorAll("#inspector-sidebar [role=tab]"),
    tab => tab.id.replace(/-tab$/, "")
  );
}

function isScrollable(element) {
  return (
    element.scrollHeight > element.clientHeight &&
    /^(auto|scroll)$/.test(
      element.documentGlobal.getComputedStyle(element).overflowY
    )
  );
}

// The area around the cursor, or else the page or the largest area in it.
function getScrollArea({ toolbox, context, panelDocument }) {
  let start =
    context == "tree"
      ? getInspector(toolbox)?.markup._selectedContainer?.elt
      : Services.focus.focusedElement;
  if (!start || !isFocusWithin(toolbox.win)) {
    start = panelDocument?.body;
  }
  if (!start) {
    return null;
  }
  let { body, documentElement, scrollingElement } = start.ownerDocument;
  for (let node = start; node; node = node.parentElement) {
    if (node != body && node != documentElement && isScrollable(node)) {
      return node;
    }
  }
  if (scrollingElement?.scrollHeight > scrollingElement?.clientHeight) {
    return scrollingElement;
  }
  let getSize = ({ clientWidth, clientHeight }) => clientWidth * clientHeight;
  return Array.from(body.querySelectorAll("*"))
    .filter(isScrollable)
    .reduce(
      (largest, element) =>
        largest && getSize(largest) >= getSize(element) ? largest : element,
      null
    );
}

function scrollLines(keys, count) {
  let area = getScrollArea(keys);
  if (area) {
    let { lineHeight } = area.documentGlobal.getComputedStyle(area);
    area.scrollBy({
      top: count * (parseFloat(lineHeight) || LINE_HEIGHT),
      behavior: "instant",
    });
  }
}

// What is beside the tree: the splitter, and the rules with the other panes.
function getSidebarElements({ panelDoc }) {
  let box = panelDoc.querySelector(".inspector-sidebar-splitter");
  return Array.from(box.children).slice(1);
}

function isSidebarHidden(inspector) {
  return getSidebarElements(inspector).some(
    ({ style }) => style.display == "none"
  );
}

function showSidebar(inspector, isShown = true) {
  for (let { style } of getSidebarElements(inspector)) {
    if (isShown) {
      style.removeProperty("display");
    } else {
      style.setProperty("display", "none", "important");
    }
  }
}

// The focus goes along if it was in the pane that another tab replaces.
async function selectSidebarTab(keys, id) {
  let inspector = getInspector(keys.toolbox);
  if (!inspector) {
    return;
  }
  showSidebar(inspector);
  if (id == "ruleview" && inspector.isThreePaneModeEnabled) {
    await focusRules(keys);
    return;
  }
  if (!getSidebarTabs(inspector).includes(id)) {
    return;
  }
  let { context } = keys;
  await inspector.sidebar.select(id);
  if (
    context == "sidebar" ||
    (context == "rules" && !inspector.isThreePaneModeEnabled)
  ) {
    await focusSidebar(keys);
  }
}

function moveSidebarTab(keys, offset) {
  let inspector = getInspector(keys.toolbox);
  if (!inspector) {
    return undefined;
  }
  let tabs = getSidebarTabs(inspector);
  let index = tabs.indexOf(inspector.sidebar.getCurrentTabID()) + offset;
  return selectSidebarTab(
    keys,
    tabs[((index % tabs.length) + tabs.length) % tabs.length]
  );
}

async function focusRules(keys) {
  let inspector = await selectInspector(keys.toolbox);
  if (!inspector) {
    return;
  }
  showSidebar(inspector);
  let pane = inspector.panelDoc.getElementById("sidebar-panel-ruleview");
  let active = inspector.panelDoc.activeElement;
  if (pane.contains(active) && active.checkVisibility()) {
    inspector.panelWin.focus();
    active.focus();
    return;
  }
  await lazy.RULES_COMMANDS.nextProperty(inspector, 1, undefined, keys);
}

async function focusSidebar(keys) {
  let inspector = await selectInspector(keys.toolbox);
  let id = inspector?.sidebar.getCurrentTabID();
  if (!id) {
    return;
  }
  if (id == "ruleview") {
    await focusRules(keys);
    return;
  }
  showSidebar(inspector);
  let pane = inspector.panelDoc.getElementById(`${id}-panel`);
  let target = Array.from(pane.querySelectorAll('[tabindex="0"]')).find(
    element => element.checkVisibility()
  );
  if (!target) {
    pane.tabIndex = -1;
    target = pane;
  }
  inspector.panelWin.focus();
  target.focus();
}

const TOOL_COMMANDS = {
  async previousTool({ toolbox }, count) {
    for (; count > 0; count--) {
      await toolbox.selectPreviousTool();
    }
  },
  async nextTool({ toolbox }, count) {
    for (; count > 0; count--) {
      await toolbox.selectNextTool();
    }
  },
  firstTool: ({ toolbox }) =>
    switchTool(toolbox, toolbox.component.panelDefinitions[0]?.id),
  lastTool: ({ toolbox }) =>
    switchTool(toolbox, toolbox.component.panelDefinitions.at(-1)?.id),
  openTool({ toolbox }, count, tool) {
    let id = /^\d+$/.test(tool)
      ? toolbox.component.panelDefinitions[tool - 1]?.id
      : tool;
    return switchTool(toolbox, id);
  },
  lastUsedTool: ({ toolbox, lastUsedTool }) =>
    switchTool(toolbox, lastUsedTool),
  closeToolbox({ toolbox }) {
    toolbox.closeToolbox().catch(console.error);
  },
  toggleSplitConsole: ({ toolbox }) => toolbox.toggleSplitConsole(),
  reloadPage: ({ toolbox }) => toolbox.reload(false),
  reloadPageWithoutCache: ({ toolbox }) => toolbox.reload(true),
  showKeys: keys => keys.showKeys(),
  pickCommand: keys => keys.pickCommand(),
  pickElement: ({ toolbox }) => toolbox.pickerButton?.onClick({}),
  focusNextPane(keys) {
    let { toolbox, context } = keys;
    let inspector = getInspector(toolbox);
    if (!inspector) {
      if (context != "console") {
        return toolbox.splitConsole
          ? TOOL_COMMANDS.focusConsole(keys)
          : undefined;
      }
      if (toolbox.currentToolId != "webconsole") {
        toolbox.doc
          .getElementById(`toolbox-panel-iframe-${toolbox.currentToolId}`)
          ?.contentWindow.focus();
      }
      return undefined;
    }
    let isThreePane = inspector.isThreePaneModeEnabled;
    let isHidden = isSidebarHidden(inspector);
    let panes = [
      "tree",
      ...(isThreePane && !isHidden ? ["rules"] : []),
      ...(isHidden ? [] : ["sidebar"]),
      ...(toolbox.splitConsole ? ["console"] : []),
    ];
    let current = context == "rules" && !isThreePane ? "sidebar" : context;
    let next = panes[(panes.indexOf(current) + 1) % panes.length];
    let command = {
      tree: "focusTree",
      rules: "focusRules",
      sidebar: "focusSidebar",
      console: "focusConsole",
    }[next];
    return TOOL_COMMANDS[command](keys);
  },
  async focusTree({ toolbox }) {
    let inspector = await selectInspector(toolbox);
    if (inspector) {
      focusTree(inspector.markup);
    }
  },
  focusRules,
  focusSidebar,
  focusConsole({ toolbox }) {
    toolbox.getPanel("webconsole")?.hud.ui.window.focus();
    return toolbox.currentToolId == "webconsole"
      ? toolbox.focusConsoleInput()
      : toolbox.openSplitConsole();
  },
  focusPage({ toolbox }) {
    let tab = toolbox.commands.descriptorFront.localTab;
    tab?.documentGlobal.focus();
    tab?.linkedBrowser.focus();
  },
  dock: ({ toolbox }, count, host) =>
    DOCK_HOSTS.has(host) ? toolbox.switchHost(host) : undefined,
  dockAsBefore: ({ toolbox }) => toolbox.switchToPreviousHost(),
  toggleRulers: ({ toolbox }) => clickButton(toolbox, "rulers"),
  toggleMeasuring: ({ toolbox }) => clickButton(toolbox, "measure"),
  toggleResponsiveMode: ({ toolbox }) => clickButton(toolbox, "responsive"),
  previousSidebarTab: (keys, count) => moveSidebarTab(keys, -count),
  nextSidebarTab: (keys, count) => moveSidebarTab(keys, count),
  sidebarTab: (keys, count, id) => selectSidebarTab(keys, id),
  toggleThreePanes({ toolbox }) {
    let inspector = getInspector(toolbox);
    if (!inspector) {
      return undefined;
    }
    showSidebar(inspector);
    return inspector.onSidebarToggle();
  },
  scrollLineDown: (keys, count) => scrollLines(keys, count),
  scrollLineUp: (keys, count) => scrollLines(keys, -count),
  toggleSidebar({ toolbox, context }) {
    let inspector = getInspector(toolbox);
    if (!inspector) {
      return;
    }
    let isHidden = isSidebarHidden(inspector);
    if (!isHidden && context != "tree") {
      focusTree(inspector.markup);
    }
    showSidebar(inspector, isHidden);
  },
  send: (keys, count, key) => keys.send(key, count),
  filterPane(keys) {
    let { toolbox, context } = keys;
    let id = context == "console" ? "webconsole" : toolbox.currentToolId;
    let field =
      context == "sidebar"
        ? keys.panelDocument?.getElementById("computed-searchbox")
        : FILTERED_TOOLS.has(id) &&
          keys.panelDocument?.querySelector(
            "#storage-searchbox, .devtools-filterinput"
          );
    if (!field || !field.checkVisibility()) {
      return keys.send("Ctrl-F", 1);
    }
    field.documentGlobal.focus();
    field.focus();
    field.select();
    return undefined;
  },
  clearConsole({ toolbox }) {
    toolbox
      .getPanel("webconsole")
      ?.hud.ui.window.document.querySelector(".devtools-clear-icon")
      ?.click();
  },
};

/**
 * The keys of one toolbox.
 */
class ToolboxKeys {
  history = new SelectionHistory();
  lastUsedTool = null;
  // The nodes that have a mark, by its letter.
  marks = new Map();

  #consumed = new Set();
  // The element that the key listeners are on.
  #handler = null;
  #help = null;
  #hints = null;
  // How far the tree was scrolled sideways at the last key in one of its fields.
  #fieldScroll = null;
  // For repeatEdit.
  #lastEdit = null;
  #leaving = null;
  // The rule of a field that Escape was pressed in.
  #leftRule = null;
  // Settles when the commands that take a while are done.
  #queued = null;
  // With the configuration and context that its keymap is for.
  #keys = null;
  // While a key of our own is dispatched.
  #sending = false;
  #toolbox;
  #tool;

  constructor(toolbox) {
    this.#toolbox = toolbox;
    this.#tool = toolbox.currentToolId;
    this.#attach();
    this.history.add(toolbox.selection.nodeFront);
    toolbox.selection.on("new-node-front", this.#onSelection);
    toolbox.on("select", this.#onSelectTool);
    toolbox.on("host-changed", this.#attach);
    let inspector = toolbox.getPanel("inspector");
    if (inspector) {
      this.#watchTree(inspector);
    } else {
      toolbox.once("inspector-ready", this.#watchTree);
    }
    toolbox.once("destroy", () => {
      this.#reset();
      this.#detach();
      toolbox.selection.off("new-node-front", this.#onSelection);
      toolbox.off("select", this.#onSelectTool);
      toolbox.off("host-changed", this.#attach);
    });
  }

  #onSelection = (nodeFront, reason) => {
    this.history.add(nodeFront);
    if (!SCROLLED_BY_TREE.has(reason)) {
      this.#showSelected();
    }
  };

  #watchTree = inspector => {
    let update = () => {
      if (inspector.markup) {
        addCompactStyle(inspector.markup);
        this.#showSelected();
      }
    };
    inspector.on("reloaded", update);
    update();
  };

  #showSelected = () => {
    let inspector = getInspector(this.#toolbox);
    if (inspector && lazy.enabled) {
      showSelected(inspector).catch(console.error);
    }
  };

  #onSelectTool = id => {
    if (id != this.#tool) {
      this.#hints?.end();
      this.lastUsedTool = this.#tool;
      this.#tool = id;
    }
  };

  // Moving the toolbox gives it another event handler.
  #attach = () => {
    this.#detach();
    this.#handler = this.#toolbox.getChromeEventHandler();
    this.#handler?.addEventListener("keydown", this, true);
    this.#handler?.addEventListener("keyup", this, true);
  };

  #detach() {
    this.#hints?.end();
    this.#handler?.removeEventListener("keydown", this, true);
    this.#handler?.removeEventListener("keyup", this, true);
    this.#handler = null;
  }

  get toolbox() {
    return this.#toolbox;
  }

  get #window() {
    return this.#toolbox.commands.descriptorFront.localTab?.documentGlobal;
  }

  get #inspector() {
    return this.#toolbox.isSplitConsoleFocused()
      ? null
      : getInspector(this.#toolbox);
  }

  /**
   * Which keys apply, depending on where the focus is.
   *
   * @returns {string} A context of buildDevtoolsKeymap.
   */
  get context() {
    let toolbox = this.#toolbox;
    if (toolbox.isSplitConsoleFocused()) {
      return "console";
    }
    switch (toolbox.currentToolId) {
      case "inspector":
        break;
      case "webconsole":
        return "console";
      case "jsdebugger":
        return "debugger";
      default:
        return "pane";
    }
    let { panelDoc, panelWin } = toolbox.getPanel("inspector") ?? {};
    let pane =
      panelDoc &&
      isFocusWithin(panelWin) &&
      panelDoc.activeElement?.closest(
        "#sidebar-panel-ruleview, #inspector-rules-container, #inspector-sidebar-container"
      );
    if (!pane) {
      return "tree";
    }
    return pane.id == "inspector-sidebar-container" ? "sidebar" : "rules";
  }

  /**
   * The document of the tool that has the focus.
   */
  get panelDocument() {
    let id = this.#toolbox.isSplitConsoleFocused()
      ? "webconsole"
      : this.#toolbox.currentToolId;
    return this.#toolbox.doc.getElementById(`toolbox-panel-iframe-${id}`)
      ?.contentDocument;
  }

  /**
   * Presses a key in whatever has the focus in the toolbox.
   *
   * @param {string} name A key of SENT_KEYS, after "Ctrl-" for the accel key or
   *   "Shift-".
   * @param {number} count
   * @returns {Promise}
   */
  send(name, count) {
    let parts = name.split("-");
    let [key, keyCode, code = key] = SENT_KEYS[parts.pop()] ?? [];
    if (!key) {
      return undefined;
    }
    let isMac = Services.appinfo.OS == "Darwin";
    let modifiers = parts.map(modifier => {
      if (modifier == "Shift") {
        return ["Shift", 16, "ShiftLeft"];
      }
      return isMac ? ["Meta", 224, "MetaLeft"] : ["Control", 17, "ControlLeft"];
    });
    // Not while the key that was typed is still being dispatched.
    return new Promise(resolve =>
      Services.tm.dispatchToMainThread(resolve)
    ).then(() => this.#dispatchKey([key, keyCode, code], modifiers, count));
  }

  #dispatchKey(key, modifiers, count) {
    if (!this.#handler || !isFocusWithin(this.#toolbox.win)) {
      return;
    }
    let win =
      Services.focus.focusedElement?.documentGlobal ??
      Services.focus.focusedWindow;
    let processor = Cc["@mozilla.org/text-input-processor;1"].createInstance(
      Ci.nsITextInputProcessor
    );
    if (!processor.beginInputTransaction(win, () => true)) {
      return;
    }
    let toEvent = ([name, keyCode, code]) =>
      new win.KeyboardEvent("", { key: name, keyCode, code });
    this.#sending = true;
    try {
      for (let modifier of modifiers) {
        processor.keydown(toEvent(modifier));
      }
      for (let i = 0; i < count; i++) {
        processor.keydown(toEvent(key));
        processor.keyup(toEvent(key));
      }
      for (let modifier of modifiers) {
        processor.keyup(toEvent(modifier));
      }
    } finally {
      this.#sending = false;
    }
  }

  showKeys() {
    this.#help = lazy.SurfingkeysHelp.show(this.#getListOptions());
  }

  pickCommand() {
    let options = this.#getListOptions();
    options.rows = options.rows.filter(
      ({ name }) => name != "pickCommand" && !KEY_ARGUMENT_COMMANDS.has(name)
    );
    this.#help = lazy.SurfingkeysHelp.pick({
      ...options,
      pick: command => this.#run({ command, count: 1 }),
    });
  }

  // For a list of the commands that apply where the focus is.
  #getListOptions() {
    let { config } = lazy.Surfingkeys;
    let commands = new Map();
    let keymap = buildDevtoolsKeymap(
      { ...config, escapeKeys: [] },
      this.context
    );
    for (let [keys, command] of Object.entries(keymap)) {
      if (!commands.has(command)) {
        commands.set(command, []);
      }
      commands.get(command).push(keys);
    }
    let win = Services.focus.focusedWindow;
    let element = Services.focus.focusedElement;
    let { doc } = this.#toolbox;
    return {
      parent: doc.body ?? doc.documentElement,
      rows: Array.from(commands, ([name, keys]) => ({
        name,
        description: DEVTOOLS_DESCRIPTIONS[name] ?? name.replace(/^keys:/, ""),
        keys,
      })),
      style: "position: fixed; inset: 0; margin: auto; height: fit-content;",
      focusBack() {
        win?.focus();
        element?.focus();
      },
    };
  }

  handleEvent(event) {
    if (!event.isTrusted || !lazy.enabled || this.#sending) {
      return;
    }
    if (event.type == "keyup") {
      if (event.code == "Space" && this.#hints?.isOpen) {
        this.#hints.peek(false);
      }
      if (this.#consumed.delete(event.code)) {
        this.#consume(event);
      }
      if (this.#leftRule && event.key == "Escape") {
        this.#keepInRule(this.#leftRule);
        this.#leftRule = null;
      }
      if (this.#fieldScroll !== null && !this.#isTyping(event)) {
        this.#keepScroll(event, this.#fieldScroll);
        this.#fieldScroll = null;
      }
      return;
    }
    if (this.#hints?.isOpen) {
      let key = keyFromEvent(event);
      if (key) {
        this.#consume(event);
        this.#consumed.add(event.code);
        if (key == "<Space>") {
          this.#hints.peek(true);
        } else {
          this.#hints.press(key);
        }
      }
      return;
    }
    if (this.#help?.isOpen) {
      return;
    }

    let { config } = lazy.Surfingkeys;
    let { context } = this;
    if (this.#keys?.config != config || this.#keys.context != context) {
      this.#reset();
      this.#keys = {
        config,
        context,
        sequence: new DevtoolsSequence(
          buildDevtoolsKeymap(config, context),
          context,
          config.options
        ),
      };
    }
    let { sequence } = this.#keys;
    let key = keyFromEvent(event);
    this.#fieldScroll = null;
    if (this.#isTyping(event)) {
      let { doc, win } = this.#inspector?.markup ?? {};
      if (event.composedTarget.ownerDocument == doc) {
        this.#fieldScroll = win.scrollX;
      }
      this.#reset();
      if (sequence.isEscape(key) && !event.isComposing) {
        this.#leaveField(event, key);
      }
      return;
    }
    if (!key) {
      return;
    }
    let result = sequence.feed(key);
    if (!result) {
      this.#showTyped(sequence.typed);
      return;
    }
    this.#consume(event);
    this.#consumed.add(event.code);
    this.#showTyped(sequence.typed);
    if (result.command) {
      this.#run(result);
    }
  }

  #isTyping(event) {
    if (event.isComposing || event.keyCode == event.DOM_VK_PROCESSKEY) {
      return true;
    }
    let target = event.composedTarget;
    // Source editors that are read-only still take the focus like text fields.
    if (target.readOnly || target.closest?.("[aria-readonly=true]")) {
      return false;
    }
    let { IMEStatus } = target.documentGlobal.windowUtils;
    return (
      lazy.isEditable(target) ||
      IMEStatus == Ci.nsIDOMWindowUtils.IME_STATUS_ENABLED ||
      IMEStatus == Ci.nsIDOMWindowUtils.IME_STATUS_PASSWORD
    );
  }

  #leaveField(event, key) {
    if (this.#toolbox.isSplitConsoleFocused()) {
      return;
    }
    let target = event.composedTarget;
    let inspector = this.#inspector;
    if (inspector && target == inspector.searchBox) {
      if (!inspector.searchSuggestions.searchPopup?.isOpen) {
        this.#consume(event);
        this.#consumed.add(event.code);
        focusTree(inspector.markup);
      }
      return;
    }
    let searchBox = target.closest(".devtools-searchbox");
    if (searchBox && !searchBox.querySelector(".devtools-autocomplete-popup")) {
      this.#consume(event);
      this.#consumed.add(event.code);
      this.#leaveSearchBox(target);
      return;
    }
    this.#leftRule = target.closest(".ruleview-rule");
    // Fields only know Escape, which some take back what was typed for.
    if (key != "<Esc>") {
      this.#consume(event);
      this.#consumed.add(event.code);
      let rule = this.#leftRule;
      this.#leftRule = null;
      this.send("Esc", 1).then(() => rule && this.#keepInRule(rule));
    }
    // On keypress, since some fields only handle Escape then, after their own
    // listeners and before the one that opens the split console.
    this.#leaving?.abort();
    this.#leaving = new target.documentGlobal.AbortController();
    let { signal } = this.#leaving;
    target.addEventListener(
      "keypress",
      keypress => {
        if (
          keypress.keyCode == keypress.DOM_VK_ESCAPE &&
          !keypress.defaultPrevented
        ) {
          keypress.preventDefault();
          keypress.stopPropagation();
          target.blur();
        }
      },
      { signal }
    );
    target.addEventListener("keyup", () => this.#leaving.abort(), { signal });
  }

  // The attribute that gets the focus after its field can be far to the right.
  #keepScroll(event, left) {
    let { markup } = this.#inspector ?? {};
    if (markup && event.key != "Tab") {
      markup.win.scrollTo({ left });
      showStart(markup, markup._selectedContainer);
    }
  }

  // The field of a new declaration is removed with the focus in it.
  #keepInRule(rule) {
    let { body, activeElement } = rule.ownerDocument;
    if (rule.isConnected && activeElement == body) {
      let names = rule.querySelectorAll(".ruleview-propertyname");
      (
        names[names.length - 1] ??
        rule.querySelector(".ruleview-selectors-container")
      )?.focus({ focusVisible: true });
    }
  }

  // Goes on to what the box filters. DevTools itself would empty the box.
  #leaveSearchBox(field) {
    let inspector = this.#inspector;
    let results = {
      "ruleview-searchbox": "ruleview-container-focusable",
      "computed-searchbox": "computed-container-focusable",
    }[field.id];
    if (!inspector || !results) {
      field.blur();
      return;
    }
    inspector.panelDoc.getElementById(results).focus();
    if (field.id == "ruleview-searchbox") {
      this.#run({ command: "nextProperty", count: 1 });
    }
  }

  #reset() {
    if (this.#keys?.sequence.pending) {
      this.#keys.sequence.reset();
      this.#showTyped("");
    }
  }

  #showTyped(typed) {
    let win = this.#window;
    if (win) {
      lazy.Surfingkeys.showTyped(win, typed);
    }
  }

  #consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  #run({ command, count, argument, hasCount, motion }) {
    if (command == "repeatEdit") {
      if (!this.#lastEdit) {
        return;
      }
      // A new count is in place of the old one, also for the next time.
      let edit = { ...this.#lastEdit };
      if (hasCount && edit.motion) {
        edit.motion = { ...edit.motion, count, hasCount };
      } else if (hasCount) {
        edit.count = count;
      }
      ({ command, count, argument, motion } = edit);
    }
    if (hasCount && Object.hasOwn(COUNTED, command)) {
      command = COUNTED[command];
    }
    let [name, suffix] = splitCommand(command);
    if (name == "keys") {
      let results = parseDevtoolsKeys(suffix, this.#keys.context);
      for (; count > 0; count--) {
        results.forEach(result => this.#run(result));
      }
      return;
    }
    let task;
    if (Object.hasOwn(lazy.DEVTOOLS_HINT_COMMANDS, name)) {
      // At once, so that it gets the keys that are typed before it starts.
      this.#hints?.end();
      let hints = new lazy.DevtoolsHints(this.#toolbox);
      this.#hints = hints;
      task = () => hints.start(name, this.#inspector);
    } else if (Object.hasOwn(TOOL_COMMANDS, name)) {
      task = () => TOOL_COMMANDS[name](this, count, suffix);
    } else if (Object.hasOwn(TREE_COMMANDS, name)) {
      task = () => {
        let inspector = this.#inspector;
        if (!inspector?.markup._selectedContainer) {
          return undefined;
        }
        let { nodeFront } = inspector.selection;
        let result = TREE_COMMANDS[name](inspector, count, argument, this);
        if (JUMPS.has(name)) {
          this.marks.set("'", nodeFront);
        }
        return result;
      };
    } else {
      // Some names are in both, for the tree and for the rules.
      let commands =
        this.#keys?.context == "rules"
          ? { ...lazy.EDIT_COMMANDS, ...lazy.RULES_COMMANDS }
          : { ...lazy.RULES_COMMANDS, ...lazy.EDIT_COMMANDS };
      let run = commands[command] ?? commands[name];
      if (!run) {
        return;
      }
      if (lazy.REPEATABLE.has(command) || lazy.REPEATABLE.has(name)) {
        this.#lastEdit = { command, count, argument, motion };
      }
      task = () => {
        let inspector = this.#inspector;
        return inspector
          ? run(inspector, count, argument ?? suffix, this, motion)
          : undefined;
      };
    }
    if (this.#queued) {
      this.hold(this.#queued.then(task));
      return;
    }
    try {
      let result = task();
      if (result?.then) {
        this.hold(result);
      }
    } catch (ex) {
      console.error(ex);
    }
  }

  /**
   * Keeps the commands that follow waiting.
   *
   * @param {Promise} promise
   */
  hold(promise) {
    let queued = Promise.all([this.#queued, promise.catch(console.error)]).then(
      () => {
        if (this.#queued == queued) {
          this.#queued = null;
        }
      }
    );
    this.#queued = queued;
  }
}

export const SurfingkeysDevtools = {
  init() {
    lazy.DevToolsShim.on("toolbox-ready", toolbox => new ToolboxKeys(toolbox));
  },
};
