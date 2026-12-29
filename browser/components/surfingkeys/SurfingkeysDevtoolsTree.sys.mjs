/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The commands for the tree of the page in the Inspector.

const MAX_HISTORY = 50;

export function focusTree(markup) {
  markup.win.focus();
  markup.getContainer(markup._rootNode)?.elt.focus();
}

function navigateBy(markup, step, count) {
  let walker = markup._selectionWalker();
  let container = null;
  for (; count > 0; count--) {
    let element = walker[step]();
    if (!element) {
      break;
    }
    ({ container } = element);
  }
  markup.navigate(container);
}

function goToSibling(markup, getIndex) {
  let selected = markup._selectedContainer;
  let siblings = Array.from(
    selected.elt.parentNode.children,
    element => element.container
  ).filter(container => container?.visible);
  let index = siblings.indexOf(selected);
  if (index != -1) {
    index = getIndex(index, siblings.length - 1);
    markup.navigate(
      siblings[Math.min(Math.max(index, 0), siblings.length - 1)]
    );
  }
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
    if (!container.expanded && container.hasChildren) {
      return markup
        ._expandContainer(container)
        .then(() => expandOrNext(markup, count - 1));
    }
    navigateBy(markup, "nextNode", 1);
  }
  return undefined;
}

function halfPage(markup, step) {
  let { height } = markup._selectedContainer.tagLine.getBoundingClientRect();
  let rows = Math.floor(markup.win.innerHeight / 2 / height) || 1;
  navigateBy(markup, step, rows);
}

function scrollTo(markup, block) {
  markup._selectedContainer.tagLine.scrollIntoView({ block });
}

function select(inspector, nodeFront) {
  if (nodeFront && !nodeFront.isDestroyed()) {
    inspector.selection.setNodeFront(nodeFront, { reason: "treepanel" });
  }
}

async function selectInDocument(inspector, selector) {
  let node = inspector.selection.nodeFront;
  while (node && node.nodeType != Node.DOCUMENT_NODE) {
    node = node.parentOrHost();
  }
  if (node) {
    select(inspector, await node.walkerFront.querySelector(node, selector));
  }
}

async function searchSimilar(inspector, isReverse) {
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
  if (isReverse) {
    inspector.search.findPrev();
  } else {
    inspector.search.findNext();
  }
}

// Those that return a promise hold back the keys that follow.
export const TREE_COMMANDS = {
  nextNode: ({ markup }, count) => navigateBy(markup, "nextNode", count),
  previousNode: ({ markup }, count) =>
    navigateBy(markup, "previousNode", count),
  collapseOrParent: ({ markup }, count) => collapseOrParent(markup, count),
  expandOrNext: ({ markup }, count) => expandOrNext(markup, count),
  nextSibling: ({ markup }, count) =>
    goToSibling(markup, index => index + count),
  previousSibling: ({ markup }, count) =>
    goToSibling(markup, index => index - count),
  firstSibling: ({ markup }) => goToSibling(markup, () => 0),
  lastSibling: ({ markup }) => goToSibling(markup, (index, last) => last),
  parentNode: ({ markup }, count) => navigateBy(markup, "parentNode", count),
  firstNode({ markup }) {
    let root = markup.getContainer(markup._rootNode);
    markup.navigate(root.children.firstChild?.container);
  },
  lastNode: ({ markup }) => navigateBy(markup, "nextNode", Infinity),
  headNode: inspector => selectInDocument(inspector, "head"),
  bodyNode: inspector => selectInDocument(inspector, "body"),
  halfPageDown: ({ markup }) => halfPage(markup, "nextNode"),
  halfPageUp: ({ markup }) => halfPage(markup, "previousNode"),
  nodeToCenter: ({ markup }) => scrollTo(markup, "center"),
  nodeToTop: ({ markup }) => scrollTo(markup, "start"),
  nodeToBottom: ({ markup }) => scrollTo(markup, "end"),
  toggleNode({ markup }) {
    let { expanded, node } = markup._selectedContainer;
    return expanded ? markup.collapseNode(node) : markup.expandNode(node);
  },
  expandNode: ({ markup }) => markup.expandNode(markup._selectedContainer.node),
  collapseNode: ({ markup }) =>
    markup.collapseNode(markup._selectedContainer.node),
  expandAll: ({ markup }) => markup.expandAll(markup._selectedContainer.node),
  collapseAll({ markup }) {
    markup.collapseAll(markup._selectedContainer.node);
  },
  collapseTree({ markup }) {
    let root = markup.getContainer(markup._rootNode);
    let html = root
      .getChildContainers()
      ?.find(container => container.node.isDocumentElement);
    if (html) {
      for (let child of html.getChildContainers() ?? []) {
        markup.collapseAll(child.node);
      }
      markup.navigate(html);
    }
  },
  previousSelection: (inspector, count, argument, keys) =>
    select(inspector, keys.history.go(-1, count)),
  nextSelection: (inspector, count, argument, keys) =>
    select(inspector, keys.history.go(1, count)),
  markNode(inspector, count, letter, keys) {
    if (inspector.selection.isNode()) {
      keys.marks.set(letter, inspector.selection.nodeFront);
    }
  },
  jumpToNodeMark: (inspector, count, letter, keys) =>
    select(inspector, keys.marks.get(letter)),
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
  nextResult(inspector) {
    inspector.search.findNext();
  },
  previousResult(inspector) {
    inspector.search.findPrev();
  },
  nextSimilarNode: inspector => searchSimilar(inspector, false),
  previousSimilarNode: inspector => searchSimilar(inspector, true),
  scrollPageToNode({ markup }) {
    markup.scrollNodeIntoView();
  },
  toggleNodeVisibility({ markup }) {
    let { node } = markup._selectedContainer;
    let toggle = node.hidden ? "unhideNode" : "hideNode";
    node.walkerFront[toggle](node).catch(console.error);
  },
};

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
      if (!this.#nodes[i].isDestroyed()) {
        found = this.#nodes[i];
        this.#index = i;
        count--;
      }
    }
    return found;
  }
}
