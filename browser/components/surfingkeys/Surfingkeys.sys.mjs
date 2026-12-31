/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  ADDON_ID,
  CONFIG_SHARED_DATA,
  EXTERNAL_ADDON_IDS,
  HINT_COMMANDS,
  KEY_ARGUMENT_COMMANDS,
  KeySequence,
  PROMPT_COMMANDS,
  SCROLL_SHARED_DATA,
  SEARCH_COMMANDS,
  WINDOW_COMMANDS,
  buildKeymap,
  clampCount,
  getHintOptions,
  isCommand,
  isKeyArgument,
  isPageCommand,
  isScrollCommand,
  keyFromEvent,
  sanitizeConfig,
  sanitizeHelpRows,
  splitCommand,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { XPCOMUtils } from "resource://gre/modules/XPCOMUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  BrowserHints:
    "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs",
  FileUtils: "resource://gre/modules/FileUtils.sys.mjs",
  HiddenBrowserManager: "resource://gre/modules/HiddenFrame.sys.mjs",
  HintSession:
    "moz-src:///browser/components/surfingkeys/SurfingkeysParent.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  COMMANDS:
    "moz-src:///browser/components/surfingkeys/SurfingkeysCommands.sys.mjs",
  getPanelScrollArea:
    "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs",
  showNotice:
    "moz-src:///browser/components/surfingkeys/SurfingkeysNotices.sys.mjs",
  getOpenPanels:
    "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs",
  getFirstScrollArea:
    "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs",
  getPopupBrowser:
    "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs",
  isEditable:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHints.sys.mjs",
  getContext:
    "moz-src:///browser/components/surfingkeys/SurfingkeysFind.sys.mjs",
  send: "moz-src:///browser/components/surfingkeys/SurfingkeysFind.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  SurfingkeysDevtools:
    "moz-src:///browser/components/surfingkeys/SurfingkeysDevtools.sys.mjs",
  SurfingkeysEngines:
    "moz-src:///browser/components/surfingkeys/SurfingkeysEngines.sys.mjs",
  SurfingkeysHelp:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHelp.sys.mjs",
  SurfingkeysScroller:
    "moz-src:///browser/components/surfingkeys/SurfingkeysScroll.sys.mjs",
  SurfingkeysUrlbar:
    "moz-src:///browser/components/surfingkeys/SurfingkeysUrlbar.sys.mjs",
  readClipboard:
    "moz-src:///browser/components/surfingkeys/SurfingkeysCommands.sys.mjs",
});

// Notified when the settings were loaded.
export const SETTINGS_TOPIC = "surfingkeys-settings-loaded";

const MAX_ERROR_LENGTH = 500;
const LOAD_TIMEOUT_MS = 10000;
const CONFIG_PREF = "browser.surfingkeys.config";
const CONFIG_FILE_PREF = "browser.surfingkeys.configFile";
const TYPED_DELAY_MS = 400;
const MAX_TEXT_LENGTH = 2000;
const MAX_LINKS = 1000;
const SUPERSEDED_PREF = "browser.surfingkeys.addonSuperseded";
const PASS_THROUGH_MS = 1000;
const SENT_KEY_MS = 1000;

const BROWSER_COMMANDS = new Set([
  "hintBrowser",
  "hintBrowserScrollArea",
  "resetBrowserScrollArea",
]);

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "enabled",
  "browser.surfingkeys.enabled",
  false
);

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "useURLBar",
  "browser.surfingkeys.urlbar",
  true
);

// Returns null for a location that is not a local file.
function getLocalFile(location) {
  if (/^file:/i.test(location)) {
    return Services.io.newURI(location).QueryInterface(Ci.nsIFileURL).file;
  }
  if (!location || location == "<native>" || /^\w+:\/\//.test(location)) {
    return null;
  }
  if (/^~[/\\]/.test(location)) {
    let home = Services.dirsvc.get("Home", Ci.nsIFile).path;
    return new lazy.FileUtils.File(home + location.slice(1));
  }
  return new lazy.FileUtils.File(location);
}

/**
 * The tabs of a window in the order the user went to them. Going back and
 * forward doesn't change it, as in Surfingkeys.
 */
class TabHistory {
  #index = -1;
  #isMoving = false;
  #tabs = [];

  static MAX_TABS = 50;

  constructor(gBrowser) {
    this.#add(gBrowser.selectedTab);
    gBrowser.tabContainer.addEventListener("TabSelect", event =>
      this.#add(event.target)
    );
    gBrowser.tabContainer.addEventListener("TabClose", event =>
      this.#remove(event.target)
    );
  }

  #add(tab) {
    if (this.#isMoving || tab == this.#tabs[this.#index]) {
      return;
    }
    this.#tabs.splice(this.#index + 1, Infinity, tab);
    this.#tabs.splice(0, this.#tabs.length - TabHistory.MAX_TABS);
    this.#index = this.#tabs.length - 1;
  }

  #remove(tab) {
    let removed = this.#tabs.slice(0, this.#index + 1);
    this.#index -= removed.filter(other => other == tab).length;
    this.#tabs = this.#tabs.filter(other => other != tab);
  }

  /**
   * @param {object} to
   * @param {number} [to.step]
   * @param {number} [to.index] Negative numbers count from the end.
   */
  go({ step = 0, index = this.#index + step }) {
    let last = this.#tabs.length - 1;
    if (index < 0 && !step) {
      index += this.#tabs.length;
    }
    this.#index = Math.min(Math.max(index, 0), last);
    let tab = this.#tabs[this.#index];
    if (tab) {
      this.#isMoving = true;
      tab.documentGlobal.gBrowser.selectedTab = tab;
      this.#isMoving = false;
    }
  }
}

/**
 * Watches the keys of one browser window.
 *
 * Keys normally reach the focused document, where SurfingkeysChild decides on
 * them. This class acts itself when no document can receive them, and for the
 * keys that open a mark, which must not wait for a page that is busy.
 */
class WindowKeys {
  // How many key presses each browser may still turn into commands.
  #credits = new WeakMap();
  #consumed = new Set();
  // The code of the key that is down.
  #down = null;
  #hints = null;
  // For the keys that work while a panel has the focus.
  #panelSequence = null;
  // The document of an add-on's popup that has hints.
  #popupBrowser = null;
  // What the scroll keys are for, if not for the page: an area of the window or
  // the document of an add-on's popup.
  #scroller = null;
  #scrolledPopup = null;
  // The last keys that went to a page, see typeHint.
  #sent = [];
  #sequence = null;
  #status = "";
  // Follows the keys that pages get, to know when one starts to open a mark.
  #page = null;
  #typedTimer = null;
  #win;

  static MAX_CREDITS = 8;

  constructor(win) {
    this.#win = win;
    this.tabHistory = new TabHistory(win.gBrowser);
    win.addEventListener("keydown", this, true);
    win.addEventListener("keyup", this, true);
    win.addEventListener("TabSelect", this);
    win.addEventListener("activate", this);
    win.addEventListener("mousedown", this, true);
    win.addEventListener("popupshown", this);
    win.addEventListener("popuphidden", this);
    win.gBrowser.addProgressListener(this);
  }

  uninit() {
    this.#openHints?.end();
    this.endScroll();
    this.#win.removeEventListener("keydown", this, true);
    this.#win.removeEventListener("keyup", this, true);
    this.#win.removeEventListener("TabSelect", this);
    this.#win.removeEventListener("activate", this);
    this.#win.removeEventListener("mousedown", this, true);
    this.#win.removeEventListener("popupshown", this);
    this.#win.removeEventListener("popuphidden", this);
    this.#win.gBrowser?.removeProgressListener(this);
  }

  // Visual mode ends with its document.
  onLocationChange(progress, _request, _location, flags) {
    let { LOCATION_CHANGE_SAME_DOCUMENT } = Ci.nsIWebProgressListener;
    if (progress.isTopLevel && !(flags & LOCATION_CHANGE_SAME_DOCUMENT)) {
      this.showTyped("", true);
    }
  }

  /**
   * Shows the keys of an unfinished sequence where links are shown, unless the
   * rest of it follows quickly. The status of a search and of visual mode is
   * shown there too, and comes back after them.
   *
   * @param {string} typed
   * @param {boolean} [isStatus]
   */
  showTyped(typed, isStatus) {
    let win = this.#win;
    win.clearTimeout(this.#typedTimer);
    if (isStatus) {
      this.#status = typed;
    }
    typed ||= this.#status;
    let show = () => {
      win.XULBrowserWindow.defaultStatus = typed;
      win.StatusPanel.update();
    };
    if (typed && !isStatus && !win.XULBrowserWindow.defaultStatus) {
      this.#typedTimer = win.setTimeout(show, TYPED_DELAY_MS);
    } else if (typed != win.XULBrowserWindow.defaultStatus) {
      show();
    }
  }

  // Those of the window or of an add-on's popup.
  get #openHints() {
    if (this.#hints?.isOpen) {
      return this.#hints;
    }
    return this.#popupBrowser?.isConnected
      ? lazy.HintSession.get(this.#popupBrowser)
      : null;
  }

  /**
   * @param {boolean} [isScrolling] Whether to choose an area to scroll.
   */
  startHints(isScrolling) {
    this.#openHints?.end();
    this.#popupBrowser = lazy.getPopupBrowser(this.#win);
    if (this.#popupBrowser) {
      let command = isScrolling ? "hintScrollArea" : "hintCurrentTab";
      lazy.HintSession.start(this.#popupBrowser, HINT_COMMANDS[command]);
      if (isScrolling) {
        this.#choosePopup(this.#popupBrowser);
      }
      return;
    }
    this.#hints = new lazy.BrowserHints(this.#win);
    if (isScrolling) {
      this.#hints.startScrollAreas((area, colorIndex) =>
        this.#chooseArea(area, colorIndex)
      );
    } else {
      this.#hints.start();
    }
  }

  #chooseArea(area, colorIndex) {
    this.endScroll();
    this.#scroller = new lazy.SurfingkeysScroller(area.documentGlobal, {
      isBrowser: true,
    });
    this.#scroller.choose(area, colorIndex);
    this.#onScrollChange();
  }

  #choosePopup(browser) {
    this.endScroll();
    this.#scrolledPopup = browser;
    this.#onScrollChange();
  }

  /**
   * Does what resetScrollArea does in a page: the scroll keys are for the first
   * area of the window, or of an add-on's popup.
   */
  resetScroll() {
    this.#openHints?.end();
    let popup = lazy.getPopupBrowser(this.#win);
    if (popup) {
      this.#choosePopup(popup);
      popup.browsingContext.currentWindowGlobal
        ?.getActor("SurfingkeysPopup")
        .sendAsyncMessage("Run", { command: "resetScrollArea", count: 1 });
      return;
    }
    let area = lazy.getFirstScrollArea(this.#win);
    if (area) {
      this.#chooseArea(area);
    }
  }

  // The list of extensions and the popups of add-ons get the scroll keys as
  // soon as they open.
  #scrollOpenedPanel(panel) {
    if (lazy.SurfingkeysUrlbar.isEditor(panel)) {
      return;
    }
    let popup = panel.querySelector?.(".webextension-popup-browser");
    if (popup) {
      this.#choosePopup(popup);
    } else if (panel.id == "unified-extensions-panel") {
      let area = lazy.getPanelScrollArea(panel);
      if (area) {
        this.#chooseArea(area);
      }
    }
  }

  get #isScrolling() {
    return !!(this.#scroller || this.#scrolledPopup);
  }

  #onScrollChange() {
    this.#panelSequence = null;
    Surfingkeys.setScrollingTab(
      this.#win,
      this.#isScrolling ? this.#win.gBrowser.selectedBrowser.browserId : null
    );
  }

  endScroll() {
    if (this.#isScrolling) {
      this.#scroller = null;
      this.#scrolledPopup = null;
      this.#onScrollChange();
    }
  }

  /**
   * @param {string} command One of SCROLL_COMMANDS.
   * @param {number} count
   * @param {{code: string, repeat: boolean}} [key]
   * @returns {boolean} False if the command is for the page.
   */
  scroll(command, count, key) {
    if (this.#scroller?.hasChosen) {
      // By the time a document has passed the key on, it can be up again.
      let isDown = !!key && key.code === this.#down;
      this.#scroller.scroll(
        command,
        count,
        Surfingkeys.config.options,
        isDown ? { code: key.code, repeat: !!key.repeat } : undefined
      );
      return true;
    }
    if (this.#scrolledPopup?.isConnected) {
      this.#scrolledPopup.browsingContext.currentWindowGlobal
        ?.getActor("SurfingkeysPopup")
        .sendAsyncMessage("Run", { command, count });
      return true;
    }
    this.endScroll();
    return false;
  }

  /**
   * Takes a key that a document sends back, since it was typed before the hints
   * were there. Only the user can choose a hint of the browser, so the key has to
   * be one that was typed just now.
   *
   * @param {string} key
   * @returns {boolean} Whether there are hints that the key is for.
   */
  typeHint(key) {
    let hints = this.#openHints;
    if (!hints) {
      return false;
    }
    let index = this.#sent.findIndex(
      sent => sent.key == key && sent.time > Date.now() - SENT_KEY_MS
    );
    if (index != -1) {
      this.#sent.splice(0, index + 1);
      hints.press(key == "Escape" ? "<Esc>" : key);
    }
    return true;
  }

  resetSequence() {
    this.#panelSequence = null;
    this.#sequence = null;
    this.#page = null;
  }

  spendCredit(browser) {
    let credits = this.#credits.get(browser) ?? 0;
    if (!credits) {
      return false;
    }
    this.#credits.set(browser, credits - 1);
    return true;
  }

  handleEvent(event) {
    if (!event.isTrusted || !lazy.enabled) {
      return;
    }
    if (event.type == "activate") {
      Surfingkeys.reloadChangedConfig().catch(console.error);
      return;
    }
    if (event.type == "popupshown") {
      this.#scrollOpenedPanel(event.target);
      return;
    }
    if (event.type == "popuphidden") {
      let popup = this.#scrolledPopup;
      if (
        popup
          ? !popup.isConnected || event.target.contains(popup)
          : !this.#scroller?.hasChosen
      ) {
        this.endScroll();
      }
      return;
    }
    if (event.type == "mousedown") {
      let { composedTarget } = event;
      if (
        composedTarget != this.#scrolledPopup &&
        !this.#scroller?.isInChosen(composedTarget)
      ) {
        this.endScroll();
      }
      this.#resetPageKeys();
      return;
    }
    if (event.type == "TabSelect") {
      this.#openHints?.end();
      this.endScroll();
      this.#resetPageKeys();
      this.showTyped("", true);
      return;
    }
    if (event.type == "keyup") {
      this.#down = null;
      this.#scroller?.release(event.code);
      if (event.code == "Space") {
        this.#openHints?.peek(false);
      }
      if (this.#consumed.delete(event.code)) {
        this.#consume(event);
      }
      return;
    }

    this.#down = event.code;

    let hints = this.#openHints;
    if (hints) {
      let key = keyFromEvent(event);
      if (key) {
        this.#consume(event);
        this.#consumed.add(event.code);
        if (key == "<Space>") {
          hints.peek(true);
        } else {
          hints.press(key);
        }
      }
      return;
    }

    let { document, gBrowser } = this.#win;
    let browser = gBrowser?.selectedBrowser;
    if (!browser) {
      return;
    }
    let { activeElement } = document;
    if (activeElement == browser) {
      let isLoading = this.#isStillLoading(browser);
      if (!isLoading && this.#takeMarkKey(event, browser)) {
        return;
      }
      let credits = this.#credits.get(browser) ?? 0;
      this.#credits.set(browser, Math.min(credits + 1, WindowKeys.MAX_CREDITS));
      this.#sent.push({ key: event.key, time: Date.now() });
      if (this.#sent.length > WindowKeys.MAX_CREDITS) {
        this.#sent.shift();
      }
      if (!isLoading) {
        this.#sequence?.reset();
        return;
      }
    } else if (!this.#isNothingFocused(activeElement)) {
      this.#resetPageKeys();
      this.#sequence?.reset();
      if (!event.isComposing && this.#win.gURLBar?.focused) {
        this.#handleURLBarKey(event);
      } else {
        this.#handlePanelKey(event);
      }
      return;
    }

    if (event.isComposing) {
      return;
    }
    let key = keyFromEvent(event);
    if (!key) {
      return;
    }
    this.#sequence ??= new KeySequence(
      buildKeymap(Surfingkeys.config),
      Surfingkeys.config.options
    );
    let result = this.#sequence.feed(key);
    this.showTyped(this.#sequence.typed);
    if (!result) {
      return;
    }
    this.#consume(event);
    this.#consumed.add(event.code);
    if (result.command) {
      Surfingkeys.run(this.#win, result.command, result.count, result);
    }
  }

  #resetPageKeys() {
    if (this.#page?.sequence.awaiting) {
      this.showTyped("");
    }
    this.#page?.sequence.reset();
  }

  // The keys of the page in the browser, as SurfingkeysChild would match them,
  // or null if only the page can know what they mean.
  #getPageKeys(browser) {
    let { currentURI } = browser;
    let { config, blocklist } = Surfingkeys;
    // Without the list of the sites that the user has turned the add-on off
    // for, leave all keys to the page.
    if (
      !blocklist ||
      currentURI.schemeIs("chrome") ||
      currentURI.schemeIs("moz-extension") ||
      currentURI.spec.startsWith("about:devtools-toolbox") ||
      Services.prefs.getBoolPref(SUPERSEDED_PREF, false) ||
      Object.hasOwn(blocklist, ".*") ||
      Object.hasOwn(blocklist, URL.parse(currentURI.spec)?.origin)
    ) {
      return null;
    }
    let url = currentURI.spec;
    if (this.#page?.url != url || this.#page.config != config) {
      this.#page = {
        url,
        config,
        sequence: new KeySequence(buildKeymap(config, url), config.options),
        passThroughUntil: 0,
      };
    }
    return this.#page;
  }

  #isInVisualMode() {
    let context = Services.focus.focusedContentBrowsingContext;
    return !!context?.currentWindowGlobal?.getExistingActor("Surfingkeys")
      ?.isVisual;
  }

  /**
   * Handles a key of a page here if it is one of those that open a mark. That
   * way it takes effect at once, however busy the page is.
   *
   * @returns {boolean} Whether the key was used up.
   */
  #takeMarkKey(event, browser) {
    let page = this.#getPageKeys(browser);
    if (!page) {
      return false;
    }
    let { sequence } = page;
    if (this.#isTyping(event) || this.#isInVisualMode()) {
      this.#resetPageKeys();
      return false;
    }
    let key = keyFromEvent(event);
    if (!key) {
      return false;
    }
    if (page.passThroughUntil > Date.now()) {
      if (sequence.isEscape(key)) {
        page.passThroughUntil = 0;
      }
      return false;
    }

    let wasPending = sequence.pending;
    let wasMark = /^jumpToMark/.test(sequence.awaiting);
    let result = sequence.feed(key);
    if (result?.command == "passThrough") {
      page.passThroughUntil = Infinity;
    } else if (result?.command == "passThroughOnce") {
      page.passThroughUntil = Date.now() + PASS_THROUGH_MS;
    }
    let startsMark = !wasPending && /^jumpToMark/.test(sequence.awaiting);
    if (!wasMark && !startsMark) {
      return false;
    }
    this.#consume(event);
    this.#consumed.add(event.code);
    this.showTyped(sequence.typed);
    if (result?.command) {
      Surfingkeys.run(this.#win, result.command, result.count, result);
    }
    return true;
  }

  // Panels keep their own keys, except for those of BROWSER_COMMANDS and what
  // scrolls after them.
  #handlePanelKey(event) {
    if (
      this.#isTyping(event) ||
      lazy.isEditable(event.composedTarget) ||
      !lazy.getOpenPanels(this.#win).length
    ) {
      this.#panelSequence?.reset();
      return;
    }
    let key = keyFromEvent(event);
    if (!key) {
      return;
    }
    this.#panelSequence ??= new KeySequence(
      Object.fromEntries(
        Object.entries(buildKeymap(Surfingkeys.config)).filter(
          ([, command]) =>
            BROWSER_COMMANDS.has(command) ||
            (this.#isScrolling && isScrollCommand(command))
        )
      ),
      {
        digitForRepeat:
          this.#isScrolling && Surfingkeys.config.options.digitForRepeat,
      }
    );
    let result = this.#panelSequence.feed(key);
    if (result) {
      this.#consume(event);
      this.#consumed.add(event.code);
    }
    if (result?.command) {
      Surfingkeys.run(this.#win, result.command, result.count, {
        key: { code: event.code, repeat: event.repeat },
      });
    }
  }

  // The input context follows the focus, also into other processes.
  #isTyping(event) {
    let { IMEStatus } = this.#win.windowUtils;
    return (
      event.isComposing ||
      event.keyCode == event.DOM_VK_PROCESSKEY ||
      IMEStatus == Ci.nsIDOMWindowUtils.IME_STATUS_ENABLED ||
      IMEStatus == Ci.nsIDOMWindowUtils.IME_STATUS_PASSWORD
    );
  }

  #handleURLBarKey(event) {
    let key = keyFromEvent(event);
    if (
      key.length > 1 &&
      lazy.SurfingkeysUrlbar.handleKey(
        this.#win,
        key,
        Surfingkeys.config,
        event
      )
    ) {
      this.#consume(event);
      this.#consumed.add(event.code);
    }
  }

  // The content process has not shown a document in this browser yet, and drops
  // or delays input. There is no page yet that could have a focused field.
  #isStillLoading(browser) {
    let windowGlobal = browser.browsingContext?.currentWindowGlobal;
    return (
      !windowGlobal ||
      (windowGlobal.isUncommittedInitialDocument &&
        !browser.browsingContext.opener)
    );
  }

  #isNothingFocused(activeElement) {
    let { document } = this.#win;
    if (
      activeElement &&
      activeElement != document.body &&
      activeElement != document.documentElement
    ) {
      return false;
    }
    let popups = document.querySelectorAll("panel, menupopup");
    return (
      !document.querySelector("dialog[open]") &&
      Array.prototype.every.call(
        popups,
        popup => !popup.state || popup.state == "closed"
      )
    );
  }

  // This also keeps the event from being sent to a content process.
  #consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

export const Surfingkeys = {
  _windows: new Map(),
  _scrollingTabs: new Map(),
  _config: null,
  _askAddon: null,
  // The last command, and when it ran.
  _last: null,
  // When the settings file was changed last, as far as known.
  _configFileTime: null,

  // The sites that the user has turned the add-on off for, as it stores them.
  // Null until it has said.
  blocklist: null,

  // What is wrong with the user's settings, or an empty string.
  configError: "",

  init() {
    this._share();
    lazy.SurfingkeysDevtools.init();
    lazy.AddonManager.addAddonListener(this);
    this._yieldToExternalAddon().catch(console.error);
  },

  onEnabled(addon) {
    this._onAddonChange(addon);
  },

  onDisabled(addon) {
    this._onAddonChange(addon);
  },

  onInstalled(addon) {
    this._onAddonChange(addon);
  },

  onUninstalled(addon) {
    this._onAddonChange(addon);
  },

  _onAddonChange(addon) {
    // The built-in one can be installed after the first check.
    if (addon.id == ADDON_ID || EXTERNAL_ADDON_IDS.includes(addon.id)) {
      this._yieldToExternalAddon().catch(console.error);
    }
  },

  /**
   * Turns the built-in add-on off while the user has another copy of
   * Surfingkeys, so that pages don't get both.
   */
  async _yieldToExternalAddon() {
    let addons = await lazy.AddonManager.getAddonsByIDs(EXTERNAL_ADDON_IDS);
    let isSuperseded = addons.some(addon => addon?.isActive);
    let addon = await lazy.AddonManager.getAddonByID(ADDON_ID);
    if (isSuperseded) {
      Services.prefs.setBoolPref(SUPERSEDED_PREF, true);
      if (addon && !addon.userDisabled) {
        await addon.disable({ allowSystemAddons: true });
      }
    } else if (Services.prefs.getBoolPref(SUPERSEDED_PREF, false)) {
      Services.prefs.clearUserPref(SUPERSEDED_PREF);
      await addon?.enable({ allowSystemAddons: true });
    }
  },

  initWindow(win) {
    this._windows.set(win, new WindowKeys(win));
  },

  uninitWindow(win) {
    this._windows.get(win)?.uninit();
    this._windows.delete(win);
  },

  /**
   * What the user's Surfingkeys settings change about keys, as last sent by the
   * add-on. It is kept in a pref so that it applies from the start.
   */
  get config() {
    if (!this._config) {
      let config = null;
      try {
        config = JSON.parse(Services.prefs.getStringPref(CONFIG_PREF, "null"));
      } catch (ex) {
        console.error(ex);
      }
      this._config = sanitizeConfig(config);
    }
    return this._config;
  },

  /**
   * @param {object} config
   *   See sanitizeConfig. Untrusted, since it was put together in a content
   *   process. With an error, the last configuration stays.
   */
  setConfig(config) {
    let error = config?.error;
    this.configError =
      typeof error == "string" ? error.slice(0, MAX_ERROR_LENGTH) : "";
    if (!this.configError) {
      this._applyConfig(config);
    }
    Services.obs.notifyObservers(null, SETTINGS_TOPIC);
  },

  _applyConfig(config) {
    config = sanitizeConfig(config);
    let json = JSON.stringify(config);
    if (json == JSON.stringify(this.config)) {
      return;
    }
    if (json == JSON.stringify(sanitizeConfig(null))) {
      Services.prefs.clearUserPref(CONFIG_PREF);
    } else {
      Services.prefs.setStringPref(CONFIG_PREF, json);
    }
    this._config = config;
    this._share();
    for (let keys of this._windows.values()) {
      keys.resetSequence();
    }
    lazy.SurfingkeysEngines.removeUnused().catch(console.error);
  },

  /**
   * @param {object} blocklist
   *   From the add-on: its keys are origins, or ".*" for all sites.
   */
  setBlocklist(blocklist) {
    this.blocklist = { ...blocklist };
  },

  /**
   * The URL of the file that the user's settings are loaded from, or an empty
   * string if they are not in a local file.
   */
  get configFileURL() {
    try {
      let file = getLocalFile(
        Services.prefs.getStringPref(CONFIG_FILE_PREF, "")
      );
      return file ? Services.io.newFileURI(file).spec : "";
    } catch (ex) {
      console.error(ex);
      return "";
    }
  },

  /**
   * @param {string} location
   *   A full path, a path that starts with "~/" or a file: URL. Anything else
   *   means that no local file is used.
   * @returns {string}
   *   The URL of the file, or location if it is none.
   */
  setConfigFile(location) {
    if (!getLocalFile(location)) {
      Services.prefs.clearUserPref(CONFIG_FILE_PREF);
      return location;
    }
    Services.prefs.setStringPref(CONFIG_FILE_PREF, location);
    return this.configFileURL;
  },

  /**
   * Starts to use a settings file, or to go without one.
   *
   * @param {string} location See setConfigFile.
   */
  async useConfigFile(location) {
    try {
      this.setConfigFile(location);
    } catch {
      this.setConfig({ error: `${location} is not a full path` });
      return;
    }
    // Later changes are those since then.
    this._configFileTime = null;
    await this.reloadChangedConfig();
    await this.reloadConfig();
  },

  /**
   * Runs the user's settings again and waits for the result. They may only run in a
   * content script, so this loads an empty page for it that nobody sees.
   */
  async reloadConfig() {
    let { promise, resolve } = Promise.withResolvers();
    Services.obs.addObserver(resolve, SETTINGS_TOPIC);
    lazy.setTimeout(resolve, LOAD_TIMEOUT_MS);
    try {
      await lazy.HiddenBrowserManager.withHiddenBrowser(
        async browser => {
          // Add-ons can't run in an about:blank that nothing has opened.
          // Only the browser itself can open a data: URL in a browser.
          browser.fixupAndLoadURIString("data:text/html,<p>", {
            triggeringPrincipal:
              Services.scriptSecurityManager.getSystemPrincipal(),
          });
          await promise;
        },
        { messageManagerGroup: "browsers" }
      );
    } finally {
      Services.obs.removeObserver(resolve, SETTINGS_TOPIC);
    }
  },

  // So that an edit counts once the user is back from the editor.
  async reloadChangedConfig() {
    let url = this.configFileURL;
    if (!url) {
      return;
    }
    let time = await IOUtils.stat(getLocalFile(url).path).then(
      ({ lastModified }) => lastModified,
      () => 0
    );
    let isKnown = this._configFileTime !== null;
    let isChanged = time != this._configFileTime;
    this._configFileTime = time;
    if (isKnown && isChanged) {
      await this.reloadConfig();
    }
  },

  /**
   * Reads the settings file. Content processes can ask the add-on for this, so
   * no other file is read.
   *
   * @param {string} url
   */
  async readConfigFile(url) {
    if (!url || url != this.configFileURL) {
      throw new Error(`${url} is not the settings file`);
    }
    return IOUtils.readUTF8(getLocalFile(url).path);
  },

  _share() {
    Services.ppmm.sharedData.set(CONFIG_SHARED_DATA, this.config);
    Services.ppmm.sharedData.flush();
  },

  /**
   * Runs a built-in command in a browser window.
   *
   * @param {Window} win
   * @param {string} command
   * @param {number} [count]
   * @param {object} [options]
   * @param {string} [options.argument] See KEY_ARGUMENT_COMMANDS.
   * @param {string} [options.text] What to search for, see SEARCH_COMMANDS.
   * @param {object} [options.last]
   *   For the command repeat: the last command that a document ran by itself.
   * @param {{code: string, repeat: boolean}} [options.key]
   *   The key that a scroll command is for, as long as it is down.
   */
  run(win, command, count, options = {}) {
    let { argument, last, prompt, text } = options;
    count = clampCount(count);
    if (command == "repeat") {
      if (isPageCommand(last?.command) && last.time > (this._last?.time ?? 0)) {
        this.run(win, last.command, last.count);
      } else if (this._last) {
        this.run(win, this._last.command, this._last.count, this._last.options);
      }
      return;
    }
    if (!/^find|^visual/.test(command)) {
      this._last = { command, count, options, time: Date.now() };
    }
    if (WINDOW_COMMANDS.has(command)) {
      if (KEY_ARGUMENT_COMMANDS.has(command) && !isKeyArgument(argument)) {
        return;
      }
      argument ??= PROMPT_COMMANDS.has(command) ? prompt : text;
      Promise.try(lazy.COMMANDS[command], win, count, argument).catch(
        console.error
      );
      return;
    }
    let [name, alias] = splitCommand(command);
    if (SEARCH_COMMANDS.has(name)) {
      if (lazy.SurfingkeysEngines.getAlias(alias, true)) {
        let open = /^searchText/.test(name)
          ? lazy.SurfingkeysEngines.search(win, alias, {
              text,
              isOnSite: name == "searchTextOnSite",
            })
          : lazy.SurfingkeysUrlbar.open(win, {
              alias,
              newTab: name != "searchWith",
              text:
                name == "editSearchText"
                  ? text || lazy.readClipboard(win)
                  : text,
            });
        open.catch(console.error);
      }
      return;
    }
    let { selectedBrowser } = win.gBrowser;
    if (/^(hint|next|reset)ScrollArea$/.test(command)) {
      this.endBrowserScroll(win);
    }
    if (
      isScrollCommand(command) &&
      this._windows.get(win)?.scroll(command, count, options.key)
    ) {
      return;
    }
    let hintOptions = getHintOptions(command);
    if (hintOptions) {
      selectedBrowser.focus();
      lazy.HintSession.start(selectedBrowser, {
        ...hintOptions,
        origin: options.origin,
      });
    } else if (isPageCommand(command)) {
      lazy.send(lazy.getContext(win), "Run", { command, count });
    }
  },

  /**
   * Runs a command for a mapping that the add-on handles itself. The request
   * comes from a content process.
   *
   * @param {MozTabbrowserTab} tab
   * @param {string} command
   * @param {number} [count]
   * @param {object} [options] See run.
   * @returns {boolean} Whether the command was run.
   */
  runInTab(tab, command, count, options) {
    let win =
      isCommand(command) &&
      this.claimKeyPress(tab.linkedBrowser.browsingContext);
    if (win) {
      this.run(win, command, count, options);
    }
    return !!win;
  },

  /**
   * Runs a command that opens the URL bar in place of the add-on's omnibar,
   * unless the user prefers the latter.
   *
   * @param {MozTabbrowserTab} tab
   * @param {string} command
   * @param {object} [options] Also from a content process.
   * @param {string} [options.text] What to search for.
   * @param {{title: string, url: string}[]} [options.links]
   *   What to list for the command openLinks.
   * @returns {boolean} Whether the command was run.
   */
  openURLBarInTab(tab, command, { text, links } = {}) {
    let isList = command == "openLinks" && Array.isArray(links);
    if (!lazy.useURLBar || (!isList && !isCommand(command))) {
      return false;
    }
    let win = this.claimKeyPress(tab.linkedBrowser.browsingContext);
    if (!win) {
      return false;
    }
    if (isList) {
      links = links
        .slice(0, MAX_LINKS)
        .filter(link => /^https?:$/.test(URL.parse(link?.url)?.protocol))
        .map(({ title, url }) => ({ title: String(title || url), url }));
      lazy.SurfingkeysUrlbar.open(win, {
        list: "links",
        links,
        newTab: true,
      }).catch(console.error);
    } else {
      text = typeof text == "string" ? text.slice(0, MAX_TEXT_LENGTH) : "";
      this.run(win, command, 1, { text });
    }
    return true;
  },

  /**
   * Lists the keys of a page that the add-on handles.
   *
   * @param {MozTabbrowserTab} tab
   * @param {object[]} rows See sanitizeHelpRows. Also from a content process.
   * @returns {boolean} Whether the list was opened.
   */
  showHelpInTab(tab, rows) {
    rows = sanitizeHelpRows(rows);
    let win =
      rows.length && this.claimKeyPress(tab.linkedBrowser.browsingContext);
    if (win) {
      lazy.SurfingkeysHelp.open(win, rows);
    }
    return !!win;
  },

  /**
   * Shows a text for a moment, if the tab is the selected one.
   *
   * @param {MozTabbrowserTab} tab
   * @param {object} notice See showNotice.
   */
  showNoticeInTab(tab, notice) {
    let { documentGlobal: win, linkedBrowser } = tab;
    if (tab.selected) {
      lazy.showNotice(win, notice, linkedBrowser);
    }
  },

  /**
   * Asks the background page of the add-on, which stores marks and sessions.
   *
   * @param {string} name
   * @param {object} [data]
   * @returns {Promise<any>} Null if the add-on is off.
   */
  async askAddon(name, data) {
    return (await this._askAddon?.(name, data)) ?? null;
  },

  setAddonListener(listener) {
    this._askAddon = listener;
  },

  getTabHistory(win) {
    return this._windows.get(win)?.tabHistory;
  },

  showTyped(win, typed, isStatus) {
    this._windows.get(win)?.showTyped(typed, isStatus);
  },

  /**
   * Labels the controls of the browser window itself.
   *
   * @param {Window} win
   * @param {number} [prompt]
   *   What the document calls this, if it keeps keys for it.
   * @param {boolean} [isScrolling]
   *   Whether to label what can be scrolled instead, for the scroll keys.
   */
  startBrowserHints(win, prompt, isScrolling) {
    // The window gets all keys from here on.
    lazy.send(lazy.getContext(win), "EndPrompt", { prompt });
    this._windows.get(win)?.startHints(isScrolling);
  },

  resetBrowserScroll(win) {
    this._windows.get(win)?.resetScroll();
  },

  endBrowserScroll(win) {
    this._windows.get(win)?.endScroll();
  },

  /**
   * Tells the documents of a tab who scrolls.
   *
   * @param {Window} win
   * @param {?number} browserId Null if the scroll keys are for the page again.
   */
  setScrollingTab(win, browserId) {
    if (browserId) {
      this._scrollingTabs.set(win, browserId);
    } else {
      this._scrollingTabs.delete(win);
    }
    let { sharedData } = Services.ppmm;
    sharedData.set(SCROLL_SHARED_DATA, [...this._scrollingTabs.values()]);
    sharedData.flush();
  },

  typeBrowserHint(win, key) {
    return !!this._windows.get(win)?.typeHint(key);
  },

  // For the page of the add-on that edits the text of the URL bar.
  getEditedText() {
    return {
      text: lazy.SurfingkeysUrlbar.editedText,
      vimMap: this.config.vimMap,
    };
  },

  finishEditing(text) {
    lazy.SurfingkeysUrlbar.finishEditing(text);
  },

  /**
   * Checks that a message from a content process follows a real key press in
   * the selected tab of a focused window, and uses up that key press.
   *
   * @param {BrowsingContext} browsingContext
   * @returns {?Window} The browser window, or null.
   */
  claimKeyPress(browsingContext) {
    let browser = browsingContext.top.embedderElement;
    let win = browser?.documentGlobal;
    if (
      !lazy.enabled ||
      win?.gBrowser?.selectedBrowser != browser ||
      Services.focus.activeWindow != win ||
      win.document.activeElement != browser
    ) {
      return null;
    }
    return this._windows.get(win)?.spendCredit(browser) ? win : null;
  },

  /**
   * Describes the default engine in the form Surfingkeys uses for its own search
   * aliases.
   *
   * @param {boolean} isPrivate
   * @returns {Promise<?{name: string, url: string}>}
   *   Null if the engine can't be expressed as a URL, for example because it
   *   uses POST.
   */
  async getDefaultSearch(isPrivate) {
    const PLACEHOLDER = "surfingkeysplaceholder";
    let engine = await (isPrivate
      ? lazy.SearchService.getDefaultPrivate()
      : lazy.SearchService.getDefault());
    let submission = engine?.getSubmission(PLACEHOLDER);
    if (!submission || submission.postData) {
      return null;
    }
    let url = submission.uri.spec;
    return url.includes(PLACEHOLDER)
      ? { name: engine.name, url: url.replace(PLACEHOLDER, "{0}") }
      : null;
  },
};
