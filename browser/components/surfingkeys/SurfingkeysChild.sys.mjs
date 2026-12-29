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
  SCROLL_COMMANDS,
  buildKeymap,
  clampCount,
  keyFromEvent,
  sanitizeConfig,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  ExtensionContent: "resource://gre/modules/ExtensionContent.sys.mjs",
  SurfingkeysHints:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  isEditable:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  iterateElements:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
});

const { sharedData } = Services.cpmm;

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
  #options = null;
  #scroller = null;
  #sequence = null;
  #sequenceGeneration = -1;

  /**
   * Whether the content script of the built-in add-on handles the keys of this
   * document.
   */
  get isClaimed() {
    let context = lazy.ExtensionContent.getContextByExtensionId(
      ADDON_ID,
      this.contentWindow
    );
    return (
      !!context?.active &&
      Cu.waiveXrays(context.sandbox)[CLAIM_VARIABLE] === true
    );
  }

  didDestroy() {
    this.#hints?.destroy();
  }

  receiveMessage({ name, data }) {
    switch (name) {
      case "Scroll":
        this.#scroll(data.command, data.count);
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
        return this.#hints.collect();
      case "ShowHints":
        this.#hints?.show(data.labels);
        break;
      case "FilterHints":
        this.#hints?.filter(data.prefix);
        break;
      case "ActivateHint": {
        let hints = this.#hints;
        this.#endHints();
        hints?.activate(data.index, data.where);
        break;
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
    let isBusy = this.#isHinting || sequence.pending;
    if (!isBusy && this.#isHandledByAddon()) {
      return;
    }
    let key = keyFromEvent(event);
    if (this.#isTyping(event)) {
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

    let result = sequence.feed(key);
    if (!result) {
      return;
    }
    this.#consumeKeyDown(event);
    if (!result.command) {
      return;
    }
    if (Object.hasOwn(SCROLL_COMMANDS, result.command)) {
      this.#scroll(result.command, result.count, event.repeat);
      return;
    }
    // Hint labels can only be typed once the parent has collected the elements,
    // but the keys belong to them from here on.
    this.#isHinting = Object.hasOwn(HINT_COMMANDS, result.command);
    this.sendAsyncMessage("Command", result);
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
    if (this.isClaimed) {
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

  #scroll(command, count, isRepeat = false) {
    this.#getSequence();
    let { scrollStepSize, smoothScroll } = this.#options;
    let { lines, pages, isHorizontal } = SCROLL_COMMANDS[command];
    let scroller = this.#getScroller(isHorizontal);
    if (!scroller) {
      return;
    }
    let isRoot = scroller == this.document.scrollingElement;
    let page = isRoot ? this.contentWindow.innerHeight : scroller.clientHeight;
    let distance =
      clampCount(count) * (lines ? lines * scrollStepSize : pages * page);
    let position = isHorizontal ? "scrollLeft" : "scrollTop";
    let target = Math.min(
      Math.max(scroller[position] + distance, scroller[`${position}Min`]),
      scroller[`${position}Max`]
    );
    // Smooth scrolling can't keep up with a key that is held down.
    let behavior =
      isRepeat ||
      !smoothScroll ||
      !Services.prefs.getBoolPref("general.smoothScroll", true)
        ? "instant"
        : "smooth";
    scroller.scrollTo({ [isHorizontal ? "left" : "top"]: target, behavior });
  }

  #canScroll(element, isHorizontal) {
    let range = isHorizontal
      ? element.scrollLeftMax - element.scrollLeftMin
      : element.scrollTopMax - element.scrollTopMin;
    if (!range) {
      return false;
    }
    let style = this.contentWindow.getComputedStyle(element);
    let overflow = isHorizontal ? style.overflowX : style.overflowY;
    return element == this.document.scrollingElement
      ? !["hidden", "clip"].includes(overflow)
      : ["auto", "scroll"].includes(overflow);
  }

  /**
   * Finds what to scroll: an ancestor of the focused element, the document, or
   * the largest scrollable element.
   *
   * @param {boolean} isHorizontal
   * @returns {?Element}
   */
  #getScroller(isHorizontal) {
    let { document } = this;
    let element = Services.focus.focusedElement;
    if (element?.ownerDocument != document) {
      element = null;
    }
    for (; element; element = element.flattenedTreeParentNode) {
      if (
        Element.isInstance(element) &&
        this.#canScroll(element, isHorizontal)
      ) {
        return element;
      }
    }
    let root = document.scrollingElement;
    if (root && this.#canScroll(root, isHorizontal)) {
      return root;
    }
    let scroller = this.#scroller?.deref();
    if (scroller?.isConnected && this.#canScroll(scroller, isHorizontal)) {
      return scroller;
    }
    let largestArea = 0;
    scroller = null;
    for (let candidate of lazy.iterateElements(document)) {
      let { clientWidth, clientHeight } = candidate;
      let area = clientWidth * clientHeight;
      if (area > largestArea && this.#canScroll(candidate, isHorizontal)) {
        largestArea = area;
        scroller = candidate;
      }
    }
    this.#scroller = scroller && new WeakRef(scroller);
    return scroller;
  }
}
