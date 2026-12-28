/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  ADDON_ID,
  CONFIG_SHARED_DATA,
  EXTERNAL_ADDON_IDS,
  HINT_COMMANDS,
  KeySequence,
  SCROLL_COMMANDS,
  WINDOW_COMMANDS,
  buildKeymap,
  clampCount,
  isCommand,
  keyFromEvent,
  sanitizeConfig,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { XPCOMUtils } from "resource://gre/modules/XPCOMUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  FileUtils: "resource://gre/modules/FileUtils.sys.mjs",
  HintSession:
    "moz-src:///browser/components/surfingkeys/SurfingkeysParent.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  SessionWindowUI:
    "moz-src:///browser/components/sessionstore/SessionWindowUI.sys.mjs",
  UrlbarShared: "chrome://browser/content/urlbar/UrlbarShared.mjs",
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
  copyURL(win) {
    let { selectedBrowser } = win.gBrowser;
    Cc["@mozilla.org/widget/clipboardhelper;1"]
      .getService(Ci.nsIClipboardHelper)
      .copyString(
        selectedBrowser.currentURI.displaySpec,
        selectedBrowser.browsingContext.currentWindowGlobal
      );
  },
  pickTab: win =>
    win.gURLBar.search(`${lazy.UrlbarShared.RESTRICT_TOKENS.OPENPAGE} `),
  openURL: win => win.openLocation(),
  openURLInNewTab: win => win.BrowserCommands.openTab(),
};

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
   * @param {number} count
   */
  runInTab(tab, command, count) {
    let win =
      isCommand(command) &&
      this.claimKeyPress(tab.linkedBrowser.browsingContext);
    if (win) {
      this.run(win, command, count);
    }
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
