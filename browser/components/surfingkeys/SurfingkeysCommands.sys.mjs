/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { ADDON_ID } from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { Surfingkeys } from "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  DevToolsShim: "chrome://devtools-startup/content/DevToolsShim.sys.mjs",
  Downloads: "resource://gre/modules/Downloads.sys.mjs",
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  require: "resource://devtools/shared/loader/Loader.sys.mjs",
  SessionWindowUI:
    "moz-src:///browser/components/sessionstore/SessionWindowUI.sys.mjs",
  SurfingkeysFind:
    "moz-src:///browser/components/surfingkeys/SurfingkeysFind.sys.mjs",
  SurfingkeysHelp:
    "moz-src:///browser/components/surfingkeys/SurfingkeysHelp.sys.mjs",
  SurfingkeysUrlbar:
    "moz-src:///browser/components/surfingkeys/SurfingkeysUrlbar.sys.mjs",
  showNotice:
    "moz-src:///browser/components/surfingkeys/SurfingkeysNotices.sys.mjs",
});

/**
 * The window's own function for this prefers what is selected on Linux.
 *
 * @param {Window} win
 * @returns {string} The text in the clipboard.
 */
export function readClipboard(win) {
  let transferable = Cc["@mozilla.org/widget/transferable;1"].createInstance(
    Ci.nsITransferable
  );
  transferable.init(win.docShell.QueryInterface(Ci.nsILoadContext));
  transferable.addDataFlavor("text/plain");
  Services.clipboard.getData(transferable, Services.clipboard.kGlobalClipboard);
  let data = {};
  try {
    transferable.getTransferData("text/plain", data);
  } catch {
    return "";
  }
  return data.value.QueryInterface(Ci.nsISupportsString).data;
}

/**
 * What runs in the parent process, with the window, a count and the key that
 * was typed after the command or what else belongs to it. See WINDOW_COMMANDS.
 */
export const COMMANDS = {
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
  restoreTab(win, count) {
    while (count--) {
      lazy.SessionWindowUI.undoCloseTab(win);
    }
  },
  newTab: win => win.BrowserCommands.openTab(),
  reload: win => win.BrowserCommands.reload(),
  goBack: win => win.gBrowser.canGoBack && win.gBrowser.goBack(),
  goForward: win => win.gBrowser.canGoForward && win.gBrowser.goForward(),
  copyURL: win =>
    copyText(win, win.gBrowser.selectedBrowser.currentURI.displaySpec),
  pickTab: win => openURLBar(win, { restrict: "OPENPAGE" }),
  openURL: win => openURLBar(win),
  openURLInNewTab: win => openURLBar(win, { newTab: true }),
  openCommands: win => openURLBar(win, { list: "commands" }),
  searchBookmarks: win => openURLBar(win, { restrict: "BOOKMARK" }),
  searchBookmarksInNewTab: win =>
    openURLBar(win, { restrict: "BOOKMARK", newTab: true }),
  searchHistory: win => openURLBar(win, { restrict: "HISTORY" }),
  searchHistoryInNewTab: win =>
    openURLBar(win, { restrict: "HISTORY", newTab: true }),
  searchClosedTabs: win => openURLBar(win, { list: "closedTabs" }),
  searchClosedTabsInNewTab: win =>
    openURLBar(win, { list: "closedTabs", newTab: true }),
  duplicateTab({ gBrowser }, count) {
    let { selectedTab } = gBrowser;
    while (count--) {
      gBrowser.selectedTab = gBrowser.duplicateTab(selectedTab);
    }
  },
  duplicateTabInBackground({ gBrowser }, count) {
    while (count--) {
      gBrowser.duplicateTab(gBrowser.selectedTab);
    }
  },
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
  closeTabToLeft: (win, count) => closeNeighbors(win, -count),
  closeTabToRight: (win, count) => closeNeighbors(win, count),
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
  async zoomIn({ FullZoom, gBrowser }, count) {
    let { selectedBrowser } = gBrowser;
    while (count--) {
      await FullZoom.enlarge(selectedBrowser);
    }
  },
  async zoomOut({ FullZoom, gBrowser }, count) {
    let { selectedBrowser } = gBrowser;
    while (count--) {
      await FullZoom.reduce(selectedBrowser);
    }
  },
  zoomReset: win => win.FullZoom.reset(win.gBrowser.selectedBrowser),
  find: (win, count, prompt) => lazy.SurfingkeysFind.open(win, prompt),
  findNext: (win, count) => lazy.SurfingkeysFind.next(win, count),
  findPrevious: (win, count) => lazy.SurfingkeysFind.next(win, -count),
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
  async nextFrame({ gBrowser }) {
    let contexts =
      gBrowser.selectedBrowser.browsingContext.getAllBrowsingContextsInSubtree();
    let start = contexts.indexOf(Services.focus.focusedContentBrowsingContext);
    for (let step = 1; step < contexts.length; step++) {
      if (await focusFrame(contexts[(start + step) % contexts.length])) {
        return;
      }
    }
  },
  topFrame: ({ gBrowser }) =>
    focusFrame(gBrowser.selectedBrowser.browsingContext),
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
  openSettings: win => openAddonPage(win, "pages/options.html"),
  moveTabToWindow(win) {
    if (getWindows(win).length > 1) {
      openURLBar(win, { list: "windows" });
    } else {
      COMMANDS.moveTabToNewWindow(win);
    }
  },
  closeMatchingTabs: win => openURLBar(win, { list: "closeTabs" }),
  gatherMatchingTabs: win => openURLBar(win, { list: "gatherTabs" }),
  gatherAllTabs(win) {
    for (let other of getWindows(win)) {
      if (other != win) {
        adoptTabs(win, other.gBrowser.tabs.slice());
      }
    }
  },
  groupTab: ({ gBrowser }) => gBrowser.addTabGroup([gBrowser.selectedTab]),
  groupTabsByDomain({ gBrowser }) {
    let groups = Map.groupBy(
      gBrowser.visibleTabs.filter(tab => !tab.pinned && !tab.group),
      tab => URL.parse(tab.linkedBrowser.currentURI.spec)?.hostname
    );
    for (let [label, tabs] of groups) {
      if (label && tabs.length > 1) {
        gBrowser.addTabGroup(tabs, { label });
      }
    }
  },
  tabHistoryBack: (win, count) => goInTabHistory(win, { step: -count }),
  tabHistoryForward: (win, count) => goInTabHistory(win, { step: count }),
  firstActivatedTab: win => goInTabHistory(win, { index: 0 }),
  lastActivatedTab: win => goInTabHistory(win, { index: -1 }),
  playingTab(win) {
    let tab = getPlayingTab(win);
    if (tab) {
      selectTab(tab);
    }
  },
  closePlayingTab(win) {
    let tab = getPlayingTab(win);
    tab?.documentGlobal.gBrowser.removeTab(tab, { animate: true });
  },
  removeQuery: win => replaceURL(win, url => (url.search = url.hash = "")),
  removeHash: win => replaceURL(win, url => (url.hash = "")),
  openClipboard(win) {
    for (let text of readClipboard(win).split(/\s+/)) {
      let url = URL.parse(text);
      if (/^https?:$/.test(url?.protocol)) {
        win.openWebLinkIn(url.href, "tab");
      }
    }
  },
  screenshot: win =>
    Services.obs.notifyObservers(win, "menuitem-screenshot", "Shortcut"),
  browseBookmarks: win => openURLBar(win, { list: "bookmarks" }),
  addBookmark: win => openURLBar(win, { list: "bookmarkFolders" }),
  async removeBookmark(win) {
    let { bookmarks } = lazy.PlacesUtils;
    let found = [];
    let url = win.gBrowser.currentURI.spec;
    await bookmarks.fetch({ url }, bookmark => found.push(bookmark));
    if (found.length) {
      await bookmarks.remove(found);
    }
  },
  searchTabHistory: win => openURLBar(win, { list: "tabHistory" }),
  searchMarks: win => openURLBar(win, { list: "marks" }),
  async addMark(win, _count, mark) {
    let { selectedBrowser } = win.gBrowser;
    let position = await selectedBrowser.browsingContext.currentWindowGlobal
      ?.getActor("Surfingkeys")
      .sendQuery("GetScrollPosition")
      .catch(() => null);
    await Surfingkeys.askAddon("addMark", {
      mark,
      url: selectedBrowser.currentURI.spec,
      ...getPosition(position),
    });
  },
  jumpToMark: (win, _count, mark) => jumpToMark(win, mark, false),
  jumpToMarkInNewTab: (win, _count, mark) => jumpToMark(win, mark, true),
  openSession: win => openURLBar(win, { list: "sessions" }),
  async copyDownloads(win) {
    let list = await lazy.Downloads.getList(lazy.Downloads.ALL);
    let running = (await list.getAll()).filter(
      ({ stopped, source }) => !stopped && source?.url
    );
    if (running.length) {
      copyText(win, running.map(({ source }) => source.url).join("\n"));
    }
  },
  openLinkInContainer: win => openURLBar(win, { list: "containers" }),
  translateText(win, _count, text) {
    let { SelectTranslationsPanel } = win;
    if (!text) {
      return;
    }
    let rect = win.gBrowser.selectedBrowser.getBoundingClientRect();
    SelectTranslationsPanel.open(
      new win.Event("command"),
      win.mozInnerScreenX + rect.left + rect.width / 3,
      win.mozInnerScreenY + rect.top,
      text,
      true,
      SelectTranslationsPanel.getLangPairPromise(text)
    ).catch(console.error);
  },
  openAboutPages: win => openPage(win, "about:about"),
  openAddons: win => openPage(win, "about:addons"),
  openBookmarks: win =>
    win.PlacesCommandHook.showPlacesOrganizer("AllBookmarks"),
  openDownloads: win => openPage(win, "about:downloads"),
  openHistory: win => win.PlacesCommandHook.showPlacesOrganizer("History"),
  openNetworking: win => openPage(win, "about:networking"),
  showHelp: win => lazy.SurfingkeysHelp.open(win),
  hintBrowser: (win, count, prompt) =>
    Surfingkeys.startBrowserHints(win, prompt),
  hintBrowserScrollArea: (win, count, prompt) =>
    Surfingkeys.startBrowserHints(win, prompt, true),
  resetBrowserScrollArea: win => Surfingkeys.resetBrowserScroll(win),
  toggleDevTools(win) {
    if (!lazy.DevToolsShim.isEnabled()) {
      return;
    }
    let startTime = ChromeUtils.now();
    lazy.DevToolsShim.initDevTools("KeyShortcut");
    let { gDevToolsBrowser } = lazy.require(
      "devtools/client/framework/devtools-browser"
    );
    gDevToolsBrowser.toggleToolboxCommand(win.gBrowser, startTime);
  },
  quit: win => win.goQuitApplication(),
};

// For the list of commands and the help.
export const DESCRIPTIONS = {
  scrollDown: "Scroll down",
  scrollUp: "Scroll up",
  scrollLeft: "Scroll left",
  scrollRight: "Scroll right",
  scrollHalfPageDown: "Scroll half a page down",
  scrollHalfPageUp: "Scroll half a page up",
  scrollPageDown: "Scroll a page down",
  scrollPageUp: "Scroll a page up",
  scrollTop: "Scroll to the top",
  scrollBottom: "Scroll to the bottom",
  scrollLeftmost: "Scroll to the far left",
  scrollRightmost: "Scroll to the far right",
  nextScrollArea: "Scroll the next scrollable area",
  resetScrollArea: "Scroll the first scrollable area again",
  hintScrollArea: "Choose the area to scroll",
  nextFrame: "Go to the next frame",
  topFrame: "Go back to the top frame",
  scrollToPercentage: "Scroll to a percentage of the page",
  focusInput: "Go to the first text field",
  nextPage: "Follow the link to the next page",
  previousPage: "Follow the link to the previous page",
  passThrough: "Leave all keys to the page until Escape",
  passThroughOnce: "Leave all keys to the page for a second",
  hintCurrentTab: "Click with hints",
  hintBrowser: "Click a control of the browser window with hints",
  hintBrowserScrollArea: "Choose an area of the browser window to scroll",
  resetBrowserScrollArea: "Scroll the first area of the browser window again",
  hintNewTab: "Open a link in a new tab",
  hintBackgroundTab: "Open a link in a background tab",
  hintMultiple: "Open several links in background tabs",
  hintImagesAndButtons: "Click an image or a button",
  hintTextFields: "Go to a text field",
  hintCopyLink: "Copy the address of a link",
  hintHover: "Move the mouse over an element",
  copyLinks: "Copy the addresses of several links",
  copyColumn: "Copy a column of a table",
  openLinkInContainer: "Open a link in a container",
  previousTab: "Previous tab",
  nextTab: "Next tab",
  firstTab: "First tab",
  lastTab: "Last tab",
  lastUsedTab: "Last used tab",
  tabHistoryBack: "Back through the tabs you visited",
  tabHistoryForward: "Forward through the tabs you visited",
  firstActivatedTab: "First tab you visited",
  lastActivatedTab: "Last tab you visited",
  playingTab: "Go to the tab that plays sound",
  pickTab: "Search open tabs",
  newTab: "New tab",
  closeTab: "Close the tab",
  restoreTab: "Restore a closed tab",
  duplicateTab: "Duplicate the tab",
  duplicateTabInBackground: "Duplicate the tab in the background",
  moveTabLeft: "Move the tab left",
  moveTabRight: "Move the tab right",
  moveTabToWindow: "Move the tab to another window",
  moveTabToNewWindow: "Move the tab to a new window",
  closeTabToLeft: "Close the tab on the left",
  closeTabToRight: "Close the tab on the right",
  closeTabsToLeft: "Close all tabs on the left",
  closeTabsToRight: "Close all tabs on the right",
  closeOtherTabs: "Close all other tabs",
  closePlayingTab: "Close the tab that plays sound",
  closeMatchingTabs: "Close the tabs that match a search",
  gatherMatchingTabs: "Move tabs that match a search here",
  gatherAllTabs: "Move all tabs into this window",
  groupTab: "Put the tab into a new group",
  groupTabsByDomain: "Group tabs by site",
  togglePin: "Pin or unpin the tab",
  toggleMute: "Mute or unmute the tab",
  openPrivateWindow: "Open a private window",
  reload: "Reload",
  goBack: "Go back",
  goForward: "Go forward",
  searchTabHistory: "Search the history of this tab",
  goUp: "Go up one level in the address",
  goToRoot: "Go to the root of the site",
  removeQuery: "Reload without the query",
  removeHash: "Reload without the part after #",
  openURL: "Search or enter an address",
  openURLInNewTab: "Search or enter an address in a new tab",
  openClipboard: "Open the addresses in the clipboard",
  searchHistory: "Search history",
  searchHistoryInNewTab: "Search history in a new tab",
  searchClosedTabs: "Search closed tabs",
  searchClosedTabsInNewTab: "Search closed tabs in a new tab",
  searchBookmarks: "Search bookmarks",
  searchBookmarksInNewTab: "Search bookmarks in a new tab",
  browseBookmarks: "Browse bookmarks by folder",
  addBookmark: "Bookmark the page in a folder",
  removeBookmark: "Remove the bookmark of the page",
  addMark: "Set a mark, with one more key",
  jumpToMark: "Go to a mark, with one more key",
  jumpToMarkInNewTab: "Open a mark in a new tab, with one more key",
  searchMarks: "Search marks",
  openSession: "Open a saved session",
  copyURL: "Copy the address",
  copyTitle: "Copy the title",
  copyHost: "Copy the host",
  copyAllURLs: "Copy the addresses of all tabs",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  zoomReset: "Reset the zoom",
  find: "Find in the page",
  findNext: "Next match",
  findPrevious: "Previous match",
  searchWord: "Find the word at the caret",
  visualMode: "Visual mode, or on to a selection and out again",
  visualModeAndSelect: "Visual mode with a text selected",
  restoreVisual: "Visual mode where it was left",
  copyText: "Copy a text",
  copyTexts: "Copy several texts",
  viewSource: "View the source",
  screenshot: "Take a screenshot",
  openCommands: "Search commands",
  openSettings: "Edit the settings of Surfingkeys",
  showHelp: "Show the keys",
  repeat: "Repeat the last command",
  copyDownloads: "Copy the addresses of running downloads",
  translateText: "Translate the selected text with Firefox",
  openAboutPages: "List the about: pages",
  openAddons: "Open the add-ons",
  openBookmarks: "Open the bookmarks",
  openDownloads: "Open the downloads",
  openHistory: "Open the history",
  openNetworking: "Open the network page",
  inspectElement: "Inspect an element",
  toggleDevTools: "Open or close DevTools",
  quit: "Quit",
};

const openPage = (win, url) => win.switchToTabHavingURI(url, true);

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

function openURLBar(win, options = {}) {
  lazy.SurfingkeysUrlbar.open(win, options).catch(console.error);
}

function getWebURL(win) {
  let url = URL.parse(win.gBrowser.currentURI.spec);
  return /^https?:$/.test(url?.protocol) ? url : null;
}

function closeNeighbors({ gBrowser }, step) {
  let tabs = gBrowser.visibleTabs;
  let index = tabs.indexOf(gBrowser.selectedTab);
  let start = step < 0 ? Math.max(index + step, 0) : index + 1;
  let end = step < 0 ? index : index + 1 + step;
  for (let tab of tabs.slice(start, end)) {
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
    lazy.showNotice(win, {}, win.gBrowser.selectedBrowser);
  }
}

function replaceURL(win, change) {
  let url = getWebURL(win);
  let old = url?.href;
  if (url) {
    change(url);
    if (url.href != old) {
      win.openWebLinkIn(url.href, "current");
    }
  }
}

const goInTabHistory = (win, to) => Surfingkeys.getTabHistory(win)?.go(to);

function openAddonPage(win, path) {
  let url = WebExtensionPolicy.getByID(ADDON_ID)?.getURL(path);
  if (url) {
    win.openTrustedLinkIn(url, "tab");
  }
}

/**
 * The windows that tabs can be moved to and from, the most recent one first.
 *
 * @param {Window} win
 * @returns {Window[]}
 */
export function getWindows(win) {
  let isPrivate = lazy.PrivateBrowsingUtils.isWindowPrivate(win);
  return lazy.BrowserWindowTracker.getOrderedWindows({
    private: isPrivate,
  }).filter(
    other =>
      other.toolbar.visible &&
      lazy.PrivateBrowsingUtils.isWindowPrivate(other) == isPrivate
  );
}

export function adoptTabs(win, tabs) {
  for (let tab of tabs) {
    if (tab.documentGlobal != win) {
      win.gBrowser.adoptTab(tab, { tabIndex: win.gBrowser.tabs.length });
    }
  }
}

async function focusFrame(context) {
  try {
    return await context.currentWindowGlobal
      .getActor("Surfingkeys")
      .sendQuery("FocusFrame");
  } catch {
    // The frame may be gone.
    return false;
  }
}

export function selectTab(tab) {
  let win = tab.documentGlobal;
  win.gBrowser.selectedTab = tab;
  win.focus();
}

function getPlayingTab(win) {
  for (let { gBrowser } of getWindows(win)) {
    let tab = gBrowser.tabs.find(({ soundPlaying }) => soundPlaying);
    if (tab) {
      return tab;
    }
  }
  return null;
}

// Positions come from content processes and from the storage of the add-on.
function getPosition(position) {
  let { scrollLeft, scrollTop } = position ?? {};
  return {
    scrollLeft: Number.isFinite(scrollLeft) ? scrollLeft : 0,
    scrollTop: Number.isFinite(scrollTop) ? scrollTop : 0,
  };
}

const MARK_PROTOCOLS = new Set(["about:", "file:", "http:", "https:"]);

/**
 * Goes to a mark that was set here or with the add-on, which stores them.
 *
 * @param {Window} win
 * @param {string} mark
 * @param {boolean} newTab Whether to open it again if it is already open.
 */
export async function jumpToMark(win, mark, newTab) {
  let marks = await Surfingkeys.askAddon("getMarks");
  let info = marks && Object.hasOwn(marks, mark) ? marks[mark] : null;
  let url = info?.url;
  if (!MARK_PROTOCOLS.has(URL.parse(url)?.protocol)) {
    return;
  }
  let position = getPosition(info);
  let tab =
    !newTab &&
    getWindows(win)
      .flatMap(({ gBrowser }) => gBrowser.tabs)
      .find(({ linkedBrowser }) => linkedBrowser.currentURI.spec == url);
  if (tab) {
    selectTab(tab);
    setScrollPosition(tab.linkedBrowser, position);
    return;
  }
  let { gBrowser } = win;
  tab = gBrowser.addTrustedTab(url);
  gBrowser.selectedTab = tab;
  if (position.scrollLeft || position.scrollTop) {
    await waitForDocument(tab.linkedBrowser);
    setScrollPosition(tab.linkedBrowser, position);
  }
}

function setScrollPosition(browser, position) {
  browser.browsingContext.currentWindowGlobal
    ?.getActor("Surfingkeys")
    .sendAsyncMessage("SetScrollPosition", position);
}

const gListeners = new WeakMap();

// Resolves once the browser shows the document that it is loading, which may
// still be a long way from complete.
function waitForDocument(browser) {
  let { LOCATION_CHANGE_SAME_DOCUMENT } = Ci.nsIWebProgressListener;
  let listeners = gListeners.get(browser) ?? new Set();
  return new Promise(resolve => {
    let listener = {
      QueryInterface: ChromeUtils.generateQI([
        "nsIWebProgressListener",
        "nsISupportsWeakReference",
      ]),
      onLocationChange(progress, _request, location, flags) {
        if (
          progress.isTopLevel &&
          !(flags & LOCATION_CHANGE_SAME_DOCUMENT) &&
          location.spec != "about:blank"
        ) {
          browser.removeProgressListener(listener);
          listeners.delete(listener);
          resolve();
        }
      },
    };
    listeners.add(listener);
    gListeners.set(browser, listeners);
    browser.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_LOCATION);
  });
}
