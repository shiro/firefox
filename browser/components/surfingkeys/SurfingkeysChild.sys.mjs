/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  ADDON_ID,
  ALLOW_FOCUS_VARIABLE,
  CLAIM_VARIABLE,
  CONFIG_SHARED_DATA,
  EXTERNAL_ADDON_IDS,
  GIVEN_HINTS_COMMAND,
  GIVEN_MULTIPLE_HINTS_COMMAND,
  HINT_VARIABLE,
  KeySequence,
  MOTIONS_VARIABLE,
  NOTIFY_VARIABLE,
  PROMPT_COMMANDS,
  RUN_VARIABLE,
  SCROLL_SHARED_DATA,
  buildKeymap,
  buildVisualKeymap,
  getHintOptions,
  getVisualKey,
  isAddonCommand,
  isPageCommand,
  isScrollCommand,
  keyFromEvent,
  resolveSource,
  sanitizeConfig,
  takesText,
  tokenize,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  ContentDOMReference: "resource://gre/modules/ContentDOMReference.sys.mjs",
  ExtensionContent: "resource://gre/modules/ExtensionContent.sys.mjs",
  SurfingkeysScroller:
    "moz-src:///browser/components/surfingkeys/SurfingkeysScroll.sys.mjs",
  SurfingkeysHints:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  SurfingkeysMotions:
    "moz-src:///browser/components/surfingkeys/SurfingkeysMotions.sys.mjs",
  SurfingkeysVisual:
    "moz-src:///browser/components/surfingkeys/SurfingkeysVisual.sys.mjs",
  focusInput:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  getNoticeRect:
    "moz-src:///browser/components/surfingkeys/SurfingkeysNotices.sys.mjs",
  followLink:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  isEditable:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
});

const { sharedData } = Services.cpmm;

// As in Surfingkeys.
const PASS_THROUGH_MS = 1000;
const MAX_TEXT_LENGTH = 2000;
// More than it takes to move the focus to the prompt.
const PROMPT_MS = 500;
// How often to try again to scroll a page that is still too short.
const RESTORE_MS = 50;
// How often to look whether scrolling has ended, to label what is there then.
const SETTLE_MS = 50;
// For how long the add-on can show hints after a key press.
const HINT_MS = 1000;
const MOTION_METHODS = new Set([
  "collapseToStart",
  "getCaretRect",
  "getYanked",
  "isLine",
  "moveTo",
  "reveal",
  "run",
  "yank",
]);
const RESTORE_CANCEL_EVENTS = ["keydown", "mousedown", "wheel", "touchstart"];

// The last command that a document of this process ran by itself.
let gLast = null;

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
  // What the add-on wants hints for, see #hintForAddon.
  #given = null;
  // The field that had the focus when hints were started from there.
  #hintField = null;
  // Whether a letter of a label was typed.
  #hasHintKey = false;
  #hints = null;
  // Between leaving hints here and the parent confirming it.
  #isCancelling = false;
  #isHinting = false;
  #isPassingThrough = false;
  #isVisual = false;
  #keptField = null;
  // The key that is down.
  #key = null;
  #keymap = null;
  #lastKey = { target: null, time: 0 };
  #motions = null;
  #prompt = 0;
  // Until when keys belong to what the parent is opening, see PROMPT_COMMANDS.
  #promptDeadline = 0;
  #restore = null;
  #options = null;
  #scroller = null;
  #sandbox = null;
  // Selects inside what the next key names, as long as "i" would do that.
  #selectInside = null;
  #sequence = null;
  #sequenceGeneration = -1;
  #settleTimer = null;
  #skipsKey = false;
  #visual = null;
  #visualSequence = null;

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
      Cu.exportFunction((...args) => this.#hintForAddon(...args), sandbox, {
        defineAs: HINT_VARIABLE,
      });
      Cu.exportFunction(
        (method, ...args) =>
          Cu.cloneInto(this.#moveForAddon(method, args), sandbox, {
            wrapReflectors: true,
          }),
        sandbox,
        { defineAs: MOTIONS_VARIABLE }
      );
      Cu.exportFunction((...args) => this.notify(...args), sandbox, {
        defineAs: NOTIFY_VARIABLE,
      });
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
    if (getHintOptions(command) && !this.#hasRecentKey) {
      return false;
    }
    this.#start({ command, count });
    return true;
  }

  /**
   * Shows a text for a moment, see showNotice.
   *
   * @param {?string} text That something was copied without one.
   * @param {number} [duration]
   * @param {Element|Range} [target] What the text goes above.
   */
  notify(text, duration, target) {
    this.sendAsyncMessage("Notice", {
      text: text ?? undefined,
      duration,
      rect: target ? lazy.getNoticeRect(target) : undefined,
    });
  }

  // Moves the caret of the add-on's visual mode, see SurfingkeysMotions.
  #moveForAddon(method, args) {
    if (method == "setActive") {
      this.#setVisual(!!args[0]);
      return null;
    }
    if (!MOTION_METHODS.has(method)) {
      return null;
    }
    this.#motions ??= new lazy.SurfingkeysMotions(
      this.contentWindow,
      () => this.document.body ?? this.document.documentElement
    );
    let result = this.#motions[method](...args) ?? null;
    if (method != "getCaretRect" || !result) {
      return result;
    }
    let { left, top, width, height } = result;
    return { left, top, width, height };
  }

  // In visual mode keys such as "'" don't open a mark, see #takeMarkKey in
  // Surfingkeys.sys.mjs.
  #setVisual(isActive) {
    if (this.#isVisual != isActive) {
      this.#isVisual = isActive;
      this.sendAsyncMessage("Visual", { isActive });
    }
  }

  // The parent only starts hints after a key press.
  get #hasRecentKey() {
    return this.#lastKey.time > Date.now() - HINT_MS;
  }

  /**
   * Shows hints for the add-on, on what it has found itself.
   *
   * @param {() => (Element|Range)[]} find Called again after scrolling.
   * @param {(index: number, isShifted: boolean) => void} choose
   * @param {boolean} isMultiple
   * @param {?() => void} selectInside See #startInside.
   * @returns {boolean} False if the add-on has to do it.
   */
  #hintForAddon(find, choose, isMultiple, selectInside) {
    if (!this.#hasRecentKey) {
      return false;
    }
    this.#given = { choose, find, targets: [] };
    this.#start({
      command: isMultiple ? GIVEN_MULTIPLE_HINTS_COMMAND : GIVEN_HINTS_COMMAND,
      count: 1,
    });
    this.#selectInside = selectInside;
    return true;
  }

  #findGiven() {
    if (!this.#given) {
      return [];
    }
    // The array is one of the add-on, but what is in it is seen as usual.
    this.#given.targets = Array.from(
      Cu.waiveXrays(this.#given.find()),
      target => Cu.unwaiveXrays(target)
    );
    return this.#given.targets.filter(
      target => Element.isInstance(target) || target?.startContainer
    );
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
    this.#visual?.destroy();
    this.#hints?.destroy();
  }

  receiveMessage({ name, data }) {
    // The document can be gone by now.
    if (!this.contentWindow) {
      return undefined;
    }
    switch (name) {
      case "Run":
        this.#key = null;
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
        if (!data.isRefresh || !this.#hints) {
          this.#hints?.destroy();
          this.#hints = new lazy.SurfingkeysHints(this.contentWindow, () =>
            this.#cancelHints()
          );
        }
        return this.#hints.collect(data.filter, this.#getTargets(data.filter));
      case "ShowHints":
        this.#hints?.show(data.labels, data.first);
        break;
      case "PeekHints":
        this.#hints?.peek(data.isPeeking);
        break;
      case "FilterHints":
        this.#hints?.filter(data.prefix);
        break;
      case "ActivateHint": {
        let hints = this.#hints;
        if (!data.isMultiple) {
          this.#endHints();
        }
        this.#activateHint(hints, data);
        break;
      }
      case "Find":
        if (data.isDone) {
          this.#endPrompt(data.prompt);
        }
        this.#getSequence();
        this.visual.search(data.query, data.isDone).catch(console.error);
        break;
      case "ClearFind":
        this.#endPrompt(data.prompt);
        this.visual.cancelSearch();
        break;
      case "EndPrompt":
        this.#endPrompt(data.prompt);
        break;
      case "FindNext":
        this.#getSequence();
        if (this.visual.hasMatches) {
          this.visual.next(data.step).catch(console.error);
        } else if (data.query) {
          this.visual.search(data.query, true).catch(console.error);
        }
        break;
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
      this.#scroller?.release(event.code);
      if (event.code == "Space" && this.#isHinting) {
        this.sendAsyncMessage("PeekHints", { isPeeking: false });
      }
      if (this.#key?.code == event.code) {
        this.#key = null;
      }
      if (this.#consumed.delete(event.code)) {
        this.#consume(event);
      }
      return;
    }
    this.#key = {
      code: event.code,
      repeat: event.repeat || this.#key?.code == event.code,
    };
    this.#lastKey = { target: event.composedTarget, time: Date.now() };

    let sequence = this.#getSequence();
    if (this.#isPassingThrough) {
      if (sequence.isEscape(keyFromEvent(event))) {
        this.#consumeKeyDown(event);
        this.#isPassingThrough = false;
      }
      return;
    }
    if (this.#promptDeadline > Date.now()) {
      this.#consumeKeyDown(event);
      this.sendAsyncMessage("PromptKey", { key: event.key });
      return;
    }
    let isBusy =
      this.#isHinting ||
      this.#skipsKey ||
      sequence.pending ||
      !!this.#visual?.isActive;
    if (!isBusy && this.#isHandledByAddon()) {
      return;
    }
    let key = keyFromEvent(event);
    if (this.#isTyping(event) && !this.#isHintingFrom(event)) {
      if (sequence.typed) {
        this.sendAsyncMessage("Typed", { typed: "" });
      }
      sequence.reset();
      this.#skipsKey = false;
      if (this.#isHinting) {
        this.#cancelHints();
      }
      if (sequence.isEscape(key) && !event.isComposing) {
        this.#leaveField(event);
      } else {
        this.#keptField = null;
      }
      return;
    }
    if (!key) {
      return;
    }

    if (this.#skipsKey) {
      this.#skipsKey = false;
      this.#consumeKeyDown(event);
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
        if (key == "<Space>") {
          this.sendAsyncMessage("PeekHints", { isPeeking: true });
        } else if (key == "i" && this.#startInside()) {
          this.#cancelHints();
        } else if (!this.#scrollDuringHints(key)) {
          this.#hasHintKey = true;
          this.sendAsyncMessage("HintKey", { key });
        }
      }
      return;
    }

    if (this.#visual?.isActive && !sequence.pending) {
      let keys = this.#handleVisualKey(event, key);
      if (!keys.length || this.#isHandledByAddon()) {
        return;
      }
      keys.slice(0, -1).forEach(other => sequence.feed(other));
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

  // Hints can be started from a field, by a key of the user's for insert mode.
  #isHintingFrom({ composedTarget, isComposing }) {
    return this.#isHinting && !isComposing && composedTarget == this.#hintField;
  }

  // "v" labels the words to start at, but "viw" is for the one at the caret.
  #startInside() {
    if (
      !this.#selectInside ||
      this.#hasHintKey ||
      this.#options.hintCharacters.includes("i")
    ) {
      return false;
    }
    let selection = this.document.getSelection();
    if (selection.focusNode) {
      selection.collapse(selection.focusNode, selection.focusOffset);
      this.#selectInside();
    } else {
      this.#skipsKey = true;
    }
    return true;
  }

  // As in Surfingkeys: keys that are in no label still scroll.
  #scrollDuringHints(key) {
    let command = this.#keymap[key];
    if (
      !isScrollCommand(command) ||
      command == "scrollToPercentage" ||
      this.#options.hintCharacters.includes(key.toLowerCase()) ||
      this.#isScrollingBrowser
    ) {
      return false;
    }
    this.scroller.scroll(command, 1, this.#options, this.#key);
    let window = this.contentWindow;
    let last = null;
    window.clearInterval(this.#settleTimer);
    this.#settleTimer = window.setInterval(() => {
      let position = JSON.stringify(this.scroller.position);
      if (position == last && !this.#key) {
        window.clearInterval(this.#settleTimer);
        if (this.#isHinting) {
          this.sendAsyncMessage("RefreshHints");
        }
      }
      last = position;
    }, SETTLE_MS);
    return true;
  }

  /**
   * @param {KeyboardEvent} event
   * @param {string} key
   * @returns {string[]}
   *   The keys that visual mode has no use for, which then have their usual
   *   meaning.
   */
  #handleVisualKey(event, key) {
    let visual = this.#visual;
    let sequence = this.#visualSequence;
    if (visual.wantsKey) {
      this.#consumeKeyDown(event);
      if (sequence.isEscape(key)) {
        visual.escape();
      } else {
        visual.takeKey(key);
      }
      return [];
    }
    let keys = [...tokenize(sequence.typed), key];
    let result = sequence.feed(key);
    let visualKey = result?.command && getVisualKey(result.command);
    if (visualKey && !visual.accepts(visualKey)) {
      return keys;
    }
    let isForOperator = visualKey || (result && !result.command);
    if (
      !isForOperator &&
      !sequence.isEscape(key) &&
      result?.command != "visualMode" &&
      visual.dropOperator()
    ) {
      this.#consumeKeyDown(event);
      return [];
    }
    if (result) {
      this.#consumeKeyDown(event);
      if (visualKey) {
        visual.run(visualKey, result.count);
      } else if (result.command) {
        this.#start(result);
      }
      return [];
    }
    if (sequence.isEscape(key)) {
      this.#consumeKeyDown(event);
      visual.escape();
      return [];
    }
    return keys;
  }

  #start(result) {
    let { command, count } = result;
    if (command == "visualMode" && this.#visual?.isActive) {
      this.#visual.run("v");
      return;
    }
    if (/^find(Next|Previous)$/.test(command) && this.#visual?.hasMatches) {
      this.#visual
        .next(command == "findNext" ? count : -count)
        .catch(console.error);
      return;
    }
    if (this.#isScrollingBrowser && isScrollCommand(command)) {
      this.sendAsyncMessage("Command", { command, count, key: this.#key });
      return;
    }
    if (isPageCommand(command)) {
      if (/ScrollArea$/.test(command) && this.#isScrollingBrowser) {
        this.sendAsyncMessage("EndBrowserScroll");
      }
      gLast = { command, count, time: Date.now() };
      this.#run(result);
      return;
    }
    // Hint labels can only be typed once the parent has collected the elements,
    // but the keys belong to them from here on.
    this.#isHinting = !!getHintOptions(command);
    this.#hasHintKey = false;
    this.#selectInside =
      command == "visualMode" ? () => this.visual.selectInside() : null;
    this.#hintField = this.#lastKey.target;
    if (PROMPT_COMMANDS.has(command)) {
      this.#promptDeadline = Date.now() + PROMPT_MS;
      result.prompt = ++this.#prompt;
    }
    if (command == "repeat") {
      result.last = gLast;
    } else if (takesText(command)) {
      let selection = this.document.getSelection();
      result.text = selection.toString().slice(0, MAX_TEXT_LENGTH);
    }
    this.sendAsyncMessage("Command", result);
  }

  // Whether the user has chosen an area of the browser window to scroll.
  get #isScrollingBrowser() {
    return !!sharedData
      .get(SCROLL_SHARED_DATA)
      ?.includes(this.browsingContext.browserId);
  }

  // Keys are faster than messages, so that the next prompt can be on its way.
  #endPrompt(prompt) {
    if (prompt == this.#prompt) {
      this.#promptDeadline = 0;
    }
  }

  get scroller() {
    this.#scroller ??= new lazy.SurfingkeysScroller(this.contentWindow);
    return this.#scroller;
  }

  get visual() {
    if (!this.#visual) {
      this.#visual = new lazy.SurfingkeysVisual(this.contentWindow, status => {
        this.#setVisual(this.#visual.isActive);
        this.sendAsyncMessage("Status", {
          status: status ?? this.#visual.status,
        });
      });
      this.#visual.options = this.#options;
    }
    return this.#visual;
  }

  // What gets a label, if that is neither a link nor a control.
  #getTargets(filter) {
    switch (filter) {
      case "scrollAreas":
        return this.scroller.getAreas();
      case "words":
        return this.visual.getAnchors();
      case "given":
        return this.#findGiven();
    }
    return null;
  }

  #activateHint(hints, { index, action, isShifted }) {
    let target = hints?.getTarget(index);
    switch (target && action) {
      case "scrollArea":
        this.contentWindow.focus();
        this.scroller.choose(target, hints.getColorIndex(index));
        break;
      case "caret":
      case "select":
        this.contentWindow.focus();
        this.visual.enter(target, action == "select");
        break;
      case "given":
        this.#given.choose(this.#given.targets.indexOf(target), isShifted);
        break;
      case "container":
        this.sendAsyncMessage("OpenLink", { url: target.href });
        break;
      case "inspect":
        this.sendAsyncMessage("InspectNode", {
          reference: lazy.ContentDOMReference.get(target),
        });
        break;
      default:
        if (lazy.isEditable(target)) {
          let sandbox = this.#getClaimedSandbox();
          if (sandbox) {
            Cu.waiveXrays(sandbox)[ALLOW_FOCUS_VARIABLE]?.();
          }
        }
        hints?.activate(index, action);
    }
  }

  #run({ command, count }) {
    this.#getSequence();
    if (isScrollCommand(command)) {
      this.scroller.scroll(command, count, this.#options, this.#key);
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
      case "restoreVisual":
        this.visual.restore();
        break;
      case "searchWord":
        this.visual.searchWord().catch(console.error);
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
      this.#keymap = buildKeymap(config, this.document.documentURI);
      this.#sequence = new KeySequence(this.#keymap, config.options);
      this.#visualSequence = new KeySequence(
        buildVisualKeymap(config),
        config.options
      );
      if (this.#visual) {
        this.#visual.options = this.#options;
      }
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
    // The keys of DevTools in a tab are its own.
    let { top } = this.browsingContext;
    let topDocument = top.docShell && top.window.document;
    if (
      [this.document, topDocument].some(document =>
        document?.documentURI.startsWith("about:devtools-toolbox")
      )
    ) {
      return true;
    }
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
    // Some pages use one as a cursor, such as GitHub in its code view.
    let { localName, readOnly, ariaReadOnly } = event.composedTarget;
    if (
      (localName == "input" || localName == "textarea") &&
      (readOnly || ariaReadOnly == "true")
    ) {
      return false;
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
  // themselves. The page gets the key first and can use it for something else,
  // such as closing a list. A second Escape leaves the field in any case.
  #leaveField({ composedTarget }) {
    if (Element.isInstance(composedTarget)) {
      this.contentWindow.addEventListener(
        "keydown",
        ({ defaultPrevented }) => {
          if (defaultPrevented && this.#keptField !== composedTarget) {
            this.#keptField = composedTarget;
            return;
          }
          this.#keptField = null;
          composedTarget.blur();
        },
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

/**
 * See SurfingkeysPopupParent.
 */
export class SurfingkeysPopupChild extends SurfingkeysChild {}
