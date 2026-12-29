/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const ADDON_ID = "surfingkeys@builtin";

// Copies of Surfingkeys that a user can install: the one on
// addons.mozilla.org and an upstream development build.
export const EXTERNAL_ADDON_IDS = [
  "{a8332c60-5b6d-41ee-bfc8-e9bb331d34ad}",
  "surfingkeys@github.com",
];

// Set by the add-on's content script in its own global, see
// patches/0001-connect-to-the-native-layer.patch.
export const CLAIM_VARIABLE = "surfingkeysHandlesKeys";

export const CONFIG_SHARED_DATA = "Surfingkeys:Config";

const MAX_COUNT = 99;
const MAX_REMAPS = 1000;
const MAX_SITES = 200;
const MAX_KEYS_LENGTH = 64;
const MAX_PATTERN_LENGTH = 1000;

// Leaves a key sequence, link hints or a text field.
const ESCAPE = "escape";

const DEFAULT_OPTIONS = Object.freeze({
  digitForRepeat: true,
  hintCharacters: "asdfgqwertzxcvb",
  scrollStepSize: 70,
  smoothScroll: true,
});

// Scrolling, by lines or by pages.
export const SCROLL_COMMANDS = Object.freeze({
  scrollDown: { lines: 1 },
  scrollUp: { lines: -1 },
  scrollLeft: { lines: -0.5, isHorizontal: true },
  scrollRight: { lines: 0.5, isHorizontal: true },
  scrollHalfPageDown: { pages: 0.5 },
  scrollHalfPageUp: { pages: -0.5 },
  scrollPageDown: { pages: 1 },
  scrollPageUp: { pages: -1 },
  scrollTop: { pages: -Infinity },
  scrollBottom: { pages: Infinity },
  scrollLeftmost: { pages: -Infinity, isHorizontal: true },
  scrollRightmost: { pages: Infinity, isHorizontal: true },
});

// Link hints, and where a link opens.
export const HINT_COMMANDS = Object.freeze({
  hintCurrentTab: "current",
  hintNewTab: "foreground",
  hintBackgroundTab: "background",
});

export const WINDOW_COMMANDS = new Set([
  "previousTab",
  "nextTab",
  "firstTab",
  "lastTab",
  "closeTab",
  "restoreTab",
  "newTab",
  "reload",
  "goBack",
  "goForward",
  "copyURL",
  "pickTab",
  "openURL",
  "openURLInNewTab",
  "openCommands",
  "searchBookmarks",
  "searchBookmarksInNewTab",
  "searchHistory",
  "searchHistoryInNewTab",
  "searchClosedTabs",
  "searchClosedTabsInNewTab",
  "duplicateTab",
  "duplicateTabInBackground",
  "moveTabLeft",
  "moveTabRight",
  "moveTabToNewWindow",
  "closeTabToLeft",
  "closeTabToRight",
  "closeTabsToLeft",
  "closeTabsToRight",
  "closeOtherTabs",
  "togglePin",
  "toggleMute",
  "lastUsedTab",
  "zoomIn",
  "zoomOut",
  "zoomReset",
  "find",
  "findNext",
  "findPrevious",
  "goUp",
  "goToRoot",
  "viewSource",
  "copyTitle",
  "copyHost",
  "copyAllURLs",
  "openPrivateWindow",
  "openSettings",
]);

// These take the alias of a search engine after a colon.
export const SEARCH_COMMANDS = new Set(["searchWith", "searchWithInNewTab"]);

const ALIAS = /^[!-~]{1,16}$/;

// The search aliases from default.js in Surfingkeys.
export const DEFAULT_ENGINES = Object.freeze({
  g: { name: "google", url: "https://www.google.com/search?q=" },
  d: { name: "duckduckgo", url: "https://duckduckgo.com/?q=" },
  b: { name: "baidu", url: "https://www.baidu.com/s?wd=" },
  e: { name: "wikipedia", url: "https://en.wikipedia.org/wiki/" },
  w: { name: "bing", url: "https://www.bing.com/search?q=" },
  s: { name: "stackoverflow", url: "https://stackoverflow.com/search?q=" },
  h: { name: "github", url: "https://github.com/search?q=" },
  y: {
    name: "youtube",
    url: "https://www.youtube.com/results?search_query=",
  },
});

// The defaults from default.js and normal.js in Surfingkeys.
export const DEFAULT_KEYMAP = Object.freeze({
  j: "scrollDown",
  k: "scrollUp",
  h: "scrollLeft",
  l: "scrollRight",
  d: "scrollHalfPageDown",
  e: "scrollHalfPageUp",
  u: "scrollHalfPageUp",
  P: "scrollPageDown",
  U: "scrollPageUp",
  gg: "scrollTop",
  G: "scrollBottom",
  f: "hintCurrentTab",
  af: "hintNewTab",
  gf: "hintBackgroundTab",
  C: "hintBackgroundTab",
  E: "previousTab",
  R: "nextTab",
  g0: "firstTab",
  g$: "lastTab",
  x: "closeTab",
  X: "restoreTab",
  on: "newTab",
  r: "reload",
  S: "goBack",
  D: "goForward",
  yy: "copyURL",
  T: "pickTab",
  go: "openURL",
  t: "openURLInNewTab",
  0: "scrollLeftmost",
  $: "scrollRightmost",
  b: "searchBookmarksInNewTab",
  oh: "searchHistoryInNewTab",
  ox: "searchClosedTabsInNewTab",
  og: "searchWithInNewTab:g",
  od: "searchWithInNewTab:d",
  ob: "searchWithInNewTab:b",
  oe: "searchWithInNewTab:e",
  ow: "searchWithInNewTab:w",
  os: "searchWithInNewTab:s",
  oy: "searchWithInNewTab:y",
  ":": "openCommands",
  yt: "duplicateTab",
  yT: "duplicateTabInBackground",
  "<<": "moveTabLeft",
  ">>": "moveTabRight",
  W: "moveTabToNewWindow",
  gxt: "closeTabToLeft",
  gxT: "closeTabToRight",
  gx0: "closeTabsToLeft",
  gx$: "closeTabsToRight",
  gxx: "closeOtherTabs",
  "<Alt-p>": "togglePin",
  "<Alt-m>": "toggleMute",
  "<Ctrl-6>": "lastUsedTab",
  zi: "zoomIn",
  zo: "zoomOut",
  zr: "zoomReset",
  "/": "find",
  n: "findNext",
  N: "findPrevious",
  gu: "goUp",
  gU: "goToRoot",
  gs: "viewSource",
  yl: "copyTitle",
  yh: "copyHost",
  yY: "copyAllURLs",
  oi: "openPrivateWindow",
  ";e": "openSettings",
});

export function isCommand(name) {
  if (typeof name != "string") {
    return false;
  }
  return (
    Object.hasOwn(SCROLL_COMMANDS, name) ||
    Object.hasOwn(HINT_COMMANDS, name) ||
    WINDOW_COMMANDS.has(name) ||
    isSearchCommand(name)
  );
}

function isSearchCommand(name) {
  let [command, alias] = splitCommand(name);
  return SEARCH_COMMANDS.has(command) && ALIAS.test(alias);
}

export function splitCommand(name) {
  let index = name.indexOf(":");
  return index == -1
    ? [name, ""]
    : [name.slice(0, index), name.slice(index + 1)];
}

export function clampCount(count) {
  return Number.isInteger(count) ? Math.min(Math.max(count, 1), MAX_COUNT) : 1;
}

const TOKENS =
  /<(?:Ctrl-)?(?:Alt-)?(?:Meta-)?(?:Shift-)?(?:[^<>]+|[<>])>|[^]/gu;

function tokenize(keys) {
  return keys.match(TOKENS) ?? [];
}

const isKeys = value =>
  typeof value == "string" && !!value && value.length <= MAX_KEYS_LENGTH;

function sanitizeSite(site) {
  let { pattern, flags, keys, source, only } = site ?? {};
  if (
    typeof pattern != "string" ||
    pattern.length > MAX_PATTERN_LENGTH ||
    typeof flags != "string"
  ) {
    return null;
  }
  flags = flags.replace(/[gy]/g, "");
  try {
    new RegExp(pattern, flags);
  } catch {
    return null;
  }
  if (Array.isArray(only)) {
    return { pattern, flags, only: only.filter(isKeys).slice(0, MAX_REMAPS) };
  }
  return isKeys(keys)
    ? { pattern, flags, keys, source: isKeys(source) ? source : null }
    : null;
}

/**
 * Checks a configuration that the add-on has derived from the user's settings.
 * Everything in it is plain data:
 *
 * - remaps: for each changed key, what it now stands for. That is a default key,
 *   a command name after a colon, or null for nothing that is built in.
 * - escapeKeys: the keys that work like Escape.
 * - sites: remaps for documents whose URL matches a pattern.
 * - options: see DEFAULT_OPTIONS.
 * - engines: search aliases that differ from DEFAULT_ENGINES.
 * - urlbarKeys: keys for the results of the URL bar, and the key of the omnibar
 *   in Surfingkeys that each stands for.
 * - vimMap: arguments for the map function of the Vim editor.
 *
 * @param {object} config
 * @returns {object} A copy with only the usable parts.
 */
export function sanitizeConfig(config) {
  let { remaps, escapeKeys, sites, options, engines, urlbarKeys, vimMap } =
    config ?? {};
  let result = {
    remaps: {},
    escapeKeys: ["<Esc>"],
    sites: [],
    options: { ...DEFAULT_OPTIONS },
    engines: {},
    urlbarKeys: {},
    vimMap: [],
  };
  for (let [alias, engine] of Object.entries(engines ?? {}).slice(0, 100)) {
    let { name, url } = engine ?? {};
    if (
      ALIAS.test(alias) &&
      isKeys(name) &&
      typeof url == "string" &&
      url.length <= MAX_PATTERN_LENGTH &&
      /^https?:$/.test(URL.parse(url)?.protocol)
    ) {
      result.engines[alias] = { name, url };
    }
  }
  for (let [key, source] of Object.entries(urlbarKeys ?? {}).slice(0, 100)) {
    if (isKeys(key) && isKeys(source)) {
      result.urlbarKeys[key] = source;
    }
  }
  if (Array.isArray(vimMap)) {
    result.vimMap = vimMap
      .filter(mapping => Array.isArray(mapping) && mapping.every(isKeys))
      .map(mapping => mapping.slice(0, 3))
      .slice(0, 200);
  }
  if (remaps && typeof remaps == "object") {
    let entries = Object.entries(remaps)
      .filter(
        ([keys, source]) => isKeys(keys) && (source === null || isKeys(source))
      )
      .sort(([a], [b]) => (a < b ? -1 : 1));
    if (entries.length <= MAX_REMAPS) {
      result.remaps = Object.fromEntries(entries);
    }
  }
  if (Array.isArray(escapeKeys)) {
    result.escapeKeys = escapeKeys.filter(isKeys).slice(0, 20);
  }
  if (Array.isArray(sites)) {
    result.sites = sites.slice(0, MAX_SITES).map(sanitizeSite).filter(Boolean);
  }
  let { digitForRepeat, hintCharacters, scrollStepSize, smoothScroll } =
    options ?? {};
  if (typeof digitForRepeat == "boolean") {
    result.options.digitForRepeat = digitForRepeat;
  }
  if (typeof smoothScroll == "boolean") {
    result.options.smoothScroll = smoothScroll;
  }
  if (scrollStepSize >= 1 && scrollStepSize <= 5000) {
    result.options.scrollStepSize = Number(scrollStepSize);
  }
  if (typeof hintCharacters == "string") {
    let characters = [...new Set(hintCharacters.toLowerCase())].join("");
    if (/^\S{2,64}$/.test(characters)) {
      result.options.hintCharacters = characters;
    }
  }
  return result;
}

function resolveSource(source) {
  if (source?.startsWith(":") && isCommand(source.slice(1))) {
    return source.slice(1);
  }
  return Object.hasOwn(DEFAULT_KEYMAP, source) ? DEFAULT_KEYMAP[source] : null;
}

/**
 * Applies the user's changes to the default keymap.
 *
 * @param {object} config From sanitizeConfig.
 * @param {string} [url] The document that the keymap is for.
 * @returns {object} The command for each key.
 */
export function buildKeymap(config, url) {
  let keymap = { ...DEFAULT_KEYMAP };
  let remap = (keys, source) => {
    delete keymap[keys];
    let command = resolveSource(source);
    if (command) {
      keymap[keys] = command;
    }
  };
  for (let [keys, source] of Object.entries(config.remaps)) {
    remap(keys, source);
  }
  for (let { pattern, flags, keys, source, only } of config.sites) {
    if (!url || !new RegExp(pattern, flags).test(url)) {
      continue;
    }
    if (only) {
      keymap = Object.fromEntries(
        Object.entries(keymap).filter(([key]) => only.includes(key))
      );
    } else {
      remap(keys, source);
    }
  }
  for (let key of config.escapeKeys) {
    keymap[key] = ESCAPE;
  }
  return keymap;
}

const MODIFIER_KEYS = new Set([
  "Alt",
  "AltGraph",
  "CapsLock",
  "Control",
  "Fn",
  "FnLock",
  "Hyper",
  "Meta",
  "NumLock",
  "OS",
  "ScrollLock",
  "Shift",
  "Super",
  "Symbol",
  "SymbolLock",
]);

/**
 * Names a keydown event the way Surfingkeys does, for example "g", "<Esc>" or
 * "<Ctrl-6>".
 *
 * @param {KeyboardEvent} event
 * @returns {string} An empty string for modifiers and unidentified keys.
 */
export function keyFromEvent(event) {
  let { key } = event;
  if (MODIFIER_KEYS.has(key) || key == "Unidentified" || key == "Process") {
    return "";
  }
  if (key == "Escape") {
    key = "Esc";
  } else if (key == " ") {
    key = "Space";
  } else if (
    (key == "Dead" || key.charCodeAt(0) > 127) &&
    event.keyCode >= 48 &&
    event.keyCode <= 90
  ) {
    // Non-Latin layouts, and Alt combinations on macOS.
    key = String.fromCharCode(event.keyCode);
    key = event.shiftKey ? key : key.toLowerCase();
  }
  if (event.shiftKey && key.length > 1) {
    key = `Shift-${key}`;
  }
  if (event.metaKey) {
    key = `Meta-${key}`;
  }
  if (event.altKey) {
    key = `Alt-${key}`;
  }
  if (event.ctrlKey) {
    key = `Ctrl-${key}`;
  }
  return key.length > 1 ? `<${key}>` : key;
}

/**
 * Matches a stream of keys against a keymap.
 */
export class KeySequence {
  #count = "";
  #digits;
  #root = new Map();
  #node = this.#root;

  constructor(keymap, { digitForRepeat }) {
    this.#digits = digitForRepeat;
    for (let [keys, command] of Object.entries(keymap)) {
      let node = this.#root;
      for (let key of tokenize(keys)) {
        if (!node.has(key)) {
          node.set(key, new Map());
        }
        node = node.get(key);
      }
      node.command = command;
    }
  }

  get pending() {
    return this.#node != this.#root || !!this.#count;
  }

  isEscape(key) {
    return this.#root.get(key)?.command == ESCAPE;
  }

  reset() {
    this.#node = this.#root;
    this.#count = "";
  }

  /**
   * @param {string} key A key from keyFromEvent.
   * @returns {?object}
   *   Null if the key means nothing here. Otherwise the key has to be consumed,
   *   and the object has a command and a count once a mapping is complete.
   */
  feed(key) {
    if (this.isEscape(key)) {
      let { pending } = this;
      this.reset();
      return pending ? {} : null;
    }
    if (this.#node == this.#root && this.#digits) {
      if (/^[1-9]$/.test(key) || (this.#count && key == "0")) {
        this.#count = `${clampCount(parseInt(this.#count + key, 10))}`;
        return {};
      }
    }
    let node = this.#node.get(key);
    if (!node) {
      this.reset();
      return null;
    }
    if (!node.command) {
      this.#node = node;
      return {};
    }
    let count = clampCount(parseInt(this.#count, 10));
    this.reset();
    return { command: node.command, count };
  }
}
