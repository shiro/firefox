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

// Set there in return: a function that runs commands in SurfingkeysChild.
export const RUN_VARIABLE = "surfingkeysRun";

// The same for hints on what the add-on or the user's settings have found.
export const HINT_VARIABLE = "surfingkeysHint";

// The same for SurfingkeysMotions, with the name of the method first.
export const MOTIONS_VARIABLE = "surfingkeysMotions";

// A function there that shows a text over the page, see showNotice.
export const NOTIFY_VARIABLE = "surfingkeysNotify";

// Set there by the content script, which else takes the focus away from a field
// that it has not focused itself.
export const ALLOW_FOCUS_VARIABLE = "surfingkeysAllowFocus";

export const CONFIG_SHARED_DATA = "Surfingkeys:Config";

// The ids of the tabs whose scroll keys are for an area of the browser.
export const SCROLL_SHARED_DATA = "Surfingkeys:Scroll";

const MAX_COUNT = 100;
const MAX_REMAPS = 1000;
const MAX_SITES = 200;
const MAX_KEYS_LENGTH = 64;
const MAX_PATTERN_LENGTH = 1000;
const MAX_URL_LENGTH = 2000;
const MAX_HELP_ROWS = 1000;
const MAX_DESCRIPTION_LENGTH = 200;

// Leaves a key sequence, link hints or a text field.
const ESCAPE = "escape";

const DEFAULT_OPTIONS = Object.freeze({
  digitForRepeat: true,
  hintCharacters: "asdfgqwertzxcvb",
  hintShiftNonActive: false,
  scrollFriction: 0,
  scrollStepSize: 70,
  smoothScroll: true,
  caseSensitive: false,
  smartCase: true,
  modeAfterYank: "",
  // From runtime.js in Surfingkeys.
  previousPage:
    "(\\b(prev|previous)\\b)|上页|上一页|前页|上頁|上一頁|前頁|<<|«",
  nextPage: "(\\b(next)\\b)|下页|下一页|后页|下頁|下一頁|後頁|>>|»",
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
  scrollToPercentage: { isRatio: true },
});

// Other commands that the focused document runs itself.
export const PAGE_COMMANDS = new Set([
  "nextScrollArea",
  "resetScrollArea",
  "focusInput",
  "nextPage",
  "previousPage",
  "passThrough",
  "passThroughOnce",
  "restoreVisual",
  "searchWord",
]);

// Link hints: what happens to the element, and which elements get one.
export const HINT_COMMANDS = Object.freeze({
  hintCurrentTab: { action: "current" },
  hintNewTab: { action: "foreground" },
  hintBackgroundTab: { action: "background" },
  hintMultiple: { action: "background", filter: "links", isMultiple: true },
  hintImagesAndButtons: { action: "current", filter: "imagesAndButtons" },
  hintTextFields: { action: "current", filter: "textFields" },
  hintCopyLink: { action: "copy", filter: "links" },
  hintHover: { action: "hover" },
  copyLinks: { action: "copy", filter: "links", isMultiple: true },
  copyTexts: { action: "copyText", filter: "words", isMultiple: true },
  copyColumn: { action: "copyColumn", filter: "columns" },
  hintScrollArea: { action: "scrollArea", filter: "scrollAreas" },
  visualMode: { action: "caret", filter: "words" },
  visualModeAndSelect: { action: "select", filter: "words" },
  copyText: { action: "copyText", filter: "words" },
  inspectElement: { action: "inspect", filter: "elements" },
});

// The same for what the add-on names, see HINT_VARIABLE. These have no name for
// the user.
export const GIVEN_HINTS = Object.freeze({ action: "given", filter: "given" });
export const GIVEN_HINTS_COMMAND = "hintGiven";
export const GIVEN_MULTIPLE_HINTS_COMMAND = "hintGivenMultiple";

/**
 * @param {string} command
 * @returns {?object} As in HINT_COMMANDS.
 */
export function getHintOptions(command) {
  switch (command) {
    case GIVEN_HINTS_COMMAND:
      return GIVEN_HINTS;
    case GIVEN_MULTIPLE_HINTS_COMMAND:
      return { ...GIVEN_HINTS, isMultiple: true };
  }
  return Object.hasOwn(HINT_COMMANDS, command) ? HINT_COMMANDS[command] : null;
}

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
  "toggleDevTools",
  "hintBrowser",
  "hintBrowserScrollArea",
  "resetBrowserScrollArea",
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
  "tabHistoryBack",
  "tabHistoryForward",
  "firstActivatedTab",
  "lastActivatedTab",
  "playingTab",
  "closePlayingTab",
  "moveTabToWindow",
  "closeMatchingTabs",
  "gatherMatchingTabs",
  "gatherAllTabs",
  "groupTab",
  "groupTabsByDomain",
  "removeQuery",
  "removeHash",
  "openClipboard",
  "screenshot",
  "browseBookmarks",
  "addBookmark",
  "removeBookmark",
  "searchTabHistory",
  "searchMarks",
  "addMark",
  "jumpToMark",
  "jumpToMarkInNewTab",
  "openSession",
  "showHelp",
  "nextFrame",
  "topFrame",
  "repeat",
  "copyDownloads",
  "openLinkInContainer",
  "openAboutPages",
  "openAddons",
  "openBookmarks",
  "openDownloads",
  "openHistory",
  "openNetworking",
  "translateText",
  "quit",
]);

/*
 * What the add-on does itself when it handles a page, for its default keys. The
 * other commands run here on every page, so that they are the same everywhere.
 * These differ: they can do more with a content script, follow a setting that
 * only the background page knows, or open the URL bar only if the user doesn't prefer the omnibar.
 */
const ADDON_COMMANDS = new Set([
  "closeTab",
  "visualMode",
  "visualModeAndSelect",
  "restoreVisual",
  "searchWord",
  "repeat",
  "translateText",
  "focusInput",
  "nextPage",
  "previousPage",
  "passThrough",
  "passThroughOnce",
  "find",
  "findNext",
  "findPrevious",
  "openClipboard",
  "screenshot",
  "openSettings",
  "showHelp",
  "quit",
  "pickTab",
  "openURL",
  "openURLInNewTab",
  "openCommands",
  "openSession",
  "searchBookmarks",
  "searchBookmarksInNewTab",
  "searchHistory",
  "searchHistoryInNewTab",
  "searchClosedTabs",
  "searchClosedTabsInNewTab",
  "searchTabHistory",
  "searchMarks",
  "browseBookmarks",
  "addBookmark",
  "moveTabToWindow",
  "closeMatchingTabs",
  "gatherMatchingTabs",
]);

export function isAddonCommand(name) {
  return ADDON_COMMANDS.has(name) || isSearchCommand(name);
}

// These take one more key.
export const KEY_ARGUMENT_COMMANDS = new Set([
  "addMark",
  "jumpToMark",
  "jumpToMarkInNewTab",
  "markNode",
  "jumpToNodeMark",
]);

// These take the alias of a search engine after a colon. The last three are for
// the selected text or the clipboard.
export const SEARCH_COMMANDS = new Set([
  "searchWith",
  "searchWithInNewTab",
  "searchText",
  "searchTextOnSite",
  "editSearchText",
]);

export function takesText(name) {
  return name == "translateText" || /^(edit)?searchText/i.test(name);
}

// The document keeps the next keys for these until the parent takes them.
export const PROMPT_COMMANDS = new Set([
  "find",
  "hintBrowser",
  "hintBrowserScrollArea",
]);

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
  ";f": "hintBrowser",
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
  W: "moveTabToWindow",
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
  v: "visualMode",
  zv: "visualModeAndSelect",
  V: "restoreVisual",
  "*": "searchWord",
  yv: "copyText",
  ymv: "copyTexts",
  yma: "copyLinks",
  yc: "copyColumn",
  yd: "copyDownloads",
  ".": "repeat",
  ";cl": "openLinkInContainer",
  ga: "openAboutPages",
  gb: "openBookmarks",
  gd: "openDownloads",
  ge: "openAddons",
  gh: "openHistory",
  gn: "openNetworking",
  ";t": "translateText",
  ";i": "inspectElement",
  ";I": "toggleDevTools",
  ...Object.fromEntries(
    Object.keys(DEFAULT_ENGINES).flatMap(alias => [
      [`s${alias}`, `searchText:${alias}`],
      [`so${alias}`, `searchTextOnSite:${alias}`],
      [`s${alias.toUpperCase()}`, `editSearchText:${alias}`],
    ])
  ),
  gu: "goUp",
  gU: "goToRoot",
  gs: "viewSource",
  yl: "copyTitle",
  yh: "copyHost",
  yY: "copyAllURLs",
  oi: "openPrivateWindow",
  ";e": "openSettings",
  "%": "scrollToPercentage",
  sf: "hintScrollArea",
  // In place of the search with this alias.
  ss: "resetScrollArea",
  ";sf": "hintBrowserScrollArea",
  ";ss": "resetBrowserScrollArea",
  w: "nextFrame",
  ";w": "topFrame",
  gi: "focusInput",
  "[[": "previousPage",
  "]]": "nextPage",
  "<Alt-i>": "passThrough",
  p: "passThroughOnce",
  q: "hintImagesAndButtons",
  i: "hintTextFields",
  ya: "hintCopyLink",
  cf: "hintMultiple",
  "<Ctrl-h>": "hintHover",
  B: "tabHistoryBack",
  F: "tabHistoryForward",
  gT: "firstActivatedTab",
  gt: "lastActivatedTab",
  gp: "playingTab",
  gxp: "closePlayingTab",
  ";x": "closeMatchingTabs",
  ";gt": "gatherMatchingTabs",
  ";gw": "gatherAllTabs",
  ";G": "groupTab",
  "g?": "removeQuery",
  "g#": "removeHash",
  cc: "openClipboard",
  yg: "screenshot",
  ";b": "browseBookmarks",
  ab: "addBookmark",
  ";db": "removeBookmark",
  H: "searchTabHistory",
  om: "searchMarks",
  m: "addMark",
  "'": "jumpToMark",
  "<Ctrl-'>": "jumpToMarkInNewTab",
  "?": "showHelp",
  ZQ: "quit",
});

// What the keys of visual mode do, see SurfingkeysVisual and SurfingkeysMotions.
export const VISUAL_KEYS = Object.freeze({
  h: "Left",
  l: "Right",
  j: "Down",
  k: "Up",
  w: "Forward a word",
  e: "To the end of a word",
  b: "Back a word",
  ge: "Back to the end of a word",
  W: "Forward a word between blanks",
  E: "To the end of a word between blanks",
  B: "Back a word between blanks",
  gE: "Back to the end of a word between blanks",
  0: "Start of the line",
  "^": "First character of the line",
  $: "End of the line",
  g_: "Last character of the line",
  "|": "To a column of the line, with a count",
  "+": "First character of the next line",
  "-": "First character of the previous line",
  _: "First character of the line, or of one below with a count",
  "(": "Back a sentence",
  ")": "Forward a sentence",
  "{": "Start of the paragraph",
  "}": "End of the paragraph",
  gg: "Start of the page",
  G: "Last line of the page",
  H: "Top of the window",
  M: "Middle of the window",
  L: "Bottom of the window",
  "<Ctrl-u>": "Up half a window",
  "<Ctrl-d>": "Down half a window",
  "<Ctrl-b>": "Up a window",
  "<Ctrl-f>": "Down a window",
  f: "Forward to a character",
  F: "Back to a character",
  t: "Forward to before a character",
  T: "Back to after a character",
  ";": "Repeat the last f, F, t or T",
  ",": "Repeat the last f, F, t or T the other way",
  "%": "To the matching bracket",
  V: "Select lines",
  gv: "Select what was selected last",
  o: "Go to the other end of the selection",
  O: "Go to the other end of the selection",
  i: "Select inside: w W s p q \" ' ` ( [ { < b B t",
  a: "Select with what is around: w W s p q \" ' ` ( [ { < b B t",
  p: "Select the element around it",
  y: "Copy the selection, or what a motion or i and a lead over",
  Y: "Copy lines",
  "*": "Next place with the word at the caret",
  "#": "Previous place with the word at the caret",
  zt: "Scroll the caret to the top",
  zz: "Scroll the caret to the center",
  zb: "Scroll the caret to the bottom",
  gj: "Down",
  gk: "Up",
  g0: "Start of the line",
  "g^": "First character of the line",
  g$: "End of the line",
  "<ArrowLeft>": "Left",
  "<ArrowRight>": "Right",
  "<ArrowDown>": "Down",
  "<ArrowUp>": "Up",
  "<Home>": "Start of the line",
  "<End>": "End of the line",
  "<PageUp>": "Up a window",
  "<PageDown>": "Down a window",
  "<Enter>": "Click what is at the caret",
  "<Shift-Enter>": "Open what is at the caret in a new tab",
});

export const DEVTOOLS_KEYS = Object.freeze({
  E: "previousTool",
  R: "nextTool",
  gT: "previousTool",
  gt: "nextTool",
  g0: "firstTool",
  g$: "lastTool",
  "<Ctrl-6>": "lastUsedTool",
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [`g${n}`, `openTool:${n}`])
  ),
  gi: "openTool:inspector",
  gc: "openTool:webconsole",
  gd: "openTool:jsdebugger",
  gn: "openTool:netmonitor",
  ge: "openTool:styleeditor",
  gs: "openTool:storage",
  gp: "openTool:performance",
  gm: "openTool:memory",
  ga: "openTool:accessibility",
  gA: "openTool:application",
  gD: "openTool:dom",
  "g,": "openTool:options",
  f: "hintControls",
  ":": "pickCommand",
  "<Ctrl-e>": "scrollLineDown",
  "<Ctrl-y>": "scrollLineUp",
  gq: "closeToolbox",
  ";I": "closeToolbox",
  "`": "toggleSplitConsole",
  r: "reloadPage",
  gR: "reloadPageWithoutCache",
  "?": "showKeys",
  e: "pickElement",
  ww: "focusNextPane",
  wt: "focusTree",
  wr: "focusRules",
  ws: "focusSidebar",
  wc: "focusConsole",
  wp: "focusPage",
  WH: "dock:left",
  WJ: "dock:bottom",
  WL: "dock:right",
  WO: "dock:window",
  WW: "dockAsBefore",
  ";r": "toggleRulers",
  ";m": "toggleMeasuring",
  ";R": "toggleResponsiveMode",
});

// Everywhere in the Inspector.
const INSPECTOR_KEYS = Object.freeze({
  "[[": "previousSidebarTab",
  "]]": "nextSidebarTab",
  tr: "sidebarTab:ruleview",
  tl: "sidebarTab:layoutview",
  tc: "sidebarTab:computedview",
  th: "sidebarTab:changesview",
  to: "sidebarTab:compatibilityview",
  tf: "sidebarTab:fontinspector",
  ta: "sidebarTab:animationinspector",
  t3: "toggleThreePanes",
  tt: "toggleSidebar",
  ";h": "pseudoClass:hover",
  ";a": "pseudoClass:active",
  ";f": "pseudoClass:focus",
  ";v": "pseudoClass:focus-visible",
  ";w": "pseudoClass:focus-within",
  ";0": "clearPseudoClasses",
  ";c": "toggleClassPanel",
  ";l": "simulateLight",
  ";d": "simulateDark",
  ";p": "simulatePrint",
  ";e": "pickColor",
  ";g": "toggleGridOverlay",
  ";x": "toggleFlexboxOverlay",
  ";bs": "breakOn:subtree",
  ";ba": "breakOn:attribute",
  ";br": "breakOn:removal",
  ";u": "useInConsole",
  ";D": "showDOMProperties",
  ";A": "showAccessibilityProperties",
});

// In the Inspector, while the tree of the page has the focus.
export const DEVTOOLS_TREE_KEYS = Object.freeze({
  j: "nextNode",
  k: "previousNode",
  h: "collapseOrParent",
  l: "expandOrNext",
  J: "nextSibling",
  K: "previousSibling",
  "-": "parentNode",
  0: "firstSibling",
  "^": "firstSibling",
  $: "lastSibling",
  gg: "firstNode",
  G: "lastNode",
  gh: "headNode",
  gb: "bodyNode",
  "<Ctrl-d>": "halfPageDown",
  "<Ctrl-u>": "halfPageUp",
  "<Ctrl-f>": "pageDown",
  "<Ctrl-b>": "pageUp",
  H: "topNode",
  M: "middleNode",
  L: "bottomNode",
  zz: "nodeToCenter",
  zt: "nodeToTop",
  zb: "nodeToBottom",
  zs: "nodeToLeft",
  ze: "nodeToRight",
  zh: "scrollTreeLeft",
  zl: "scrollTreeRight",
  zH: "halfScreenLeft",
  zL: "halfScreenRight",
  za: "toggleNode",
  zo: "expandNode",
  zc: "collapseNode",
  zO: "expandAll",
  zC: "collapseAll",
  zM: "collapseTree",
  zR: "expandTree",
  B: "previousSelection",
  F: "nextSelection",
  "<Ctrl-o>": "previousSelection",
  "<Ctrl-i>": "nextSelection",
  m: "markNode",
  "'": "jumpToNodeMark",
  gf: "followNodeLink",
  gF: "openElementDefinition",
  "/": "searchTree",
  n: "nextResult",
  N: "previousResult",
  "*": "nextSimilarNode",
  "#": "previousSimilarNode",
  s: "scrollPageToNode",
  x: "toggleNodeVisibility",
  i: "editAttributes",
  a: "addAttribute",
  A: "addChildNode",
  cc: "editHTML",
  S: "editHTML",
  ct: "editTag",
  cii: "editAttributeValue:id",
  cai: "editAttribute:id",
  cik: "editAttributeValue:class",
  cak: "editAttribute:class",
  ck: "editAttribute:class",
  cis: "editAttributeValue:style",
  cas: "editAttribute:style",
  cs: "editAttribute:style",
  cia: "hintEditAttributeValue",
  caa: "hintEditAttribute",
  ciq: "hintEditAttributeValue",
  caq: "hintEditQuotedValue",
  da: "hintDeleteAttribute",
  o: "insertAfter",
  O: "insertBefore",
  dd: "deleteNode",
  D: "duplicateNode",
  p: "pasteAfter",
  P: "pasteBefore",
  "[p": "pasteFirstChild",
  "]p": "pasteLastChild",
  cp: "replaceOuterHTML",
  cP: "replaceInnerHTML",
  "<Alt-j>": "moveNodeDown",
  "<Alt-k>": "moveNodeUp",
  ">>": "moveNodeIn",
  "<<": "moveNodeOut",
  u: "undo",
  "<Ctrl-r>": "redo",
  ".": "repeatEdit",
  yy: "copyOuterHTML",
  Y: "copyOuterHTML",
  yi: "copyInnerHTML",
  yt: "copyNodeText",
  ys: "copySelector",
  yc: "copyCSSPath",
  yx: "copyXPath",
  ya: "copyAttributeValue",
  yl: "copyNodeLink",
  yI: "copyImageData",
  yg: "screenshotNode",
});

// The keys in the tree that a motion can follow, and what they then do.
const TREE_OPERATORS = Object.freeze({
  d: "deleteNode",
  c: "editHTML",
  y: "copyOuterHTML",
  ">": "moveNodeIn",
  "<": "moveNodeOut",
});

const TREE_MOTIONS = new Set([
  "nextNode",
  "previousNode",
  "nextSibling",
  "previousSibling",
  "firstSibling",
  "lastSibling",
  "parentNode",
  "firstNode",
  "lastNode",
  "halfPageDown",
  "halfPageUp",
  "pageDown",
  "pageUp",
  "topNode",
  "middleNode",
  "bottomNode",
  "jumpToNodeMark",
]);

// In the rule view.
const RULES_KEYS = Object.freeze({
  j: "nextProperty",
  k: "previousProperty",
  J: "nextRule",
  K: "previousRule",
  h: "focusPropertyName",
  l: "focusPropertyValue",
  gg: "firstProperty",
  G: "lastProperty",
  "<Ctrl-d>": "halfPageDownInRules",
  "<Ctrl-u>": "halfPageUpInRules",
  i: "editProperty",
  a: "addProperty",
  o: "addRule",
  x: "toggleProperty",
  dd: "deleteProperty",
  "+": "increaseValue",
  "-": "decreaseValue",
  yy: "copyDeclaration",
  yr: "copyRule",
  p: "pasteDeclarationAfter",
  P: "pasteDeclarationBefore",
  za: "toggleComputed",
  gf: "openRuleSource",
  "/": "filterRules",
  u: "undo",
  "<Ctrl-r>": "redo",
});

// In the other panes and tools, which mostly understand arrow keys.
const PANE_KEYS = Object.freeze({
  j: "send:Down",
  k: "send:Up",
  h: "send:Left",
  l: "send:Right",
  gg: "send:Home",
  G: "send:End",
  "<Ctrl-d>": "send:PageDown",
  "<Ctrl-u>": "send:PageUp",
  "/": "filterPane",
});

const CONSOLE_KEYS = Object.freeze({
  ...PANE_KEYS,
  i: "focusConsole",
  C: "clearConsole",
});

const DEBUGGER_KEYS = Object.freeze({
  ...PANE_KEYS,
  c: "send:F8",
  n: "send:F10",
  s: "send:F11",
  S: "send:Shift-F11",
  b: "send:Ctrl-B",
});

// The layers of keys that apply where the focus of the toolbox is.
const DEVTOOLS_CONTEXTS = Object.freeze({
  tree: [DEVTOOLS_KEYS, INSPECTOR_KEYS, DEVTOOLS_TREE_KEYS],
  rules: [DEVTOOLS_KEYS, INSPECTOR_KEYS, RULES_KEYS],
  sidebar: [DEVTOOLS_KEYS, INSPECTOR_KEYS, PANE_KEYS],
  pane: [DEVTOOLS_KEYS, PANE_KEYS],
  console: [DEVTOOLS_KEYS, CONSOLE_KEYS],
  debugger: [DEVTOOLS_KEYS, DEBUGGER_KEYS],
});

// Commands that also take other arguments than those with a key.
const DEVTOOLS_FAMILIES = new Set([
  "openTool",
  "dock",
  "sidebarTab",
  "pseudoClass",
  "breakOn",
]);

export const DEVTOOLS_DESCRIPTIONS = Object.freeze({
  previousTool: "Previous tool",
  nextTool: "Next tool",
  firstTool: "First tool",
  lastTool: "Last tool",
  lastUsedTool: "Last used tool",
  "openTool:1": "Open tool 1",
  "openTool:2": "Open tool 2",
  "openTool:3": "Open tool 3",
  "openTool:4": "Open tool 4",
  "openTool:5": "Open tool 5",
  "openTool:6": "Open tool 6",
  "openTool:7": "Open tool 7",
  "openTool:8": "Open tool 8",
  "openTool:9": "Open tool 9",
  "openTool:inspector": "Open the Inspector",
  "openTool:webconsole": "Open the Console",
  "openTool:jsdebugger": "Open the Debugger",
  "openTool:netmonitor": "Open the Network monitor",
  "openTool:styleeditor": "Open the Style Editor",
  "openTool:storage": "Open Storage",
  "openTool:performance": "Open Performance",
  "openTool:memory": "Open Memory",
  "openTool:accessibility": "Open Accessibility",
  "openTool:application": "Open Application",
  "openTool:dom": "Open the DOM tool",
  "openTool:options": "Open the settings of DevTools",
  closeToolbox: "Close DevTools",
  toggleSplitConsole: "Show or hide the split console",
  reloadPage: "Reload the page",
  reloadPageWithoutCache: "Reload the page without the cache",
  showKeys: "Show the keys",
  pickElement: "Pick an element from the page",
  focusNextPane: "Go to the next pane",
  focusTree: "Go to the tree of the page",
  focusRules: "Go to the rules",
  focusSidebar: "Go to the sidebar",
  focusConsole: "Go to the input of the console",
  focusPage: "Go to the page",
  "dock:left": "Dock to the left",
  "dock:bottom": "Dock to the bottom",
  "dock:right": "Dock to the right",
  "dock:window": "Move to a separate window",
  dockAsBefore: "Dock where it was before",
  toggleRulers: "Show or hide the rulers",
  toggleMeasuring: "Measure a part of the page",
  toggleResponsiveMode: "Toggle Responsive Design Mode",
  previousSidebarTab: "Previous sidebar tab",
  nextSidebarTab: "Next sidebar tab",
  "sidebarTab:ruleview": "Show the rules",
  "sidebarTab:layoutview": "Show the layout",
  "sidebarTab:computedview": "Show the computed styles",
  "sidebarTab:changesview": "Show the changes",
  "sidebarTab:compatibilityview": "Show the compatibility",
  "sidebarTab:fontinspector": "Show the fonts",
  "sidebarTab:animationinspector": "Show the animations",
  toggleThreePanes: "Toggle the three pane Inspector",
  toggleSidebar: "Hide or show the sidebar with the rules",
  hintControls: "Click a control of DevTools",
  pickCommand: "Search for a command",
  hintEditAttribute: "Edit an attribute of the node",
  hintEditAttributeValue: "Edit the value of an attribute",
  hintEditQuotedValue: "Edit the value of an attribute and its quotes",
  hintDeleteAttribute: "Delete an attribute of the node",
  increaseValue: "Raise the number in the value",
  decreaseValue: "Lower the number in the value",
  copyRule: "Copy the rule",
  scrollLineDown: "Scroll a line down",
  scrollLineUp: "Scroll a line up",
  "pseudoClass:hover": "Toggle :hover",
  "pseudoClass:active": "Toggle :active",
  "pseudoClass:focus": "Toggle :focus",
  "pseudoClass:focus-visible": "Toggle :focus-visible",
  "pseudoClass:focus-within": "Toggle :focus-within",
  clearPseudoClasses: "Turn off all pseudo-classes",
  toggleClassPanel: "Show or hide the classes",
  simulateLight: "Simulate the light color scheme",
  simulateDark: "Simulate the dark color scheme",
  simulatePrint: "Simulate printing",
  pickColor: "Pick a color from the page",
  toggleGridOverlay: "Show or hide the grid overlay",
  toggleFlexboxOverlay: "Show or hide the flexbox overlay",
  "breakOn:subtree": "Break when the subtree changes",
  "breakOn:attribute": "Break when an attribute changes",
  "breakOn:removal": "Break when the node is removed",
  useInConsole: "Use the node in the console",
  showDOMProperties: "Show the DOM properties",
  showAccessibilityProperties: "Show the accessibility properties",
  nextNode: "Next node",
  previousNode: "Previous node",
  collapseOrParent: "Collapse, or go to the parent",
  expandOrNext: "Expand, or go to the next node",
  nextSibling: "Next sibling",
  previousSibling: "Previous sibling",
  parentNode: "Go to the parent",
  firstSibling: "First sibling",
  lastSibling: "Last sibling",
  firstNode: "First node",
  lastNode: "Last node",
  headNode: "Go to the head",
  bodyNode: "Go to the body",
  halfPageDown: "Move half a page down",
  halfPageUp: "Move half a page up",
  pageDown: "Move a page down",
  pageUp: "Move a page up",
  topNode: "First node on the screen",
  middleNode: "Middle node on the screen",
  bottomNode: "Last node on the screen",
  nodeToCenter: "Scroll the node to the center",
  nodeToTop: "Scroll the node to the top",
  nodeToBottom: "Scroll the node to the bottom",
  nodeToLeft: "Scroll the start of the node to the left edge",
  nodeToRight: "Scroll the end of the node to the right edge",
  scrollTreeLeft: "Scroll the tree to the left",
  scrollTreeRight: "Scroll the tree to the right",
  halfScreenLeft: "Scroll the tree half a screen to the left",
  halfScreenRight: "Scroll the tree half a screen to the right",
  toggleNode: "Expand or collapse the node",
  expandNode: "Expand the node",
  collapseNode: "Collapse the node",
  expandAll: "Expand the node and all in it",
  collapseAll: "Collapse the node and all in it",
  collapseTree: "Collapse the tree",
  expandTree: "Expand the tree",
  previousSelection: "Previous selected node",
  nextSelection: "Next selected node",
  markNode: "Mark the node",
  jumpToNodeMark: "Go to a marked node",
  followNodeLink: "Follow the link of the node",
  openElementDefinition: "Open the definition of the custom element",
  searchTree: "Search the tree",
  nextResult: "Next result",
  previousResult: "Previous result",
  nextSimilarNode: "Next similar node",
  previousSimilarNode: "Previous similar node",
  scrollPageToNode: "Scroll the page to the node",
  toggleNodeVisibility: "Hide or show the node",
  editAttributes: "Edit the attributes",
  addAttribute: "Add an attribute",
  addChildNode: "Add a child node",
  editHTML: "Edit as HTML",
  editTag: "Edit the tag name",
  "editAttribute:id": "Edit the id",
  "editAttribute:class": "Edit the classes",
  "editAttribute:style": "Edit the style attribute",
  "editAttributeValue:id": "Edit the value of the id",
  "editAttributeValue:class": "Edit the value of the classes",
  "editAttributeValue:style": "Edit the value of the style attribute",
  insertAfter: "Insert a node after",
  insertBefore: "Insert a node before",
  deleteNode: "Delete the node",
  duplicateNode: "Duplicate the node",
  pasteAfter: "Paste after the node",
  pasteBefore: "Paste before the node",
  pasteFirstChild: "Paste as the first child",
  pasteLastChild: "Paste as the last child",
  replaceOuterHTML: "Replace the node with the clipboard",
  replaceInnerHTML: "Replace the content with the clipboard",
  moveNodeDown: "Move the node down",
  moveNodeUp: "Move the node up",
  moveNodeIn: "Move the node into its sibling",
  moveNodeOut: "Move the node out of its parent",
  undo: "Undo",
  redo: "Redo",
  repeatEdit: "Repeat the last change",
  copyOuterHTML: "Copy the node as HTML",
  copyInnerHTML: "Copy the content as HTML",
  copyNodeText: "Copy the text of the node",
  copySelector: "Copy a CSS selector",
  copyCSSPath: "Copy the CSS path",
  copyXPath: "Copy the XPath",
  copyAttributeValue: "Copy an attribute value",
  copyNodeLink: "Copy the link of the node",
  copyImageData: "Copy the image as a data URL",
  screenshotNode: "Take a screenshot of the node",
  nextProperty: "Next property",
  previousProperty: "Previous property",
  nextRule: "Next rule",
  previousRule: "Previous rule",
  focusPropertyName: "Go to the name of the property",
  focusPropertyValue: "Go to the value of the property",
  firstProperty: "First property",
  lastProperty: "Last property",
  halfPageDownInRules: "Half a page down in the rules",
  halfPageUpInRules: "Half a page up in the rules",
  editProperty: "Edit the property",
  addProperty: "Add a property",
  addRule: "Add a rule",
  toggleProperty: "Turn the property on or off",
  deleteProperty: "Delete the property",
  copyDeclaration: "Copy the declaration",
  pasteDeclarationAfter: "Paste declarations after",
  pasteDeclarationBefore: "Paste declarations before",
  toggleComputed: "Expand or collapse the shorthand",
  openRuleSource: "Open the source of the rule",
  filterRules: "Filter the rules",
  "send:Down": "Move down",
  "send:Up": "Move up",
  "send:Left": "Move left",
  "send:Right": "Move right",
  "send:Home": "Go to the start",
  "send:End": "Go to the end",
  "send:PageDown": "Move a page down",
  "send:PageUp": "Move a page up",
  filterPane: "Filter",
  clearConsole: "Clear the console",
  "send:F8": "Pause or resume",
  "send:F10": "Step over",
  "send:F11": "Step in",
  "send:Shift-F11": "Step out",
  "send:Ctrl-B": "Toggle a breakpoint",
});

function includesCommand(commands, name) {
  if (commands.includes(name)) {
    return true;
  }
  let [family, argument] = splitCommand(name);
  return (
    DEVTOOLS_FAMILIES.has(family) &&
    /^[\w-]{1,64}$/.test(argument) &&
    commands.some(command => command.startsWith(`${family}:`))
  );
}

const VISUAL = "visual:";

export function isCommand(name) {
  if (typeof name != "string") {
    return false;
  }
  return (
    isPageCommand(name) ||
    Object.hasOwn(HINT_COMMANDS, name) ||
    WINDOW_COMMANDS.has(name) ||
    isSearchCommand(name)
  );
}

export function isScrollCommand(name) {
  return Object.hasOwn(SCROLL_COMMANDS, name);
}

export function isPageCommand(name) {
  return Object.hasOwn(SCROLL_COMMANDS, name) || PAGE_COMMANDS.has(name);
}

/**
 * Checks the key that a command from KEY_ARGUMENT_COMMANDS was typed with.
 *
 * @param {any} value
 * @returns {boolean}
 */
export function isKeyArgument(value) {
  return typeof value == "string" && [...value].length == 1;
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

export function tokenize(keys) {
  return keys.match(TOKENS) ?? [];
}

const isKeys = value =>
  typeof value == "string" && !!value && value.length <= MAX_KEYS_LENGTH;

function isPattern(pattern, flags) {
  try {
    new RegExp(pattern, flags);
  } catch {
    return false;
  }
  return pattern.length <= MAX_PATTERN_LENGTH;
}

const isWebAddress = value =>
  typeof value == "string" &&
  value.length <= MAX_PATTERN_LENGTH &&
  !/\s/.test(value) &&
  /^https?:$/.test(URL.parse(value)?.protocol);

function sanitizeSite(site) {
  let { pattern, flags, keys, source, only } = site ?? {};
  if (typeof pattern != "string" || typeof flags != "string") {
    return null;
  }
  flags = flags.replace(/[gy]/g, "");
  if (!isPattern(pattern, flags)) {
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
 * - visualRemaps: like remaps, for the keys of visual mode.
 * - devtoolsRemaps: like remaps, for the keys of DevTools.
 *
 * @param {object} config
 * @returns {object} A copy with only the usable parts.
 */
export function sanitizeConfig(config) {
  let { escapeKeys, sites, options, engines, urlbarKeys, vimMap } =
    config ?? {};
  let result = {
    remaps: {},
    escapeKeys: ["<Esc>"],
    sites: [],
    options: { ...DEFAULT_OPTIONS },
    engines: {},
    urlbarKeys: {},
    vimMap: [],
    visualRemaps: {},
    devtoolsRemaps: {},
  };
  for (let [alias, engine] of Object.entries(engines ?? {}).slice(0, 100)) {
    let { name, url, suggestUrl } = engine ?? {};
    if (ALIAS.test(alias) && isKeys(name) && isWebAddress(url)) {
      result.engines[alias] = { name: name.replace(/\s+/g, " "), url };
      if (isWebAddress(suggestUrl)) {
        result.engines[alias].suggestUrl = suggestUrl;
      }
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
  for (let name of ["remaps", "visualRemaps", "devtoolsRemaps"]) {
    let changes = config?.[name];
    let entries = Object.entries(typeof changes == "object" && (changes ?? {}))
      .filter(
        ([keys, source]) => isKeys(keys) && (source === null || isKeys(source))
      )
      .sort(([a], [b]) => (a < b ? -1 : 1));
    if (entries.length <= MAX_REMAPS) {
      result[name] = Object.fromEntries(entries);
    }
  }
  if (Array.isArray(escapeKeys)) {
    result.escapeKeys = escapeKeys.filter(isKeys).slice(0, 20);
  }
  if (Array.isArray(sites)) {
    result.sites = sites.slice(0, MAX_SITES).map(sanitizeSite).filter(Boolean);
  }
  for (let name of [
    "digitForRepeat",
    "hintShiftNonActive",
    "smoothScroll",
    "caseSensitive",
    "smartCase",
  ]) {
    if (typeof options?.[name] == "boolean") {
      result.options[name] = options[name];
    }
  }
  let { hintCharacters, modeAfterYank, scrollFriction, scrollStepSize } =
    options ?? {};
  if (["Caret", "Normal"].includes(modeAfterYank)) {
    result.options.modeAfterYank = modeAfterYank;
  }
  for (let name of ["previousPage", "nextPage"]) {
    let pattern = options?.[name];
    if (typeof pattern == "string" && isPattern(pattern, "i")) {
      result.options[name] = pattern;
    }
  }
  if (scrollFriction >= 0 && scrollFriction <= 1000) {
    result.options.scrollFriction = Number(scrollFriction);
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

/**
 * Finds the command for a default key, or for a command name after a colon.
 *
 * @param {?string} source
 * @returns {?string}
 */
export function resolveSource(source) {
  if (source?.startsWith(":") && isCommand(source.slice(1))) {
    return source.slice(1);
  }
  return Object.hasOwn(DEFAULT_KEYMAP, source) ? DEFAULT_KEYMAP[source] : null;
}

/**
 * Checks the keys that the add-on has on a page, for the list of them. Keys with
 * the same description share a row.
 *
 * @param {{keys: string, description: string, group: string, source: ?string}[]} rows
 *   The source is as in resolveSource.
 * @returns {{name: string, description: string, group: string, keys: string[]}[]}
 */
export function sanitizeHelpRows(rows) {
  let result = new Map();
  for (let row of Array.isArray(rows) ? rows.slice(0, MAX_HELP_ROWS) : []) {
    let { keys, description, group, source } = row ?? {};
    if (
      !isKeys(keys) ||
      !isKeys(group) ||
      typeof description != "string" ||
      !description
    ) {
      continue;
    }
    description = description.slice(0, MAX_DESCRIPTION_LENGTH);
    let id = JSON.stringify([group, description]);
    if (!result.has(id)) {
      let name = (isKeys(source) && resolveSource(source)) || "";
      result.set(id, { name, description, group, keys: [] });
    }
    result.get(id).keys.push(keys);
  }
  return [...result.values()];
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
  // Keeps a slow pattern from meeting a long data: URL.
  url = url?.slice(0, MAX_URL_LENGTH);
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

/**
 * The same for the keys of visual mode. Their commands are the keys in
 * VISUAL_KEYS after a prefix, or commands of the other keymap.
 *
 * @param {object} config From sanitizeConfig.
 * @returns {object}
 */
export function buildVisualKeymap(config) {
  let keymap = Object.fromEntries(
    Object.keys(VISUAL_KEYS).map(key => [key, VISUAL + key])
  );
  keymap.K = "translateText";
  for (let [keys, source] of Object.entries(config.visualRemaps)) {
    delete keymap[keys];
    if (Object.hasOwn(VISUAL_KEYS, source)) {
      keymap[keys] = VISUAL + source;
    } else if (source == "K") {
      keymap[keys] = "translateText";
    } else if (source?.startsWith(":") && isCommand(source.slice(1))) {
      keymap[keys] = source.slice(1);
    }
  }
  for (let key of config.escapeKeys) {
    keymap[key] = ESCAPE;
  }
  return keymap;
}

const getDevtoolsDefaults = context =>
  Object.assign({}, ...DEVTOOLS_CONTEXTS[context]);

/**
 * The same for the keys of DevTools. A remapped key has the meaning that the
 * default key has in the same context.
 *
 * @param {object} config From sanitizeConfig.
 * @param {string} context A name from DEVTOOLS_CONTEXTS.
 * @returns {object}
 */
export function buildDevtoolsKeymap(config, context) {
  let defaults = getDevtoolsDefaults(context);
  let commands = Object.values(defaults);
  let keymap = { ...defaults };
  for (let [keys, source] of Object.entries(config.devtoolsRemaps)) {
    delete keymap[keys];
    let command = null;
    if (Object.hasOwn(defaults, source)) {
      command = defaults[source];
    } else if (
      source?.startsWith(":") &&
      includesCommand(commands, source.slice(1))
    ) {
      command = source.slice(1);
    } else if (source && parseDevtoolsKeys(source, context)) {
      command = `keys:${source}`;
    }
    if (command) {
      keymap[keys] = command;
    }
  }
  for (let key of config.escapeKeys) {
    keymap[key] = ESCAPE;
  }
  return keymap;
}

/**
 * Reads several default keys of DevTools with counts, such as "3<Ctrl-e>3j".
 *
 * @param {string} keys
 * @param {string} context See buildDevtoolsKeymap.
 * @returns {?object[]}
 *   What DevtoolsSequence returns for each command, or null if a part of the keys
 *   means nothing in this context.
 */
export function parseDevtoolsKeys(keys, context) {
  let sequence = new DevtoolsSequence(getDevtoolsDefaults(context), context, {
    digitForRepeat: true,
  });
  let results = tokenize(keys).map(key => sequence.feed(key));
  if (sequence.pending || results.some(result => !result || result.isMiss)) {
    return null;
  }
  return results.filter(({ command }) => command);
}

/**
 * @param {string} command
 * @returns {?string} The key from VISUAL_KEYS, if it is such a command.
 */
export function getVisualKey(command) {
  return command.startsWith(VISUAL) ? command.slice(VISUAL.length) : null;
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
  // A command that waits for one more key.
  #command = null;
  #count = "";
  #digits;
  // The last key after "c" of what means nothing here, as in "ciW" or "c2iW".
  #skipped = "";
  #typed = "";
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
    return (
      this.#node != this.#root ||
      !!this.#count ||
      !!this.#command ||
      !!this.#skipped
    );
  }

  /**
   * The command that the next key is the argument of, or null.
   */
  get awaiting() {
    return this.#command?.command ?? null;
  }

  /**
   * The keys of the unfinished sequence, to show to the user.
   */
  get typed() {
    return this.pending ? this.#typed : "";
  }

  isEscape(key) {
    return this.#root.get(key)?.command == ESCAPE;
  }

  reset() {
    this.#command = null;
    this.#skipped = "";
    this.#typed = "";
    this.#node = this.#root;
    this.#count = "";
  }

  /**
   * @param {string} key A key from keyFromEvent.
   * @returns {?object}
   *   Null if the key means nothing here. Otherwise the key has to be consumed,
   *   and the object has a command and a count once a mapping is complete, and
   *   an argument for a command from KEY_ARGUMENT_COMMANDS.
   */
  feed(key) {
    let typed = this.typed + key;
    let result = this.#feed(key);
    this.#typed = this.pending ? typed : "";
    return result;
  }

  #feed(key) {
    if (this.isEscape(key)) {
      let { pending } = this;
      this.reset();
      return pending ? {} : null;
    }
    if (this.#command) {
      let result = isKeyArgument(key)
        ? { ...this.#command, argument: key }
        : null;
      this.reset();
      return result;
    }
    if (this.#skipped) {
      let hasMore = /\d/.test(this.#skipped) && /^[\dia]$/.test(key);
      this.reset();
      this.#skipped = hasMore ? key : "";
      return {};
    }
    if (this.#node == this.#root && this.#digits) {
      if (/^[1-9]$/.test(key) || (this.#count && key == "0")) {
        this.#count = `${clampCount(parseInt(this.#count + key, 10))}`;
        return {};
      }
    }
    let node = this.#node.get(key);
    if (!node) {
      let isSkipped =
        /^[1-9ia]$/.test(key) && this.#node == this.#root.get("c");
      this.reset();
      this.#skipped = isSkipped ? key : "";
      return isSkipped ? {} : null;
    }
    if (!node.command) {
      this.#node = node;
      return {};
    }
    let count = clampCount(parseInt(this.#count, 10));
    this.reset();
    if (KEY_ARGUMENT_COMMANDS.has(node.command)) {
      this.#command = { command: node.command, count };
      return {};
    }
    return { command: node.command, count };
  }
}

/**
 * The same for the keys of DevTools, where in the tree an operator can come before
 * a motion, with a count before each, as in "2d3j".
 */
export class DevtoolsSequence {
  #count = 1;
  #hasCount = false;
  #hasDigits;
  #keymap;
  // For each operator the keys that can follow it.
  #operators = new Map();
  // The operator that was typed, with its count.
  #prefix = "";
  #sequence;
  #root;

  /**
   * @param {object} keymap From buildDevtoolsKeymap.
   * @param {string} context See there.
   * @param {object} options
   */
  constructor(keymap, context, options) {
    this.#keymap = keymap;
    this.#hasDigits = options.digitForRepeat;
    this.#root = new KeySequence(keymap, options);
    this.#sequence = this.#root;
    if (context != "tree") {
      return;
    }
    let entries = Object.entries(keymap);
    let motions = entries
      .filter(([, command]) => TREE_MOTIONS.has(command))
      .map(([keys, command]) => [tokenize(keys), command]);
    for (let operator of Object.keys(TREE_OPERATORS)) {
      if (Object.hasOwn(keymap, operator)) {
        continue;
      }
      let own = entries
        .map(([keys, command]) => [tokenize(keys), command])
        .filter(([keys]) => keys[0] == operator)
        .map(([keys, command]) => [keys.slice(1), command]);
      // Those of the keymap win, such as "yg" over "ygg".
      let free = motions.filter(
        ([keys]) =>
          !own.some(([other]) => other.every((key, i) => key == keys[i]))
      );
      let after = [...free, ...own].map(([keys, command]) => [
        keys.join(""),
        command,
      ]);
      this.#operators.set(
        operator,
        new KeySequence(Object.fromEntries(after), options)
      );
    }
  }

  get pending() {
    return !!this.#prefix || this.#sequence.pending;
  }

  get typed() {
    return this.#prefix + this.#sequence.typed;
  }

  isEscape(key) {
    return this.#root.isEscape(key);
  }

  reset() {
    this.#sequence.reset();
    this.#sequence = this.#root;
    this.#prefix = "";
    this.#count = 1;
    this.#hasCount = false;
  }

  /**
   * @param {string} key See KeySequence.
   * @returns {?object}
   *   What KeySequence returns, with hasCount if a count was typed. After an
   *   operator the command is that of the operator, with the motion as an object
   *   of the same form, or the object has isMiss if the key means nothing there.
   */
  feed(key) {
    if (this.isEscape(key)) {
      let { pending } = this;
      this.reset();
      return pending ? {} : null;
    }
    let { typed } = this.#sequence;
    let [count] = (this.#hasDigits && typed.match(/^(?:[1-9]\d*)?/)) || [""];
    let operator = this.#prefix ? null : this.#operators.get(key);
    if (operator && typed == count) {
      this.#count = clampCount(parseInt(count, 10));
      this.#hasCount = !!count;
      this.#prefix = typed + key;
      this.#root.reset();
      this.#sequence = operator;
      return {};
    }
    let result = this.#sequence.feed(key);
    if (result && !result.command) {
      return result;
    }
    let isAfterOperator = !!this.#prefix;
    let name = this.#prefix.replace(/^\d+/, "");
    if (result) {
      if (count || this.#hasCount) {
        result.hasCount = true;
      }
      result.count = clampCount(result.count * this.#count);
      let keys = name + typed.slice(count.length) + key;
      if (
        isAfterOperator &&
        !Object.hasOwn(this.#keymap, keys) &&
        TREE_MOTIONS.has(result.command)
      ) {
        result = { command: TREE_OPERATORS[name], count: 1, motion: result };
      }
    }
    this.reset();
    return result ?? (isAfterOperator ? { isMiss: true } : null);
  }
}
