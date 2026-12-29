/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  ADDON_ID,
  CLAIM_VARIABLE,
  CONFIG_SHARED_DATA,
  EXTERNAL_ADDON_IDS,
  HINT_COMMANDS,
  KeySequence,
  RUN_VARIABLE,
  SCROLL_COMMANDS,
  buildKeymap,
  isAddonCommand,
  isPageCommand,
  keyFromEvent,
  resolveSource,
  sanitizeConfig,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  ExtensionContent: "resource://gre/modules/ExtensionContent.sys.mjs",
  SurfingkeysScroller:
    "moz-src:///browser/components/surfingkeys/SurfingkeysScroll.sys.mjs",
  SurfingkeysHints:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  focusInput:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  followLink:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  isEditable:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
});

const { sharedData } = Services.cpmm;

// As in Surfingkeys.
const PASS_THROUGH_MS = 1000;
// How often to try again to scroll a page that is still too short.
const RESTORE_MS = 50;
const RESTORE_CANCEL_EVENTS = ["keydown", "mousedown", "wheel", "touchstart"];

let gGeneration = 0;
sharedData.addEventListener("change", event => {
  if (event.changedKeys.includes(CONFIG_SHARED_DATA)) {
    gGeneration++;
  }
});

/**
 * Decides, in the process and document that has the focus, whether a key is a
 * command, text, or a matter for the add-on.
 */
export class SurfingkeysChild extends JSWindowActorChild {
  #consumed = new Set();
  #hints = null;
  // Between leaving hints here and the parent confirming it.
  #isCancelling = false;
  #isHinting = false;
  #isPassingThrough = false;
  #restore = null;
  #options = null;
  #scroller = null;
  #sandbox = null;
  #sequence = null;
  #sequenceGeneration = -1;

  /**
   * Whether the content script of the built-in add-on handles the keys of this
   * document.
   */
  get isClaimed() {
    return !!this.#getClaimedSandbox();
  }

  #getClaimedSandbox() {
    let context = lazy.ExtensionContent.getContextByExtensionId(
      ADDON_ID,
      this.contentWindow
    );
    return context?.active &&
      Cu.waiveXrays(context.sandbox)[CLAIM_VARIABLE] === true
      ? context.sandbox
      : null;
  }

  // Lets the add-on run a command here instead of doing the same in its own way.
  #offerCommands(sandbox) {
    if (this.#sandbox != sandbox) {
      this.#sandbox = sandbox;
      Cu.exportFunction(
        (source, count) => this.#runForAddon(source, count),
        sandbox,
        { defineAs: RUN_VARIABLE }
      );
    }
  }

  /**
   * @param {string} source What the add-on has matched, see resolveSource.
   * @param {number} count
   * @returns {boolean} False if the add-on has to do it.
   */
  #runForAddon(source, count) {
    let command = typeof source == "string" ? resolveSource(source) : null;
    let isDefaultKey = command && !source.startsWith(":");
    if (!command || (isDefaultKey && isAddonCommand(command))) {
      return false;
    }
    this.#start({ command, count });
    return true;
  }

  /**
   * Scrolls to a position, again and again while the page is loading and not
   * long enough for it yet. The user taking over ends this.
   */
  #restorePosition(position) {
    this.#restore?.();
    let window = this.contentWindow;
    let timer = null;
    let stop = () => {
      window.clearTimeout(timer);
      for (let type of RESTORE_CANCEL_EVENTS) {
        window.removeEventListener(type, onInput, {
          capture: true,
          mozSystemGroup: true,
        });
      }
      this.#restore = null;
    };
    let onInput = event => {
      if (event.isTrusted) {
        stop();
      }
    };
    let attempt = () => {
      // Read first: a page that completes during the attempt gets another one.
      let isComplete = this.document.readyState == "complete";
      this.scroller.position = position;
      let { scrollLeft, scrollTop } = this.scroller.position;
      if (
        isComplete ||
        (Math.abs(scrollLeft - position.scrollLeft) <= 1 &&
          Math.abs(scrollTop - position.scrollTop) <= 1)
      ) {
        stop();
      } else {
        timer = window.setTimeout(attempt, RESTORE_MS);
      }
    };
    for (let type of RESTORE_CANCEL_EVENTS) {
      window.addEventListener(type, onInput, {
        capture: true,
        mozSystemGroup: true,
        passive: true,
      });
    }
    this.#restore = stop;
    attempt();
  }

  didDestroy() {
    this.#restore?.();
    this.#hints?.destroy();
  }

  receiveMessage({ name, data }) {
    switch (name) {
      case "Run":
        this.#run(data);
        break;
      case "GetScrollPosition": {
        return this.scroller.position;
      }
      case "SetScrollPosition":
        this.#restorePosition(data);
        break;
      case "CollectHints":
        if (this.#isCancelling) {
          return 0;
        }
        this.#isHinting = true;
        this.#hints?.destroy();
        this.#hints = new lazy.SurfingkeysHints(this.contentWindow, () =>
          this.#cancelHints()
        );
        return this.#hints.collect(
          data.filter,
          data.filter == "scrollAreas" ? this.scroller.getAreas() : null
        );
      case "ShowHints":
        this.#hints?.show(data.labels);
        break;
      case "FilterHints":
        this.#hints?.filter(data.prefix);
        break;
      case "ActivateHint": {
        let hints = this.#hints;
        if (!data.isMultiple) {
          this.#endHints();
        }
        if (data.action == "scrollArea") {
          this.contentWindow.focus();
          this.scroller.choose(hints.getTarget(data.index));
        } else {
          hints?.activate(data.index, data.action);
        }
        break;
      }
      case "FocusFrame": {
        let { innerWidth, innerHeight } = this.contentWindow;
        if (
          innerWidth <= 16 ||
          innerHeight <= 16 ||
          this.document.nodePrincipal.addonId
        ) {
          return false;
        }
        this.contentWindow.focus();
        this.scroller.highlight();
        return true;
      }
      case "HideHints":
        this.#isCancelling = false;
        this.#endHints();
        break;
    }
    return undefined;
  }

  handleEvent(event) {
    if (!event.isTrusted) {
      return;
    }
    if (event.type == "keyup") {
      if (this.#consumed.delete(event.code)) {
        this.#consume(event);
      }
      return;
    }

    let sequence = this.#getSequence();
    if (this.#isPassingThrough) {
      if (sequence.isEscape(keyFromEvent(event))) {
        this.#consumeKeyDown(event);
        this.#isPassingThrough = false;
      }
      return;
    }
    let isBusy = this.#isHinting || sequence.pending;
    if (!isBusy && this.#isHandledByAddon()) {
      return;
    }
    let key = keyFromEvent(event);
    if (this.#isTyping(event)) {
      if (sequence.typed) {
        this.sendAsyncMessage("Typed", { typed: "" });
      }
      sequence.reset();
      if (this.#isHinting) {
        this.#cancelHints();
      }
      if (sequence.isEscape(key) && !event.isComposing) {
        this.#leaveField(event);
      }
      return;
    }
    if (!key) {
      return;
    }

    if (this.#isHinting) {
      if (sequence.isEscape(key)) {
        this.#consumeKeyDown(event);
        this.#cancelHints();
      } else if (event.ctrlKey || event.altKey || event.metaKey) {
        this.#cancelHints();
      } else {
        this.#consumeKeyDown(event);
        this.sendAsyncMessage("HintKey", { key });
      }
      return;
    }

    let hadTyped = !!sequence.typed;
    let result = sequence.feed(key);
    if (hadTyped || sequence.typed) {
      this.sendAsyncMessage("Typed", { typed: sequence.typed });
    }
    if (!result) {
      return;
    }
    this.#consumeKeyDown(event);
    if (!result.command) {
      return;
    }
    this.#start(result);
  }

  #start(result) {
    if (isPageCommand(result.command)) {
      this.#run(result);
      return;
    }
    // Hint labels can only be typed once the parent has collected the elements,
    // but the keys belong to them from here on.
    this.#isHinting = Object.hasOwn(HINT_COMMANDS, result.command);
    this.sendAsyncMessage("Command", result);
  }

  get scroller() {
    this.#scroller ??= new lazy.SurfingkeysScroller(this.contentWindow);
    return this.#scroller;
  }

  #run({ command, count }) {
    this.#getSequence();
    if (Object.hasOwn(SCROLL_COMMANDS, command)) {
      this.scroller.scroll(command, count, this.#options);
      return;
    }
    let { previousPage, nextPage } = this.#options;
    switch (command) {
      case "nextScrollArea":
        this.scroller.chooseNext();
        break;
      case "resetScrollArea":
        this.scroller.reset();
        break;
      case "focusInput":
        lazy.focusInput(this.contentWindow);
        break;
      case "nextPage":
        lazy.followLink(this.contentWindow, "next", nextPage);
        break;
      case "previousPage":
        lazy.followLink(this.contentWindow, "prev", previousPage);
        break;
      case "passThrough":
        this.#isPassingThrough = true;
        break;
      case "passThroughOnce":
        this.#isPassingThrough = true;
        this.contentWindow.setTimeout(() => {
          this.#isPassingThrough = false;
        }, PASS_THROUGH_MS);
        break;
    }
  }

  #getSequence() {
    if (this.#sequenceGeneration != gGeneration) {
      let config = sharedData.get(CONFIG_SHARED_DATA) ?? sanitizeConfig(null);
      this.#options = config.options;
      this.#sequence = new KeySequence(
        buildKeymap(config, this.document.documentURI),
        config.options
      );
      this.#sequenceGeneration = gGeneration;
    }
    return this.#sequence;
  }

  #consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  #consumeKeyDown(event) {
    this.#consume(event);
    this.#consumed.add(event.code);
  }

  #isHandledByAddon() {
    let { nodePrincipal, documentURIObject } = this.document;
    let sandbox = this.#getClaimedSandbox();
    if (sandbox) {
      this.#offerCommands(sandbox);
      return true;
    }
    // Dialogs of the browser itself, such as those in about:preferences.
    if (documentURIObject.schemeIs("chrome")) {
      return true;
    }
    if (
      nodePrincipal.addonId == ADDON_ID ||
      EXTERNAL_ADDON_IDS.includes(nodePrincipal.addonId)
    ) {
      return true;
    }
    return EXTERNAL_ADDON_IDS.some(id => {
      let policy = WebExtensionPolicy.getByID(id);
      return (
        policy?.active &&
        policy.contentScripts.some(script =>
          script.matchesWindowGlobal(this.manager)
        )
      );
    });
  }

  // The event target and the input context are both current here: the event is
  // being dispatched in the process that owns the focus.
  #isTyping(event) {
    if (event.isComposing || event.keyCode == event.DOM_VK_PROCESSKEY) {
      return true;
    }
    let { IMEStatus } = this.contentWindow.windowUtils;
    return (
      IMEStatus == Ci.nsIDOMWindowUtils.IME_STATUS_ENABLED ||
      IMEStatus == Ci.nsIDOMWindowUtils.IME_STATUS_PASSWORD ||
      this.document.designMode == "on" ||
      lazy.isEditable(event.composedTarget)
    );
  }

  // As in Surfingkeys, so that the keys can be used on pages that focus a field
  // themselves. The page gets the key first, and the next key no longer goes to
  // the field.
  #leaveField({ composedTarget }) {
    if (Element.isInstance(composedTarget)) {
      this.contentWindow.addEventListener(
        "keydown",
        () => composedTarget.blur(),
        { mozSystemGroup: true, once: true }
      );
    }
  }

  #cancelHints() {
    this.#endHints();
    this.#isCancelling = true;
    this.sendAsyncMessage("CancelHints");
  }

  #endHints() {
    this.#hints?.destroy();
    this.#hints = null;
    this.#isHinting = false;
  }
}
