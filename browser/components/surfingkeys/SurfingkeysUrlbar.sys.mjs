/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { UrlbarProvider } from "moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  SessionStore:
    "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  ProvidersManager:
    "moz-src:///browser/components/urlbar/UrlbarProvidersManager.sys.mjs",
  UrlbarResult: "chrome://browser/content/urlbar/UrlbarResult.mjs",
  UrlbarShared: "chrome://browser/content/urlbar/UrlbarShared.mjs",
});

const MAX_CLOSED_TABS = 25;

// The windows whose URL bar lists closed tabs until it loses the focus.
const gClosedTabsWindows = new WeakSet();

/**
 *
 */
class ProviderClosedTabs extends UrlbarProvider {
  get type() {
    return lazy.UrlbarShared.PROVIDER_TYPE.PROFILE;
  }

  async isActive(queryContext, controller) {
    return (
      queryContext.sapName == "urlbar" &&
      gClosedTabsWindows.has(controller.browserWindow)
    );
  }

  // Above every other provider, so that nothing else is listed.
  getPriority() {
    return 1000;
  }

  async startQuery(queryContext, addCallback, controller) {
    let seen = new Set();
    let tabs = lazy.SessionStore.getClosedTabData(controller.browserWindow);
    for (let { title, image, state } of tabs) {
      let { url } = state.entries.at(state.index - 1) ?? {};
      if (!url || seen.has(url)) {
        continue;
      }
      let text = `${title} ${url}`.toLowerCase();
      if (
        !queryContext.tokens.every(token => text.includes(token.lowerCaseValue))
      ) {
        continue;
      }
      let result = new lazy.UrlbarResult({
        type: lazy.UrlbarShared.RESULT_TYPE.URL,
        source: lazy.UrlbarShared.RESULT_SOURCE.HISTORY,
        payload: {
          url,
          title,
          icon: image || lazy.UrlbarShared.getIconForUrl(url),
        },
      });
      addCallback(this, result);
      seen.add(url);
      if (seen.size == MAX_CLOSED_TABS) {
        break;
      }
    }
  }
}

const getHost = url => URL.parse(url)?.hostname.replace(/^www\./, "");

/**
 * Finds the search engine of the browser for a Surfingkeys search alias. An
 * engine that the browser doesn't have is added to the user's own ones.
 *
 * @param {{name: string, url: string}} alias
 *   The URL has {0} for the search terms, or they are added to the end.
 */
async function getEngine({ name, url }) {
  if (!url.includes("{0}")) {
    url += "{0}";
  }
  let host = getHost(url.replace("{0}", ""));
  let engines = await lazy.SearchService.getVisibleEngines();
  let engine = engines.find(
    ({ name: engineName }) => engineName.toLowerCase() == name.toLowerCase()
  );
  engine ??= engines.find(
    other => getHost(other.getSubmission("x")?.uri.spec) == host
  );
  return (
    engine ??
    lazy.SearchService.addUserEngine({
      name,
      url: url.replace("{0}", "{searchTerms}"),
    })
  );
}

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
  _isRegistered: false,

  /**
   * Opens the URL bar.
   *
   * @param {Window} win
   * @param {object} options
   * @param {boolean} [options.newTab] Whether to open a new tab first.
   * @param {string} [options.restrict] A name from RESTRICT_TOKENS.
   * @param {{name: string, url: string}} [options.alias]
   *   A search alias from Surfingkeys.
   * @param {boolean} [options.closedTabs]
   */
  async open(win, { newTab, restrict, alias, closedTabs }) {
    let searchEngine = alias && (await getEngine(alias));
    if (newTab) {
      win.BrowserCommands.openTab();
    }
    let { gURLBar } = win;
    if (closedTabs) {
      this._listClosedTabs(win);
    }
    if (searchEngine) {
      gURLBar.search("", { searchEngine, searchModeEntry: "other" });
    } else if (restrict) {
      gURLBar.search(`${lazy.UrlbarShared.RESTRICT_TOKENS[restrict]} `, {
        searchModeEntry: "other",
      });
    } else if (!newTab) {
      win.openLocation();
    }
  },

  _listClosedTabs(win) {
    if (!this._isRegistered) {
      this._isRegistered = true;
      lazy.ProvidersManager.getInstanceForSap("urlbar").registerProvider(
        new ProviderClosedTabs()
      );
    }
    let { inputField } = win.gURLBar;
    win.gURLBar.focus();
    gClosedTabsWindows.add(win);
    inputField.addEventListener("blur", () => gClosedTabsWindows.delete(win), {
      once: true,
    });
  },

  /**
   * Runs the user's own keys for the open results of the URL bar.
   *
   * @param {Window} win
   * @param {string} key A key from keyFromEvent.
   * @param {object} config From sanitizeConfig.
   * @returns {boolean} Whether the key was used.
   */
  handleKey(win, key, config) {
    let { escapeKeys, urlbarKeys } = config;
    let { gURLBar } = win;
    if (key != "<Esc>" && escapeKeys.includes(key)) {
      gURLBar.view.close();
      gURLBar.handleRevert();
      win.gBrowser.selectedBrowser.focus();
      return true;
    }
    let action = Object.hasOwn(urlbarKeys, key) && urlbarKeys[key];
    if (!action || !gURLBar.view.isOpen) {
      return false;
    }
    KEY_ACTIONS[action]?.(gURLBar);
    return Object.hasOwn(KEY_ACTIONS, action);
  },
};
