/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  COMMANDS,
  DESCRIPTIONS,
  adoptTabs,
  getWindows,
  jumpToMark,
  selectTab,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysCommands.sys.mjs";
import { buildKeymap } from "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs";
import { Surfingkeys } from "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs";
import { PlacesUtils } from "resource://gre/modules/PlacesUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  ContextualIdentityService:
    "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
  HintSession:
    "moz-src:///browser/components/surfingkeys/SurfingkeysParent.sys.mjs",
  SessionStore:
    "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  Tabbrowser: "moz-src:///browser/components/tabbrowser/Tabbrowser.sys.mjs",
});

const FOLDER_ICON = "chrome://global/skin/icons/folder.svg";
const WINDOW_ICON = "chrome://browser/skin/window.svg";

/**
 * @typedef {object} Item An entry of a list.
 * @property {string} title Shown first.
 * @property {string} [detail] Shown after the title.
 * @property {string} [url] Opened if there is no pick function.
 * @property {string} [icon] A URL.
 * @property {string} [keywords] More text that the search looks at.
 * @property {boolean} [isFixed] Listed whatever the search is.
 * @property {(argument: string) => any} [pick]
 *   May return options for SurfingkeysUrlbar.open to go on with another list.
 */

const getKeys = () =>
  Object.groupBy(
    Object.entries(buildKeymap(Surfingkeys.config)),
    ([, command]) => command
  );

/**
 * The native commands with the user's keys for them.
 *
 * @returns {{name: string, description: string, keys: string[]}[]}
 */
export function describeCommands() {
  let keys = getKeys();
  return Object.entries(DESCRIPTIONS).map(([name, description]) => ({
    name,
    description,
    keys: (keys[name] ?? []).map(([key]) => key),
  }));
}

const tabItem = (tab, pick) => ({
  title: tab.label,
  url: tab.linkedBrowser.currentURI.displaySpec,
  icon: tab.getAttribute("image"),
  pick,
});

function getOtherTabs(win) {
  return getWindows(win)
    .flatMap(({ gBrowser }) => gBrowser.tabs)
    .filter(tab => !tab.pinned && !(tab.documentGlobal == win && tab.selected));
}

function closeTabs(tabs) {
  let byWindow = Map.groupBy(tabs, tab => tab.documentGlobal);
  for (let [{ gBrowser }, own] of byWindow) {
    if (
      gBrowser.warnAboutClosingTabs(
        own.length,
        lazy.Tabbrowser.closingTabsEnum.MULTI_SELECTED
      )
    ) {
      gBrowser.removeTabs(own);
    }
  }
}

function matchAll(tabs, tokens, label, run) {
  let items = tabs.map(tab => tabItem(tab, () => run([tab])));
  let matching = tabs.filter((_, index) => matches(items[index], tokens));
  if (matching.length > 1) {
    items.unshift({
      title: `${label} (${matching.length})`,
      isFixed: true,
      pick: () => run(matching.filter(tab => tab.isConnected)),
    });
  }
  return items;
}

export function matches({ title, detail, url, keywords, isFixed }, tokens) {
  let text = [title, detail, url, keywords].join(" ").toLowerCase();
  return isFixed || tokens.every(token => text.includes(token));
}

const { bookmarks } = PlacesUtils;
const getTitle = node =>
  PlacesUtils.isRootItem(node.guid)
    ? bookmarks.getLocalizedTitle(node)
    : node.title;

const isFolder = node => node.type == PlacesUtils.TYPE_X_MOZ_PLACE_CONTAINER;

// Yields everything below a folder with the names of the folders on the way.
function* walk(folder, path = []) {
  for (let node of folder.children ?? []) {
    yield { node, path };
    if (isFolder(node)) {
      yield* walk(node, [...path, getTitle(node)]);
    }
  }
}

const EMPTY_ROOTS = new Set([bookmarks.mobileGuid, bookmarks.unfiledGuid]);
const getTree = async guid => {
  let tree = await PlacesUtils.promiseBookmarksTree(guid);
  if (guid == bookmarks.rootGuid) {
    tree.children = tree.children.filter(
      node =>
        node.guid != bookmarks.tagsGuid &&
        (node.children || !EMPTY_ROOTS.has(node.guid))
    );
  }
  return tree;
};

/**
 * What the URL bar can list for a command, by name. Restrict is the search mode
 * that it is shown in, a name from RESTRICT_TOKENS. It can't be the one for
 * bookmarks, where the view expects results of its own.
 *
 * @type {{[name: string]: {
 *   restrict: string,
 *   getItems: (win: Window, options: object) => Item[]|Promise<Item[]>
 * }}}
 */
export const LISTS = {
  closedTabs: {
    restrict: "HISTORY",
    getItems(win) {
      let seen = new Set();
      let items = [];
      for (let { title, image, state } of lazy.SessionStore.getClosedTabData(
        win
      )) {
        let { url } = state.entries.at(state.index - 1) ?? {};
        if (url && !seen.has(url)) {
          seen.add(url);
          items.push({ title, url, icon: image });
        }
      }
      return items;
    },
  },

  containers: {
    restrict: "ACTION",
    getItems(win) {
      return lazy.ContextualIdentityService.getPublicIdentities().map(
        ({ userContextId }) => ({
          title:
            lazy.ContextualIdentityService.getUserContextLabel(userContextId),
          pick: () =>
            lazy.HintSession.start(win.gBrowser.selectedBrowser, {
              action: "container",
              filter: "links",
              userContextId,
            }),
        })
      );
    },
  },

  commands: {
    restrict: "ACTION",
    getItems(win) {
      let items = describeCommands()
        .filter(({ name }) => Object.hasOwn(COMMANDS, name))
        .filter(({ name }) => !/Mark$|MarkInNewTab$/.test(name))
        .map(({ name, description, keys }) => ({
          title: description,
          detail: keys.join("  "),
          keywords: name,
          pick: () => Surfingkeys.run(win, name),
        }));
      for (let [name, title] of [
        ["clearHistory", "Forget the past searches (find) or commands (cmd)"],
        ["createSession", "Save all tabs as a session"],
        ["deleteSession", "Delete a saved session"],
      ]) {
        items.push({
          title,
          detail: `${name} <name>`,
          command: name,
          pick: argument =>
            argument && Surfingkeys.askAddon(name, { name: argument }),
        });
      }
      return items;
    },
  },

  marks: {
    restrict: "ACTION",
    async getItems(win) {
      let marks = await Surfingkeys.askAddon("getMarks");
      return Object.entries(marks ?? {}).map(([mark, { url }]) => ({
        title: mark,
        url: String(url),
        pick: () => jumpToMark(win, mark, false),
      }));
    },
  },

  sessions: {
    restrict: "HISTORY",
    async getItems() {
      let sessions = await Surfingkeys.askAddon("getSessions");
      return (sessions ?? []).map(({ name, count }) => ({
        title: String(name),
        detail: `${count} tabs`,
        icon: WINDOW_ICON,
        pick: () => Surfingkeys.askAddon("openSession", { name }),
      }));
    },
  },

  tabHistory: {
    restrict: "HISTORY",
    getItems({ gBrowser }) {
      let { sessionHistory } = gBrowser.selectedBrowser.browsingContext;
      return Array.from({ length: sessionHistory?.count ?? 0 }, (_, index) => {
        let { title, URI } = sessionHistory.getEntryAtIndex(index);
        return {
          title: title || URI.displaySpec,
          url: URI.displaySpec,
          isCurrent: index == sessionHistory.index,
          pick: () => gBrowser.selectedBrowser.gotoIndex(index),
        };
      })
        .filter(({ isCurrent }) => !isCurrent)
        .reverse();
    },
  },

  windows: {
    restrict: "OPENPAGE",
    getItems(win) {
      let tab = win.gBrowser.selectedTab;
      let items = getWindows(win)
        .filter(other => other != win)
        .map(other => ({
          title: other.gBrowser.selectedTab.label,
          detail: other.gBrowser.tabs.length.toString(),
          keywords: other.gBrowser.tabs.map(({ label }) => label).join(" "),
          icon: WINDOW_ICON,
          pick() {
            adoptTabs(other, [tab]);
            selectTab(other.gBrowser.tabs.at(-1));
          },
        }));
      return [
        ...items,
        {
          title: "New window",
          icon: WINDOW_ICON,
          isFixed: true,
          pick: () => COMMANDS.moveTabToNewWindow(win),
        },
      ];
    },
  },

  closeTabs: {
    restrict: "OPENPAGE",
    getItems: (win, { tokens }) =>
      matchAll(getOtherTabs(win), tokens, "Close all matching tabs", closeTabs),
  },

  gatherTabs: {
    restrict: "OPENPAGE",
    getItems: (win, { tokens }) =>
      matchAll(
        getOtherTabs(win).filter(tab => tab.documentGlobal != win),
        tokens,
        "Move all matching tabs here",
        tabs => adoptTabs(win, tabs)
      ),
  },

  bookmarks: {
    restrict: "ACTION",
    async getItems(_win, { folders = [bookmarks.rootGuid], newTab, tokens }) {
      let open = guids => ({ list: "bookmarks", folders: guids, newTab });
      let tree = await getTree(folders.at(-1));
      let nodes = tokens.length
        ? Array.from(walk(tree))
        : (tree.children ?? []).map(node => ({ node, path: [] }));
      let items = nodes.map(({ node, path }) =>
        isFolder(node)
          ? {
              title: getTitle(node),
              detail: path.join(" / "),
              icon: FOLDER_ICON,
              pick: () => open([...folders, node.guid]),
            }
          : { title: node.title || node.uri, url: node.uri }
      );
      items = items.filter(({ title }) => title);
      if (folders.length > 1) {
        items.unshift({
          title: "..",
          icon: FOLDER_ICON,
          isFixed: true,
          pick: () => open(folders.slice(0, -1)),
        });
      }
      return items;
    },
  },

  bookmarkFolders: {
    restrict: "ACTION",
    async getItems({ gBrowser }) {
      let url = gBrowser.currentURI.spec;
      let title = gBrowser.selectedBrowser.contentTitle || url;
      return Array.from(walk(await getTree(bookmarks.rootGuid)))
        .filter(({ node }) => isFolder(node))
        .map(({ node, path }) => ({
          title: getTitle(node),
          detail: path.join(" / "),
          icon: FOLDER_ICON,
          pick: () => bookmarks.insert({ parentGuid: node.guid, title, url }),
        }));
    },
  },

  // Links from the user's own settings, see Front.openOmnibar in Surfingkeys.
  links: {
    restrict: "HISTORY",
    getItems: (_win, { links }) => links,
  },
};
