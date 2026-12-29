/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  ADDON_ID,
  CONFIG_SHARED_DATA,
  DEFAULT_ENGINES,
  EXTERNAL_ADDON_IDS,
  HINT_COMMANDS,
  KeySequence,
  SCROLL_COMMANDS,
  SEARCH_COMMANDS,
  WINDOW_COMMANDS,
  buildKeymap,
  clampCount,
  isCommand,
  keyFromEvent,
  sanitizeConfig,
  splitCommand,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { XPCOMUtils } from "resource://gre/modules/XPCOMUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  FileUtils: "resource://gre/modules/FileUtils.sys.mjs",
  HintSession:
    "moz-src:///browser/components/surfingkeys/SurfingkeysParent.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  SurfingkeysUrlbar:
    "moz-src:///browser/components/surfingkeys/SurfingkeysUrlbar.sys.mjs",
  SessionWindowUI:
    "moz-src:///browser/components/sessionstore/SessionWindowUI.sys.mjs",
});

const CONFIG_PREF = "browser.surfingkeys.config";
const CONFIG_FILE_PREF = "browser.surfingkeys.configFile";
const SUPERSEDED_PREF = "browser.surfingkeys.addonSuperseded";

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

const COMMANDS = {
  previousTab: (win, count) => stepTab(win, -count),
  nextTab: (win, count) => stepTab(win, count),
  firstTab: win => stepTab(win, -Infinity),
  lastTab: win => stepTab(win, Infinity),
  closeTab(win, count) {
    let { gBrowser } = win;
    let tabs = gBrowser.visibleTabs;
    let start = Math.max(tabs.indexOf(gBrowser.selectedTab), 0);
    for (let tab of tabs.slice(start, start + count)) {
      gBrowser.removeTab(tab, { animate: true });
    }
  },
  restoreTab: win => lazy.SessionWindowUI.undoCloseTab(win),
  newTab: win => win.BrowserCommands.openTab(),
  reload: win => win.BrowserCommands.reload(),
  goBack: win => win.gBrowser.canGoBack && win.gBrowser.goBack(),
  goForward: win => win.gBrowser.canGoForward && win.gBrowser.goForward(),
  copyURL: win =>
    copyText(win, win.gBrowser.selectedBrowser.currentURI.displaySpec),
  pickTab: win => openURLBar(win, { restrict: "OPENPAGE" }),
  openURL: win => openURLBar(win),
  openURLInNewTab: win => openURLBar(win, { newTab: true }),
  openCommands: win => openURLBar(win, { restrict: "ACTION" }),
  searchBookmarks: win => openURLBar(win, { restrict: "BOOKMARK" }),
  searchBookmarksInNewTab: win =>
    openURLBar(win, { restrict: "BOOKMARK", newTab: true }),
  searchHistory: win => openURLBar(win, { restrict: "HISTORY" }),
  searchHistoryInNewTab: win =>
    openURLBar(win, { restrict: "HISTORY", newTab: true }),
  searchClosedTabs: win =>
    openURLBar(win, { restrict: "HISTORY", closedTabs: true }),
  searchClosedTabsInNewTab: win =>
    openURLBar(win, { restrict: "HISTORY", closedTabs: true, newTab: true }),
  duplicateTab(win) {
    let { gBrowser } = win;
    gBrowser.selectedTab = gBrowser.duplicateTab(gBrowser.selectedTab);
  },
  duplicateTabInBackground: ({ gBrowser }) =>
    gBrowser.duplicateTab(gBrowser.selectedTab),
  moveTabLeft({ gBrowser }, count) {
    while (count--) {
      gBrowser.moveTabBackward();
    }
  },
  moveTabRight({ gBrowser }, count) {
    while (count--) {
      gBrowser.moveTabForward();
    }
  },
  moveTabToNewWindow: ({ gBrowser }) =>
    gBrowser.replaceTabWithWindow(gBrowser.selectedTab),
  closeTabToLeft: win => closeNeighbor(win, -1),
  closeTabToRight: win => closeNeighbor(win, 1),
  closeTabsToLeft: ({ gBrowser }) =>
    gBrowser.removeTabsToTheStartFrom(gBrowser.selectedTab),
  closeTabsToRight: ({ gBrowser }) =>
    gBrowser.removeTabsToTheEndFrom(gBrowser.selectedTab),
  closeOtherTabs: ({ gBrowser }) =>
    gBrowser.removeAllTabsBut(gBrowser.selectedTab),
  togglePin({ gBrowser }) {
    let tab = gBrowser.selectedTab;
    if (tab.pinned) {
      gBrowser.unpinTab(tab);
    } else {
      gBrowser.pinTab(tab);
    }
  },
  toggleMute: ({ gBrowser }) => gBrowser.selectedTab.toggleMuteAudio(),
  lastUsedTab({ gBrowser }) {
    let others = gBrowser.visibleTabs.filter(tab => !tab.selected);
    others.sort((a, b) => b.lastSeenActive - a.lastSeenActive);
    gBrowser.selectedTab = others[0] ?? gBrowser.selectedTab;
  },
  zoomIn: win => win.FullZoom.enlarge(win.gBrowser.selectedBrowser),
  zoomOut: win => win.FullZoom.reduce(win.gBrowser.selectedBrowser),
  zoomReset: win => win.FullZoom.reset(win.gBrowser.selectedBrowser),
  find: win => win.gLazyFindCommand("onFindCommand"),
  findNext: win => win.gLazyFindCommand("onFindAgainCommand", false),
  findPrevious: win => win.gLazyFindCommand("onFindAgainCommand", true),
  goUp(win, count) {
    let url = getWebURL(win);
    if (url) {
      let path = url.pathname.split("/").filter(part => part);
      let kept = path.slice(0, -count);
      let end = kept.length ? "/" : "";
      win.openWebLinkIn(`${url.origin}/${kept.join("/")}${end}`, "current");
    }
  },
  goToRoot(win) {
    let url = getWebURL(win);
    if (url) {
      win.openWebLinkIn(`${url.origin}/`, "current");
    }
  },
  viewSource: win =>
    win.BrowserCommands.viewSource(win.gBrowser.selectedBrowser),
  copyTitle: win => copyText(win, win.gBrowser.selectedBrowser.contentTitle),
  copyHost(win) {
    let { selectedBrowser } = win.gBrowser;
    copyText(win, URL.parse(selectedBrowser.currentURI.spec)?.host);
  },
  copyAllURLs: win =>
    copyText(
      win,
      win.gBrowser.visibleTabs
        .map(tab => tab.linkedBrowser.currentURI.displaySpec)
        .join("\n")
    ),
  openPrivateWindow: win => win.OpenBrowserWindow({ private: true }),
  openSettings(win) {
    let policy = WebExtensionPolicy.getByID(ADDON_ID);
    if (policy) {
      win.openTrustedLinkIn(policy.getURL("pages/options.html"), "tab");
    }
  },
};

function openURLBar(win, options = {}) {
  lazy.SurfingkeysUrlbar.open(win, options).catch(console.error);
}

function getWebURL(win) {
  let url = URL.parse(win.gBrowser.currentURI.spec);
  return /^https?:$/.test(url?.protocol) ? url : null;
}

function closeNeighbor({ gBrowser }, step) {
  let tabs = gBrowser.visibleTabs;
  let tab = tabs[tabs.indexOf(gBrowser.selectedTab) + step];
  if (tab) {
    gBrowser.removeTab(tab, { animate: true });
  }
}

function copyText(win, text) {
  if (text) {
    Cc["@mozilla.org/widget/clipboardhelper;1"]
      .getService(Ci.nsIClipboardHelper)
      .copyString(
        text,
        win.gBrowser.selectedBrowser.browsingContext.currentWindowGlobal
      );
  }
}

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

// Without a wrap-around for counts above one, as _nextTab does in Surfingkeys.
function stepTab(win, step) {
  let { gBrowser } = win;
  let tabs = gBrowser.visibleTabs;
  let index = tabs.indexOf(gBrowser.selectedTab);
  let last = tabs.length - 1;
  if (index == -1 || last < 1) {
    return;
  }
  if (index == 0 && step == -1) {
    index = last;
  } else if (index == last && step == 1) {
    index = 0;
  } else {
    index = Math.min(Math.max(index + step, 0), last);
  }
  gBrowser.selectedTab = tabs[index];
}

/**
 * Watches the keys of one browser window.
 *
 * Keys normally reach the focused document, where SurfingkeysChild decides on
 * them. This class acts itself only when no document can receive them.
 */
class WindowKeys {
  // How many key presses each browser may still turn into commands.
  #credits = new WeakMap();
  #consumed = new Set();
  #sequence = null;
  #win;

  static MAX_CREDITS = 8;

  constructor(win) {
    this.#win = win;
    win.addEventListener("keydown", this, true);
    win.addEventListener("keyup", this, true);
  }

  uninit() {
    this.#win.removeEventListener("keydown", this, true);
    this.#win.removeEventListener("keyup", this, true);
  }

  resetSequence() {
    this.#sequence = null;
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
    if (event.type == "keyup") {
      if (this.#consumed.delete(event.code)) {
        this.#consume(event);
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
      let credits = this.#credits.get(browser) ?? 0;
      this.#credits.set(browser, Math.min(credits + 1, WindowKeys.MAX_CREDITS));
      if (!this.#isStillLoading(browser)) {
        this.#sequence?.reset();
        return;
      }
    } else if (!this.#isNothingFocused(activeElement)) {
      this.#sequence?.reset();
      if (!event.isComposing && this.#win.gURLBar?.focused) {
        this.#handleURLBarKey(event);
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
    if (!result) {
      return;
    }
    this.#consume(event);
    this.#consumed.add(event.code);
    if (result.command) {
      Surfingkeys.run(this.#win, result.command, result.count);
    }
  }

  #handleURLBarKey(event) {
    let key = keyFromEvent(event);
    if (
      key.length > 1 &&
      lazy.SurfingkeysUrlbar.handleKey(this.#win, key, Surfingkeys.config)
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
  _config: null,

  init() {
    this._share();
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
    if (EXTERNAL_ADDON_IDS.includes(addon.id)) {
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
    if (isSuperseded == Services.prefs.getBoolPref(SUPERSEDED_PREF, false)) {
      return;
    }
    let addon = await lazy.AddonManager.getAddonByID(ADDON_ID);
    if (isSuperseded) {
      Services.prefs.setBoolPref(SUPERSEDED_PREF, true);
      await addon?.disable({ allowSystemAddons: true });
    } else {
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
   *   process.
   */
  setConfig(config) {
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
   */
  run(win, command, count) {
    count = clampCount(count);
    if (WINDOW_COMMANDS.has(command)) {
      COMMANDS[command](win, count);
      return;
    }
    let [name, alias] = splitCommand(command);
    if (SEARCH_COMMANDS.has(name)) {
      let engines = { ...DEFAULT_ENGINES, ...this.config.engines };
      if (Object.hasOwn(engines, alias)) {
        let newTab = name == "searchWithInNewTab";
        openURLBar(win, { alias: engines[alias], newTab });
      }
      return;
    }
    let { selectedBrowser } = win.gBrowser;
    if (Object.hasOwn(HINT_COMMANDS, command)) {
      selectedBrowser.focus();
      lazy.HintSession.start(selectedBrowser, HINT_COMMANDS[command]);
    } else if (Object.hasOwn(SCROLL_COMMANDS, command)) {
      selectedBrowser.browsingContext.currentWindowGlobal
        ?.getActor("Surfingkeys")
        .sendAsyncMessage("Scroll", { command, count });
    }
  },

  /**
   * Runs a command for a mapping that the add-on handles itself. The request
   * comes from a content process.
   *
   * @param {MozTabbrowserTab} tab
   * @param {string} command
   * @param {number} [count]
   * @returns {boolean} Whether the command was run.
   */
  runInTab(tab, command, count) {
    let win =
      isCommand(command) &&
      this.claimKeyPress(tab.linkedBrowser.browsingContext);
    if (win) {
      this.run(win, command, count);
    }
    return !!win;
  },

  /**
   * Runs a command that opens the URL bar in place of the add-on's omnibar,
   * unless the user prefers the latter.
   *
   * @param {MozTabbrowserTab} tab
   * @param {string} command
   * @returns {boolean} Whether the command was run.
   */
  openURLBarInTab(tab, command) {
    return lazy.useURLBar && this.runInTab(tab, command);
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
