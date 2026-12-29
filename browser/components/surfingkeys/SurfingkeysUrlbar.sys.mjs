/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { ADDON_ID } from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import {
  LISTS,
  matches,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysLists.sys.mjs";
import { UrlbarProvider } from "moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  PanelPopup: "resource:///modules/ExtensionPopups.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  ProvidersManager:
    "moz-src:///browser/components/urlbar/UrlbarProvidersManager.sys.mjs",
  UrlbarResult: "chrome://browser/content/urlbar/UrlbarResult.mjs",
  UrlbarShared: "chrome://browser/content/urlbar/UrlbarShared.mjs",
});

const MAX_ITEMS = 50;

const RESTRICT_SOURCES = {
  ACTION: "ACTIONS",
  HISTORY: "HISTORY",
  OPENPAGE: "TABS",
};

/**
 * What a command has opened the URL bar of a window for, until it loses the
 * focus:
 *
 * - options: those of SurfingkeysUrlbar.open.
 * - picks: the pick functions of the listed items.
 * - tab, opener: a new tab that goes away again if the user cancels.
 */
const gSessions = new WeakMap();

/**
 * Lists something that the URL bar doesn't know, see LISTS.
 */
class ProviderSurfingkeys extends UrlbarProvider {
  get type() {
    return lazy.UrlbarShared.PROVIDER_TYPE.PROFILE;
  }

  async isActive(queryContext, { browserWindow }) {
    return (
      queryContext.sapName == "urlbar" &&
      !!gSessions.get(browserWindow)?.options.list
    );
  }

  // Above every other provider, so that nothing else is listed.
  getPriority() {
    return 1000;
  }

  async startQuery(queryContext, addCallback, { browserWindow }) {
    let session = gSessions.get(browserWindow);
    let { options } = session;
    let { getItems, restrict } = LISTS[options.list];
    let text = queryContext.searchString.trim();
    let tokens = text.toLowerCase().split(/\s+/).filter(Boolean);
    let instance = this.queryInstance;
    let items = await getItems(browserWindow, { ...options, tokens });
    if (instance != this.queryInstance) {
      return;
    }
    let [name, ...rest] = text.split(/\s+/);
    let { RESULT_SOURCE, RESULT_TYPE } = lazy.UrlbarShared;
    session.picks.clear();
    queryContext.maxResults = MAX_ITEMS;
    for (let item of items) {
      let isCommand = rest.length && item.command == name;
      if (!isCommand && !matches(item, tokens)) {
        continue;
      }
      let index = session.picks.size;
      let { title, detail, url, icon, pick } = item;
      session.picks.set(index, () => pick(rest.join(" ")));
      icon ||= url ? lazy.UrlbarShared.getIconForUrl(url) : ACTION_ICON;
      let source = RESULT_SOURCE[RESTRICT_SOURCES[restrict]];
      addCallback(
        this,
        pick
          ? new lazy.UrlbarResult({
              type: RESULT_TYPE.DYNAMIC,
              source,
              payload: {
                dynamicType: "surfingkeys",
                title,
                detail: detail || url || "",
                icon,
                index,
              },
            })
          : new lazy.UrlbarResult({
              type: RESULT_TYPE.URL,
              source,
              payload: { url, title, icon },
            })
      );
      if (session.picks.size == MAX_ITEMS) {
        break;
      }
    }
  }

  getViewTemplate() {
    return {
      attributes: { selectable: true },
      children: [
        { name: "favicon", tag: "img", classList: ["urlbarView-favicon"] },
        {
          name: "content",
          tag: "span",
          classList: ["urlbarView-no-wrap"],
          children: [
            { name: "title", tag: "span", classList: ["urlbarView-title"] },
            { name: "detail", tag: "span" },
          ],
        },
      ],
    };
  }

  getViewUpdate({ payload }) {
    return {
      favicon: { attributes: { src: payload.icon } },
      // One row for each result, also where actions share rows.
      content: {
        style: {
          width: "100cqi",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        },
      },
      title: { textContent: payload.title },
      detail: {
        textContent: payload.detail,
        style: { marginInlineStart: "1em", opacity: "0.7" },
      },
    };
  }

  // These lists can be longer than the window is high.
  onSelection() {
    let win = lazy.BrowserWindowTracker.getTopWindow();
    win?.gURLBar.view.selectedElement?.scrollIntoView({ block: "nearest" });
  }

  onEngagement(_queryContext, { browserWindow }, { result }) {
    let session = gSessions.get(browserWindow) ?? this.lastSession;
    let pick = session?.picks.get(result.payload.index);
    if (result.payload.dynamicType != "surfingkeys" || !pick) {
      return;
    }
    SurfingkeysUrlbar.runPick(browserWindow, session, pick).catch(
      console.error
    );
  }
}

const ACTION_ICON = "chrome://global/skin/icons/arrow-right.svg";

const getHost = url => URL.parse(url)?.hostname.replace(/^www\./, "");

/**
 * Finds the search engine of the browser for a Surfingkeys search alias. An
 * engine that the browser doesn't have is added to the user's own ones, once
 * they have agreed to its address.
 *
 * @param {Window} win
 * @param {{name: string, url: string}} alias
 *   The URL has {0} for the search terms, or they are added to the end.
 * @returns {Promise<?SearchEngine>}
 */
async function getEngine(win, { name, url }) {
  if (!url.includes("{0}")) {
    url += "{0}";
  }
  let host = getHost(url.replace("{0}", ""));
  let engines = await lazy.SearchService.getVisibleEngines();
  let getEngineHost = engine => getHost(engine.getSubmission("x")?.uri.spec);
  let engine = engines.find(other => getEngineHost(other) == host);
  if (engine) {
    return engine;
  }
  if (lazy.SearchService.getEngineByName(name)) {
    name = `${name} (${host})`;
  }
  let prompt = await Services.prompt.asyncConfirm(
    win.gBrowser.selectedBrowser.browsingContext,
    Services.prompt.MODAL_TYPE_TAB,
    "Surfingkeys",
    `Add the search engine “${name}”? It sends your searches to ${host}.`
  );
  if (!prompt.get("ok")) {
    return null;
  }
  return lazy.SearchService.addUserEngine({
    name,
    url: url.replace("{0}", "{searchTerms}"),
  });
}

// Opens the Vim editor, unless the user has mapped it to something else.
const EDIT_KEY = "<Ctrl-i>";

// What the keys of the omnibar in Surfingkeys do. Cmap refers to them.
const KEY_ACTIONS = {
  "<Tab>": bar => bar.view.selectBy(1),
  "<Ctrl-n>": bar => bar.view.selectBy(1),
  "<ArrowDown>": bar => bar.view.selectBy(1),
  "<Shift-Tab>": bar => bar.view.selectBy(1, { reverse: true }),
  "<Ctrl-p>": bar => bar.view.selectBy(1, { reverse: true }),
  "<ArrowUp>": bar => bar.view.selectBy(1, { reverse: true }),
};

export const SurfingkeysUrlbar = {
  _provider: null,
  _editor: null,

  /**
   * Opens the URL bar.
   *
   * @param {Window} win
   * @param {object} options
   * @param {boolean} [options.newTab] Whether to open a new tab first.
   * @param {string} [options.restrict] A name from RESTRICT_TOKENS.
   * @param {{name: string, url: string}} [options.alias]
   *   A search alias from Surfingkeys.
   * @param {string} [options.list] A name from LISTS. More options are for it.
   * @param {string} [options.text] What to search for.
   */
  async open(win, options) {
    let { newTab, restrict, alias, list, text = "" } = options;
    let searchEngine = alias && (await getEngine(win, alias));
    if (alias && !searchEngine) {
      return;
    }
    let { gBrowser, gURLBar } = win;
    let session = { options, picks: new Map() };
    if (newTab) {
      let opener = gBrowser.selectedTab;
      win.BrowserCommands.openTab();
      session.tab = gBrowser.selectedTab;
      session.opener = opener;
    }
    if (list) {
      restrict = LISTS[list].restrict;
      this._registerProvider();
    }
    this._startSession(win, session);
    if (searchEngine) {
      gURLBar.search(text, { searchEngine, searchModeEntry: "other" });
    } else if (restrict) {
      let token = lazy.UrlbarShared.RESTRICT_TOKENS[restrict];
      gURLBar.search(`${token} ${text}`, { searchModeEntry: "other" });
    } else if (!newTab) {
      win.openLocation();
    }
  },

  _registerProvider() {
    if (!this._provider) {
      this._provider = new ProviderSurfingkeys();
      lazy.ProvidersManager.getInstanceForSap("urlbar").registerProvider(
        this._provider
      );
    }
  },

  _startSession(win, session) {
    let { inputField } = win.gURLBar;
    win.gURLBar.focus();
    gSessions.set(win, session);
    if (this._provider) {
      this._provider.lastSession = session;
    }
    inputField.addEventListener(
      "blur",
      () => {
        if (gSessions.get(win) == session) {
          gSessions.delete(win);
        }
      },
      { once: true }
    );
  },

  // Closes the URL bar, and the tab that was opened for it if it is still empty.
  _cancel(win) {
    let { gBrowser, gURLBar } = win;
    let { tab, opener } = gSessions.get(win) ?? {};
    gURLBar.view.close();
    gURLBar.handleRevert();
    if (
      tab?.selected &&
      !tab.hasAttribute("busy") &&
      !gBrowser.canGoBack &&
      win.isInitialPage(gBrowser.currentURI)
    ) {
      if (opener?.isConnected && !opener.closing) {
        gBrowser.selectedTab = opener;
      }
      gBrowser.removeTab(tab);
    }
    gBrowser.selectedBrowser.focus();
  },

  async runPick(win, session, pick) {
    win.gBrowser.selectedBrowser.focus();
    let next = await pick();
    if (next?.list) {
      let { tab, opener } = session;
      await this.open(win, next);
      Object.assign(gSessions.get(win) ?? {}, { tab, opener });
    }
  },

  /**
   * Runs the user's own keys for the open results of the URL bar.
   *
   * @param {Window} win
   * @param {string} key A key from keyFromEvent.
   * @param {object} config From sanitizeConfig.
   * @param {KeyboardEvent} event
   * @returns {boolean} Whether the key was used.
   */
  handleKey(win, key, config, event) {
    let { escapeKeys, urlbarKeys } = config;
    let { gURLBar } = win;
    let session = gSessions.get(win);
    if (escapeKeys.includes(key) && (key != "<Esc>" || session)) {
      this._cancel(win);
      return true;
    }
    // In a search mode, the URL bar selects nothing by itself.
    if (
      key == "<Enter>" &&
      (session?.options.list || session?.options.restrict) &&
      gURLBar.view.isOpen &&
      !gURLBar.view.selectedElement
    ) {
      // The rows can still be those of an earlier text.
      gURLBar.lastQueryContextPromise.then(() => {
        if (gURLBar.view.isOpen) {
          if (!gURLBar.view.selectedElement) {
            gURLBar.view.selectBy(1);
          }
          gURLBar.handleCommand(event);
        }
      }, console.error);
      return true;
    }
    let action = Object.hasOwn(urlbarKeys, key) ? urlbarKeys[key] : null;
    if ((action ?? key) == EDIT_KEY) {
      this._openEditor(win).catch(console.error);
      return true;
    }
    if (!action || !gURLBar.view.isOpen) {
      return false;
    }
    KEY_ACTIONS[action]?.(gURLBar);
    return Object.hasOwn(KEY_ACTIONS, action);
  },

  // Edits the text of the URL bar with Vim keys, in a page of the add-on. The page is
  // in a panel of the browser, so that web pages never get the text.
  async _openEditor(win) {
    let { extension } = WebExtensionPolicy.getByID(ADDON_ID) ?? {};
    if (!extension || this._editor) {
      return;
    }
    let { gURLBar } = win;
    let popup = new lazy.PanelPopup(
      extension,
      win.document,
      extension.baseURI.resolve("native-pages/urlbar-editor.html"),
      false
    );
    let editor = {
      popup,
      win,
      text: gURLBar.untrimmedValue,
      searchMode: gURLBar.searchMode,
      session: gSessions.get(win),
    };
    this._editor = editor;
    // Leaves Escape to the editor.
    popup.panel.setAttribute("ignorekeys", "true");
    popup.panel.addEventListener("popuphidden", () => {
      if (this._editor == editor) {
        this._editor = null;
      }
    });
    await popup.contentReady;
    if (popup.destroyed) {
      this._editor = null;
      return;
    }
    gURLBar.view.close();
    // The page has asked for the focus before it could get any.
    popup.panel.addEventListener("popupshown", () => popup.browser.focus(), {
      once: true,
    });
    popup.panel.openPopup(gURLBar, "bottomleft topleft");
  },

  get editedText() {
    return this._editor?.text ?? "";
  },

  /**
   * Closes the editor and continues in the URL bar.
   *
   * @param {string} [text] The old text is kept without one.
   */
  finishEditing(text) {
    if (!this._editor) {
      return;
    }
    let { popup, searchMode, session, text: oldText, win } = this._editor;
    this._editor = null;
    popup.closePopup();
    if (session) {
      this._startSession(win, session);
    }
    if (searchMode) {
      win.gURLBar.searchMode = searchMode;
    }
    win.gURLBar.search(text ?? oldText);
  },
};
