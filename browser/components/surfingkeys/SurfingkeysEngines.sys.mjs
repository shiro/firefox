/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { readClipboard } from "moz-src:///browser/components/surfingkeys/SurfingkeysCommands.sys.mjs";
import { DEFAULT_ENGINES } from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { Surfingkeys } from "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  ConfigSearchEngine:
    "moz-src:///toolkit/components/search/ConfigSearchEngine.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
});

// The engines that were added here: the id and the address of each.
const ADDED_PREF = "browser.surfingkeys.engines";

const TERMS = "surfingkeysterms";

/**
 * A search alias from Surfingkeys. The addresses have {0} for the search terms, or
 * they are added to the end.
 *
 * @typedef {object} Alias
 * @property {string} name The name of the engine.
 * @property {string} url Where it searches.
 * @property {string} [suggestUrl] Where it gets suggestions.
 */

const addTerms = (url, terms) =>
  url.includes("{0}") ? url.replace("{0}", terms) : url + terms;

const getHost = url => URL.parse(url)?.hostname.replace(/^www\./, "");

const getAddress = engine => {
  let submission = engine.getSubmission(TERMS);
  return submission && !submission.postData ? submission.uri.spec : "";
};

// The engines that come with the browser add parameters of their own.
function isSameSearch(engine, url) {
  let [own, other] = [URL.parse(getAddress(engine)), URL.parse(url)];
  if (!own || !other) {
    return false;
  }
  if (!(engine instanceof lazy.ConfigSearchEngine)) {
    return own.href == other.href;
  }
  return (
    getHost(own.href) == getHost(other.href) &&
    own.pathname == other.pathname &&
    Array.from(other.searchParams).every(([name, value]) =>
      own.searchParams.getAll(name).includes(value)
    )
  );
}

async function findEngine({ url }, isDefault) {
  url = addTerms(url, TERMS);
  let engines = await lazy.SearchService.getVisibleEngines();
  return (
    engines.find(engine => isSameSearch(engine, url)) ??
    // The user has not chosen the address of a default alias.
    (isDefault
      ? engines.find(engine => getHost(getAddress(engine)) == getHost(url))
      : null) ??
    null
  );
}

function getAdded() {
  try {
    let added = JSON.parse(Services.prefs.getStringPref(ADDED_PREF, "[]"));
    return Array.isArray(added) ? added : [];
  } catch {
    return [];
  }
}

function setAdded(added) {
  if (added.length) {
    Services.prefs.setStringPref(ADDED_PREF, JSON.stringify(added));
  } else {
    Services.prefs.clearUserPref(ADDED_PREF);
  }
}

function getFreeName({ name, url }, key) {
  let candidates = [name, `${name} (${getHost(url)})`, `${name} (${key})`];
  return candidates.find(
    candidate => !lazy.SearchService.getEngineByName(candidate)
  );
}

async function add(key, alias) {
  let name = getFreeName(alias, key);
  if (!name) {
    throw new Error(`There is an engine for ${key} already`);
  }
  let engine = await lazy.SearchService.addUserEngine({
    name,
    url: addTerms(alias.url, "{searchTerms}"),
    suggestUrl: alias.suggestUrl && addTerms(alias.suggestUrl, "{searchTerms}"),
  });
  setAdded([...getAdded(), { id: engine.id, address: getAddress(engine) }]);
}

async function confirm(win, missing) {
  let lines = missing.map(([key, { name, url, suggestUrl }]) =>
    [
      `${key}   ${name}: ${url}`,
      suggestUrl && `      suggestions from ${suggestUrl}`,
    ]
      .filter(Boolean)
      .join("\n")
  );
  let result = await Services.prompt.asyncConfirm(
    win.gBrowser.selectedBrowser.browsingContext,
    Services.prompt.MODAL_TYPE_TAB,
    "Surfingkeys",
    [
      "Your Surfingkeys settings have search engines that Firefox doesn’t have yet. Add them? What you search for with one is sent to its address.",
      ...lines,
    ].join("\n\n")
  );
  return result.get("ok");
}

export const SurfingkeysEngines = {
  /**
   * @param {string} key What the user types for it.
   * @param {boolean} [withDefaults]
   *   Whether to include the aliases that Surfingkeys has by itself.
   * @returns {?Alias}
   */
  getAlias(key, withDefaults) {
    let { engines } = Surfingkeys.config;
    if (Object.hasOwn(engines, key)) {
      return engines[key];
    }
    return withDefaults && Object.hasOwn(DEFAULT_ENGINES, key)
      ? DEFAULT_ENGINES[key]
      : null;
  },

  /**
   * Finds the engine of the browser that searches at the address of an alias. If
   * there is none, all the engines that the settings have and the browser doesn't
   * are added, once the user has agreed to their addresses.
   *
   * @param {Window} win
   * @param {string} key
   * @returns {Promise<?SearchEngine>}
   */
  async getEngine(win, key) {
    let { engines } = Surfingkeys.config;
    let alias = this.getAlias(key, true);
    let isDefault = !Object.hasOwn(engines, key);
    let engine = await findEngine(alias, isDefault);
    if (engine) {
      return engine;
    }
    let missing = isDefault ? [[key, alias]] : [];
    for (let entry of Object.entries(engines)) {
      if (!(await findEngine(entry[1]))) {
        missing.push(entry);
      }
    }
    if (!(await confirm(win, missing))) {
      return null;
    }
    for (let entry of missing) {
      // Two aliases can have the same address.
      if (!(await findEngine(entry[1]))) {
        await add(...entry);
      }
    }
    return findEngine(alias);
  },

  /**
   * Opens the results for a text in a new tab.
   *
   * @param {Window} win
   * @param {string} key
   * @param {object} options
   * @param {string} [options.text] What is in the clipboard counts without one.
   * @param {boolean} [options.isOnSite] Whether to search on this site only.
   */
  async search(win, key, { text, isOnSite }) {
    text ||= readClipboard(win);
    let host = URL.parse(win.gBrowser.currentURI.spec)?.hostname;
    if (text && isOnSite && host) {
      text = `site:${host} ${text}`;
    }
    let engine = text && (await this.getEngine(win, key));
    let submission = engine?.getSubmission(text);
    if (submission) {
      win.openTrustedLinkIn(submission.uri.spec, "tab", {
        postData: submission.postData,
      });
    }
  },

  /**
   * Whether the browser itself does something with a word at the start.
   *
   * @param {string} word
   */
  async isKeyword(word) {
    return !!(
      (await lazy.SearchService.getEngineByAlias(word)) ||
      (await lazy.PlacesUtils.keywords.fetch(word))
    );
  },

  /**
   * Removes the engines that were added for aliases which the settings no longer
   * have. Those that the user has changed since or made the default stay.
   */
  async removeUnused() {
    let added = getAdded();
    if (!added.length) {
      return;
    }
    let addresses = Object.values({
      ...DEFAULT_ENGINES,
      ...Surfingkeys.config.engines,
    }).map(({ url }) => URL.parse(addTerms(url, TERMS))?.href);
    let kept = [];
    let defaults = [
      await lazy.SearchService.getDefault(),
      await lazy.SearchService.getDefaultPrivate(),
    ];
    for (let entry of added) {
      let engine = lazy.SearchService.getEngineById(entry.id);
      if (!engine || getAddress(engine) != entry.address) {
        continue;
      }
      if (addresses.includes(entry.address) || defaults.includes(engine)) {
        kept.push(entry);
      } else {
        await lazy.SearchService.removeEngine(
          engine,
          lazy.SearchService.CHANGE_REASON.UNKNOWN
        );
      }
    }
    setAdded(kept);
  },
};
