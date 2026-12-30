/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The commands for the tree of the page in the Inspector.

const MAX_HISTORY = 50;

// In pixels. At the left of a row there is room for its arrow and a few parents.
const SIDE_MARGIN = 40;
const SIDE_STEP = 40;

// For narrow views: a smaller indent than in markup.css, and long words that break,
// though not down to a letter in each line.
const COMPACT_STYLE = `
@media -moz-pref("browser.surfingkeys.enabled") and
    -moz-pref("browser.surfingkeys.compactTree") and (max-width: 700px) {
  .child {
    padding-left: 10005px;
  }
  .tag-line {
    min-width: 200px;
    overflow-wrap: anywhere;
  }
  .markup-tag-mutation-marker {
    left: calc(var(--markup-level, 1) * -5px);
  }
}`;

export function focusTree(markup) {
  markup.win.focus();
  markup.getContainer(markup._rootNode)?.elt.focus();
}

// Undo keeps nodes that were deleted, so these are not destroyed.
export function isAttached(node) {
  if (!node || node.isDestroyed()) {
    return false;
  }
  while (node.parentOrHost()) {
    node = node.parentOrHost();
  }
  return node.nodeType == Node.DOCUMENT_NODE;
}

// The document of the tree stays the same when the page changes.
const styled = new WeakSet();

export function addCompactStyle({ doc, win }) {
  if (styled.has(doc)) {
    return;
  }
  styled.add(doc);
  let sheet = new win.CSSStyleSheet();
  sheet.replaceSync(COMPACT_STYLE);
  doc.adoptedStyleSheets.push(sheet);
}

// The parts of the text of a row, one for each line.
function getLines({ editor }) {
  return Array.from(editor?.elt.getClientRects() ?? []);
}

// Scrolls sideways if the text of a row starts out of sight, or so far to the right
// that not much of it fits.
export function showStart(markup, container) {
  let [line] = container ? getLines(container) : [];
  let { clientWidth } = markup.doc.documentElement;
  if (
    line &&
    (line.left < SIDE_MARGIN ||
      (line.left > (clientWidth * 2) / 3 && line.right > clientWidth))
  ) {
    markup.win.scrollBy({ left: line.left - clientWidth / 4 });
  }
}

// DevTools itself only scrolls up and down to a node that it selects.
export async function showSelected(inspector) {
  let { markup, selection } = inspector;
  let { nodeFront } = selection;
  if (!markup || !nodeFront) {
    return;
  }
  let slotted = selection.isSlotted();
  await markup.showNode(nodeFront, { scroll: false, slotted });
  if (inspector.markup == markup) {
    showStart(markup, markup.getContainer(nodeFront, slotted));
  }
}

// Scrolls up or down, but not to the right edge of the whole tree, where each row
// ends.
export function scrollToRow({ win }, container, block) {
  let { scrollX } = win;
  container.tagLine.scrollIntoView({ block });
  win.scrollTo({ left: scrollX });
}

function navigate(markup, container) {
  markup.navigate(container);
  // Also if there is nowhere to go.
  showStart(markup, markup._selectedContainer);
}

// Selects a node and resolves once the tree shows it, since the next key starts
// from there.
export async function goTo({ markup, selection }, node) {
  if (!isAttached(node)) {
    return;
  }
  if (!markup.getContainer(node)?.visible) {
    await markup.showNode(node, { scroll: false });
  }
  let container = markup.getContainer(node);
  navigate(markup, container);
  if (container && selection.nodeFront != container.node) {
    selection.setNodeFront(container.node, { reason: "treepanel" });
  }
}

function getRows(markup) {
  let walker = markup._selectionWalker();
  walker.currentNode = walker.root;
  let rows = [];
  while (walker.nextNode()) {
    rows.push(walker.currentNode.container);
  }
  return rows;
}

/**
 * @param {MarkupContainer} container
 * @returns {MarkupContainer[]} It and its siblings, as far as they are visible.
 */
export function getSiblings(container) {
  return Array.from(
    container.elt.parentNode?.children ?? [],
    element => element.container
  ).filter(sibling => sibling?.visible);
}

function findBy(markup, step, count) {
  let walker = markup._selectionWalker();
  let container = null;
  for (; count > 0; count--) {
    let element = walker[step]();
    if (!element) {
      break;
    }
    ({ container } = element);
  }
  return container;
}

function navigateBy(markup, step, count) {
  navigate(markup, findBy(markup, step, count));
}

function findSibling(markup, offset) {
  let siblings = getSiblings(markup._selectedContainer);
  let index = siblings.indexOf(markup._selectedContainer);
  let last = siblings.length - 1;
  let target = Math.min(Math.max(index + offset, 0), last);
  return index == -1 || (target == index && Number.isFinite(offset))
    ? null
    : siblings[target];
}

function findPage(markup, step, pages) {
  let { height } = markup._selectedContainer.tagLine.getBoundingClientRect();
  let rows = Math.floor((markup.win.innerHeight * pages) / height) || 1;
  return findBy(markup, step, rows);
}

function findOnScreen(markup, getIndex) {
  let rows = getRows(markup).filter(({ tagLine }) => {
    let { top, bottom } = tagLine.getBoundingClientRect();
    return top >= 0 && bottom <= markup.win.innerHeight;
  });
  let last = rows.length - 1;
  return rows[Math.min(Math.max(getIndex(last), 0), last)];
}

// Where the keys lead that can also follow an operator.
const MOTIONS = {
  nextNode: (markup, count) => findBy(markup, "nextNode", count),
  previousNode: (markup, count) => findBy(markup, "previousNode", count),
  nextSibling: (markup, count) => findSibling(markup, count),
  previousSibling: (markup, count) => findSibling(markup, -count),
  firstSibling: markup => findSibling(markup, -Infinity),
  lastSibling: markup => findSibling(markup, Infinity),
  parentNode: (markup, count) => findBy(markup, "parentNode", count),
  firstNode: markup => getRows(markup)[0],
  lastNode: markup => getRows(markup).at(-1),
  nodeAtRow(markup, count) {
    let rows = getRows(markup);
    return rows[Math.min(count, rows.length) - 1];
  },
  halfPageDown: markup => findPage(markup, "nextNode", 0.5),
  halfPageUp: markup => findPage(markup, "previousNode", 0.5),
  pageDown: (markup, count) => findPage(markup, "nextNode", count),
  pageUp: (markup, count) => findPage(markup, "previousNode", count),
  topNode: (markup, count) => findOnScreen(markup, () => count - 1),
  middleNode: markup => findOnScreen(markup, last => Math.floor(last / 2)),
  bottomNode: (markup, count) => findOnScreen(markup, last => last - count + 1),
  jumpToNodeMark(markup, count, letter, keys) {
    let node = keys.marks.get(letter);
    let container = isAttached(node) && markup.getContainer(node);
    return container?.visible ? container : null;
  },
};

// What a command does in place of its own with a count, as in Vim.
export const COUNTED = Object.freeze({
  firstNode: "nodeAtRow",
  lastNode: "nodeAtRow",
  halfPageDown: "nextNode",
  halfPageUp: "previousNode",
});

// The rows from one to the other, without those that are within another one. A
// node around the selected one is left out, since it has more than these rows.
function getRange(markup, target) {
  let selected = markup._selectedContainer;
  let rows = getRows(markup);
  let [start, end] = [rows.indexOf(selected), rows.indexOf(target)].sort(
    (a, b) => a - b
  );
  let range = [];
  if (start == -1) {
    return range;
  }
  for (let row of rows.slice(start, end + 1)) {
    if (
      !range.at(-1)?.elt.contains(row.elt) &&
      (row == selected || !row.elt.contains(selected.elt))
    ) {
      range.push(row);
    }
  }
  return range;
}

/**
 * The nodes that a command is for.
 *
 * @param {object} inspector
 * @param {number} count How many siblings, from the selected node on.
 * @param {?object} motion
 *   From DevtoolsSequence. The nodes are then those up to where it leads.
 * @param {ToolboxKeys} keys
 * @returns {NodeFront[]} In the order of the tree.
 */
export function getNodes(inspector, count, motion, keys) {
  let { markup, selection } = inspector;
  let selected = markup._selectedContainer;
  if (selection.isSlotted()) {
    return [];
  }
  let containers;
  if (motion) {
    let { command, count: steps, argument, hasCount } = motion;
    let find = MOTIONS[(hasCount && COUNTED[command]) || command];
    let target = find(markup, steps, argument, keys);
    containers = target ? getRange(markup, target) : [];
  } else {
    let siblings = getSiblings(selected);
    let index = siblings.indexOf(selected);
    containers =
      index == -1 ? [selected] : siblings.slice(index, index + count);
  }
  return containers
    .filter(container => !container.isSlotted())
    .map(({ node }) => node)
    .filter(node => !node.isPseudoElement);
}

function collapseOrParent(markup, count) {
  for (; count > 0; count--) {
    let container = markup._selectedContainer;
    if (container.expanded) {
      markup.collapseNode(container.node);
    } else {
      navigateBy(markup, "parentNode", 1);
    }
  }
}

function expandOrNext(markup, count) {
  for (; count > 0; count--) {
    let container = markup._selectedContainer;
    if (!container.expanded && container.canExpand) {
      return markup
        ._expandContainer(container)
        .then(() => expandOrNext(markup, count - 1));
    }
    navigateBy(markup, "nextNode", 1);
  }
  return undefined;
}

async function expandLevels(markup, container, count) {
  await markup._expandContainer(container);
  if (count > 1) {
    let children = container.getChildContainers() ?? [];
    await Promise.all(
      children
        .filter(child => child.canExpand)
        .map(child => expandLevels(markup, child, count - 1))
    );
  }
}

function collapseLevels(markup, count) {
  markup.collapseNode(markup._selectedContainer.node);
  for (; count > 1; count--) {
    navigateBy(markup, "parentNode", 1);
    markup.collapseNode(markup._selectedContainer.node);
  }
}

function scrollTo({ markup }, block) {
  scrollToRow(markup, markup._selectedContainer, block);
  showStart(markup, markup._selectedContainer);
}

function scrollSideways({ markup }, left) {
  markup.win.scrollBy({ left });
}

function scrollHalfScreens(inspector, count) {
  let { clientWidth } = inspector.markup.doc.documentElement;
  scrollSideways(inspector, (count * clientWidth) / 2);
}

async function selectInDocument(inspector, selector) {
  let node = inspector.selection.nodeFront;
  while (node && node.nodeType != Node.DOCUMENT_NODE) {
    node = node.parentOrHost();
  }
  if (node) {
    await goTo(inspector, await node.walkerFront.querySelector(node, selector));
  }
}

async function goToResult(inspector, count, isReverse) {
  let { search, searchBox, selection } = inspector;
  for (; count > 0; count--) {
    await search.doFullTextSearch(searchBox.value, isReverse);
  }
  await goTo(inspector, selection.nodeFront);
  // This scrolls to what was found, which can be far from the start.
  inspector.markup._updateSearchResultsHighlightingInSelectedNode(
    selection.getSearchQuery()
  );
}

async function searchSimilar(inspector, count, isReverse) {
  let node = inspector.selection.nodeFront;
  if (!inspector.selection.isElementNode()) {
    return;
  }
  let classes = node.className.split(/\s+/).filter(Boolean);
  let query = [node.displayName, ...classes]
    .map(part => CSS.escape(part))
    .join(".");
  // So that the search goes on from the selected node.
  let command = inspector.commands.inspectorCommand;
  let fronts = await command.getAllInspectorFronts();
  let results = await Promise.all(
    fronts.map(({ walker }) => command.walkerSearch(walker, query))
  );
  command._searchQuery = query;
  command._currentIndex = results.flat().indexOf(node);
  inspector.searchBox.value = query;
  inspector.searchClearButton.hidden = false;
  await goToResult(inspector, count, isReverse);
}

// Those that return a promise hold back the keys that follow.
export const TREE_COMMANDS = {
  ...Object.fromEntries(
    Object.entries(MOTIONS).map(([name, find]) => [
      name,
      ({ markup }, ...args) => navigate(markup, find(markup, ...args)),
    ])
  ),
  collapseOrParent: ({ markup }, count) => collapseOrParent(markup, count),
  expandOrNext: ({ markup }, count) => expandOrNext(markup, count),
  headNode: inspector => selectInDocument(inspector, "head"),
  bodyNode: inspector => selectInDocument(inspector, "body"),
  nodeToCenter: inspector => scrollTo(inspector, "center"),
  nodeToTop: inspector => scrollTo(inspector, "start"),
  nodeToBottom: inspector => scrollTo(inspector, "end"),
  nodeToLeft(inspector) {
    let [line] = getLines(inspector.markup._selectedContainer);
    scrollSideways(inspector, line.left - SIDE_MARGIN);
  },
  nodeToRight(inspector) {
    let lines = getLines(inspector.markup._selectedContainer);
    let end = Math.max(...lines.map(({ right }) => right));
    let { clientWidth } = inspector.markup.doc.documentElement;
    scrollSideways(inspector, end - clientWidth);
  },
  scrollTreeLeft: (inspector, count) =>
    scrollSideways(inspector, -count * SIDE_STEP),
  scrollTreeRight: (inspector, count) =>
    scrollSideways(inspector, count * SIDE_STEP),
  halfScreenLeft: (inspector, count) => scrollHalfScreens(inspector, -count),
  halfScreenRight: (inspector, count) => scrollHalfScreens(inspector, count),
  toggleNode({ markup }, count) {
    let container = markup._selectedContainer;
    return container.expanded
      ? collapseLevels(markup, count)
      : expandLevels(markup, container, count);
  },
  expandNode: ({ markup }, count) =>
    expandLevels(markup, markup._selectedContainer, count),
  collapseNode: ({ markup }, count) => collapseLevels(markup, count),
  expandAll: ({ markup }) => markup.expandAll(markup._selectedContainer.node),
  collapseAll({ markup }) {
    markup.collapseAll(markup._selectedContainer.node);
  },
  expandTree: ({ markup }) => markup.expandAll(),
  collapseTree({ markup }) {
    let root = markup.getContainer(markup._rootNode);
    let html = root
      .getChildContainers()
      ?.find(container => container.node.isDocumentElement);
    if (html) {
      for (let child of html.getChildContainers() ?? []) {
        markup.collapseAll(child.node);
      }
      navigate(markup, html);
    }
  },
  previousSelection: (inspector, count, argument, keys) =>
    goTo(inspector, keys.history.go(-1, count)),
  nextSelection: (inspector, count, argument, keys) =>
    goTo(inspector, keys.history.go(1, count)),
  markNode(inspector, count, letter, keys) {
    if (inspector.selection.isNode()) {
      keys.marks.set(letter, inspector.selection.nodeFront);
    }
  },
  jumpToNodeMark: (inspector, count, letter, keys) =>
    goTo(inspector, keys.marks.get(letter)),
  followNodeLink({ markup }) {
    let link =
      markup._selectedContainer.tagLine.querySelector(".link[data-link]");
    markup.followAttributeLink(link?.dataset.type, link?.dataset.link);
  },
  openElementDefinition({ selection, toolbox }) {
    let location = selection.nodeFront?.customElementLocation;
    if (location) {
      let { url, line, column } = location;
      toolbox
        .viewSourceInDebugger(url, line, column, null, "show_custom_element")
        .catch(console.error);
    }
  },
  searchTree({ searchBox }) {
    searchBox.focus();
    searchBox.select();
  },
  nextResult: (inspector, count) => goToResult(inspector, count, false),
  previousResult: (inspector, count) => goToResult(inspector, count, true),
  nextSimilarNode: (inspector, count) => searchSimilar(inspector, count, false),
  previousSimilarNode: (inspector, count) =>
    searchSimilar(inspector, count, true),
  scrollPageToNode({ markup }) {
    markup.scrollNodeIntoView();
  },
  toggleNodeVisibility(inspector, count) {
    let toggle = inspector.selection.nodeFront.hidden
      ? "unhideNode"
      : "hideNode";
    let nodes = inspector.selection.isSlotted()
      ? [inspector.selection.nodeFront]
      : getNodes(inspector, count);
    for (let node of nodes) {
      node.walkerFront[toggle](node).catch(console.error);
    }
  },
};

// The mark ' is where the last of these started.
export const JUMPS = new Set([
  "firstNode",
  "lastNode",
  "nodeAtRow",
  "topNode",
  "middleNode",
  "bottomNode",
  "headNode",
  "bodyNode",
  "jumpToNodeMark",
  "nextResult",
  "previousResult",
  "nextSimilarNode",
  "previousSimilarNode",
]);

/**
 * The nodes that were selected, for going back and forward between them.
 */
export class SelectionHistory {
  #index = -1;
  #nodes = [];

  add(nodeFront) {
    if (!nodeFront || nodeFront == this.#nodes[this.#index]) {
      return;
    }
    this.#nodes.splice(this.#index + 1, Infinity, nodeFront);
    this.#nodes.splice(0, this.#nodes.length - MAX_HISTORY);
    this.#index = this.#nodes.length - 1;
  }

  go(step, count) {
    let found = null;
    for (let i = this.#index + step; count && this.#nodes[i]; i += step) {
      if (isAttached(this.#nodes[i])) {
        found = this.#nodes[i];
        this.#index = i;
        count--;
      }
    }
    return found;
  }
}
