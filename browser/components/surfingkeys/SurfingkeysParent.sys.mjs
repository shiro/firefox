/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  getHintOptions,
  isCommand,
  isKeyArgument,
  isPageCommand,
  isScrollCommand,
  takesText,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { Surfingkeys } from "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  DevToolsShim: "chrome://devtools-startup/content/DevToolsShim.sys.mjs",
  SurfingkeysFind:
    "moz-src:///browser/components/surfingkeys/SurfingkeysFind.sys.mjs",
  showNotice:
    "moz-src:///browser/components/surfingkeys/SurfingkeysNotices.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const MAX_HINTS_PER_FRAME = 2000;
const COLLECT_TIMEOUT_MS = 500;
const MAX_TEXT_LENGTH = 2000;
const MAX_TYPED_LENGTH = 40;
const MAX_STATUS_LENGTH = 200;

const gSessions = new WeakMap();
// The container for the link that a document is about to name.
const gContainerPicks = new WeakMap();
// The tabs in which a document is about to name an element to inspect.
const gInspectPicks = new WeakSet();

// The label scheme of hints.js in Surfingkeys.
export function generateLabels(total) {
  let { hintCharacters } = Surfingkeys.config.options;
  let labels = [""];
  let offset = 0;
  while (labels.length - offset < total || offset == 0) {
    let prefix = labels[offset++];
    for (let character of hintCharacters) {
      labels.push(prefix + character);
    }
  }
  return labels.slice(offset, offset + total);
}

/**
 * Link hints across all the frames of one tab. The frames find and draw their
 * own elements; the labels and the typed prefix are kept here.
 */
export class HintSession {
  #browser;
  #frames = [];
  #isReady = false;
  // Whether a letter of the label was typed with Shift.
  #isShifted = false;
  #labels = [];
  #prefix = "";
  #queue = [];
  #options;

  /**
   * @param {MozBrowser} browser
   * @param {object} options See HINT_COMMANDS.
   */
  static start(browser, options) {
    this.get(browser)?.end();
    let session = new HintSession(browser, options);
    gSessions.set(browser, session);
    session.#collect().catch(ex => {
      console.error(ex);
      session.end();
    });
  }

  // Used by tests.
  getLabel(index) {
    return this.#isReady ? this.#labels[index] : null;
  }

  static get(browser) {
    return gSessions.get(browser);
  }

  constructor(browser, options) {
    this.#browser = browser;
    this.#options = options;
  }

  async #collect(isRefresh = false) {
    let isPopup =
      this.#browser.getAttribute("messagemanagergroup") == "webext-browsers";
    let name = isPopup ? "SurfingkeysPopup" : "Surfingkeys";
    let { filter, origin } = this.#options;
    let actors = this.#browser.browsingContext
      .getAllBrowsingContextsInSubtree()
      .filter(context => filter != "given" || context == origin)
      .map(context => {
        try {
          return context.currentWindowGlobal?.getActor(name);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    this.#frames = actors.map(actor => ({ actor, first: 0, count: 0 }));

    let counts = await Promise.all(
      actors.map(actor => this.#ask(actor, isRefresh))
    );
    if (gSessions.get(this.#browser) != this) {
      return;
    }
    let total = 0;
    counts.forEach((count, index) => {
      this.#frames[index].first = total;
      this.#frames[index].count = count;
      total += count;
    });
    if (!total && !isRefresh) {
      this.end();
      return;
    }
    if (total == 1 && !isRefresh) {
      this.#activate(0);
      return;
    }
    this.#labels = generateLabels(total);
    for (let { actor, first, count } of this.#frames) {
      this.#send(actor, "ShowHints", {
        labels: this.#labels.slice(first, first + count),
        first,
      });
    }
    this.#isReady = true;
    this.#queue.splice(0).forEach(key => this.press(key));
  }

  async #ask(actor, isRefresh) {
    let { promise: timeout, resolve } = Promise.withResolvers();
    lazy.setTimeout(resolve, COLLECT_TIMEOUT_MS);
    let count = await Promise.race([
      actor
        .sendQuery("CollectHints", {
          filter: this.#options.filter,
          isRefresh,
        })
        .catch(() => 0),
      timeout,
    ]);
    return Number.isInteger(count)
      ? Math.min(Math.max(count, 0), MAX_HINTS_PER_FRAME)
      : 0;
  }

  // Frames can go away at any time.
  #send(actor, name, data) {
    try {
      actor.sendAsyncMessage(name, data);
    } catch {}
  }

  #activate(index) {
    let frame = this.#frames.find(
      ({ first, count }) => index >= first && index < first + count
    );
    let { action, isMultiple } = this.#options;
    let isShifted = this.#isShifted;
    this.#isShifted = false;
    if (isShifted && action == "current") {
      let { hintShiftNonActive } = Surfingkeys.config.options;
      action = hintShiftNonActive ? "background" : "foreground";
    }
    let isLast = !isMultiple || !this.#isReady;
    if (action == "inspect") {
      gInspectPicks.add(this.#browser);
    }
    this.#send(frame.actor, "ActivateHint", {
      index: index - frame.first,
      action,
      isMultiple: !isLast,
      isShifted,
    });
    if (!isLast) {
      this.#prefix = "";
      this.#filter();
      return;
    }
    this.#frames = this.#frames.filter(other => other != frame);
    this.end();
    if (action == "container") {
      gContainerPicks.set(this.#browser, this.#options.userContextId);
    }
  }

  press(key) {
    if (gSessions.get(this.#browser) != this) {
      return;
    }
    if (!this.#isReady) {
      this.#queue.push(key);
      return;
    }
    if (key == "<Backspace>") {
      this.#prefix = this.#prefix.slice(0, -1);
    } else {
      this.#isShifted ||= key.length == 1 && key != key.toLowerCase();
      this.#prefix += key.toLowerCase();
    }
    let index = this.#labels.indexOf(this.#prefix);
    if (index != -1) {
      this.#activate(index);
      return;
    }
    if (!this.#labels.some(label => label.startsWith(this.#prefix))) {
      this.end();
      return;
    }
    this.#filter();
  }

  /**
   * Hides the labels as long as the user wants to see what is below them.
   *
   * @param {boolean} isPeeking
   */
  peek(isPeeking) {
    for (let { actor } of this.#frames) {
      this.#send(actor, "PeekHints", { isPeeking });
    }
  }

  /**
   * Labels what is there after the page was scrolled.
   */
  refresh() {
    if (this.#isReady && !this.#prefix) {
      this.#isReady = false;
      this.#collect(true).catch(ex => {
        console.error(ex);
        this.end();
      });
    }
  }

  #filter() {
    for (let { actor } of this.#frames) {
      this.#send(actor, "FilterHints", { prefix: this.#prefix });
    }
  }

  end() {
    if (gSessions.get(this.#browser) != this) {
      return;
    }
    gSessions.delete(this.#browser);
    for (let { actor } of this.#frames) {
      this.#send(actor, "HideHints");
    }
  }
}

const getText = value =>
  typeof value == "string" ? value.slice(0, MAX_TEXT_LENGTH) : "";

/**
 * Nothing that arrives here is trusted. A message only does something if it
 * names a known command and follows a real key press in the selected tab.
 */
export class SurfingkeysParent extends JSWindowActorParent {
  // Whether the document is in visual mode.
  isVisual = false;

  receiveMessage({ name, data }) {
    let browser = this.browsingContext.top.embedderElement;
    switch (name) {
      case "Command": {
        let command = data?.command;
        if (
          typeof command != "string" ||
          !(isCommand(command) || getHintOptions(command)) ||
          (isPageCommand(command) && !isScrollCommand(command))
        ) {
          return;
        }
        let win = Surfingkeys.claimKeyPress(this.browsingContext);
        if (win) {
          Surfingkeys.run(win, command, data.count, {
            argument: data.argument,
            key: isScrollCommand(command) ? data.key : undefined,
            last: data.last,
            origin: this.browsingContext,
            prompt: Number.isInteger(data.prompt) ? data.prompt : undefined,
            text: takesText(command) ? getText(data.text) : undefined,
          });
        } else {
          this.sendAsyncMessage("HideHints");
        }
        break;
      }
      case "EndBrowserScroll":
        Surfingkeys.endBrowserScroll(browser.documentGlobal);
        break;
      case "Typed":
        this.#show(browser, data?.typed, MAX_TYPED_LENGTH);
        break;
      case "Visual":
        this.isVisual = !!data.isActive;
        break;
      case "Status":
        this.#show(browser, data?.status, MAX_STATUS_LENGTH, true);
        break;
      case "Notice": {
        let win = browser?.documentGlobal;
        if (win?.gBrowser?.selectedBrowser == browser) {
          lazy.showNotice(win, data, browser);
        }
        break;
      }
      case "HintKey": {
        let key = data?.key;
        if (typeof key != "string" || key.length > 32) {
          return;
        }
        if (
          HintSession.get(browser) &&
          Surfingkeys.claimKeyPress(this.browsingContext)
        ) {
          HintSession.get(browser).press(key);
        } else {
          this.sendAsyncMessage("HideHints");
        }
        break;
      }
      case "OpenLink": {
        let userContextId = gContainerPicks.get(browser);
        gContainerPicks.delete(browser);
        if (userContextId && /^https?:$/.test(URL.parse(data?.url)?.protocol)) {
          browser.documentGlobal.openLinkIn(data.url, "tab", {
            userContextId,
            triggeringPrincipal: this.manager.documentPrincipal,
          });
        }
        break;
      }
      case "InspectNode": {
        if (!gInspectPicks.delete(browser)) {
          return;
        }
        let { browsingContextId, id } = data?.reference ?? {};
        if (
          !Number.isInteger(browsingContextId) ||
          !Number.isFinite(id) ||
          BrowsingContext.get(browsingContextId)?.top !=
            this.browsingContext.top
        ) {
          return;
        }
        let tab = browser.documentGlobal.gBrowser.getTabForBrowser(browser);
        lazy.DevToolsShim.inspectNode(tab, { browsingContextId, id })?.catch(
          console.error
        );
        break;
      }
      case "PromptKey": {
        let key = data?.key;
        if (
          (isKeyArgument(key) || key == "Enter" || key == "Escape") &&
          !Surfingkeys.typeBrowserHint(browser.documentGlobal, key)
        ) {
          lazy.SurfingkeysFind.type(browser, key);
        }
        break;
      }
      case "PeekHints":
        HintSession.get(browser)?.peek(!!data?.isPeeking);
        break;
      case "RefreshHints":
        HintSession.get(browser)?.refresh();
        break;
      case "CancelHints":
        HintSession.get(browser)?.end();
        this.sendAsyncMessage("HideHints");
        break;
    }
  }

  #show(browser, text, maxLength, isStatus) {
    let win = browser?.documentGlobal;
    if (
      typeof text == "string" &&
      win?.gBrowser?.selectedBrowser == browser &&
      !(isStatus && lazy.SurfingkeysFind.showStatus(browser, text))
    ) {
      Surfingkeys.showTyped(win, text.slice(0, maxLength), isStatus);
    }
  }
}

/**
 * Hints in the popup of an add-on, where no other key has a meaning.
 */
export class SurfingkeysPopupParent extends SurfingkeysParent {}
