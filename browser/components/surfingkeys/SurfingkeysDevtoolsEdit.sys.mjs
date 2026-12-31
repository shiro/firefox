/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  getNodes,
  getSiblings,
  goTo,
  scrollToRow,
} from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsTree.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  require: "resource://devtools/shared/loader/Loader.sys.mjs",
  showCopied:
    "moz-src:///browser/components/surfingkeys/SurfingkeysNotices.sys.mjs",
});

ChromeUtils.defineLazyGetter(lazy, "clipboard", () =>
  lazy.require("resource://devtools/shared/platform/clipboard.js")
);
ChromeUtils.defineLazyGetter(lazy, "cssConstants", () =>
  lazy.require("resource://devtools/shared/css/constants.js")
);
ChromeUtils.defineLazyGetter(lazy, "HTMLEditor", () =>
  lazy.require(
    "resource://devtools/client/inspector/markup/views/html-editor.js"
  )
);

const NEW_NODE = "<div></div>";
const EVENT_TIMEOUT = 1000;
const BEAUTIFY_PREF = "devtools.markup.beautifyOnCopy";

// Their text is not escaped in HTML.
const RAW_TEXT = ["SCRIPT", "STYLE"];

// For each markup view, what settles when its last undo or redo is done.
const steps = new WeakMap();

const isElement = node =>
  node.nodeType == Node.ELEMENT_NODE && !node.isPseudoElement;

const hasContent = node =>
  isElement(node) || node.nodeType == Node.DOCUMENT_FRAGMENT_NODE;

const isText = ({ nodeType }) =>
  nodeType == Node.TEXT_NODE || nodeType == Node.COMMENT_NODE;

const isReal = node => !node.isPseudoElement && !node.isNativeAnonymous;

const isReplaceable = ({ markup }, node) =>
  markup.isDeletable(node) && !["BODY", "HEAD"].includes(node.nodeName);

// What the menu of the tree allows for the selected node.
export function describe({ selection }) {
  let node = selection.nodeFront;
  let slotted = selection.isSlotted();
  let anonymous = selection.isNativeAnonymousNode();
  let element =
    !slotted && selection.isElementNode() && !selection.isPseudoElementNode();
  let fragment = !slotted && selection.isDocumentFragmentNode();
  let editable = element && !anonymous;
  return {
    node,
    slotted,
    element,
    fragment,
    editable,
    pasteable: !anonymous && (element || fragment),
    adjacent:
      editable &&
      !selection.isRoot() &&
      !selection.isBodyNode() &&
      !selection.isHeadNode(),
    child: editable && !(selection.isHTMLNode() && selection.isRoot()),
  };
}

// Resolves once the tree shows what the requests have changed: any change, or those
// of the nodes that come, move or go. Not later than after a while, since requests
// can also turn out to change nothing.
async function change(inspector, request, nodes) {
  let left = new Set(nodes);
  let { promise, resolve } = Promise.withResolvers();
  let onMutations = mutations => {
    for (let { added = [], removed = [] } of mutations) {
      [...added, ...removed].forEach(node => left.delete(node));
    }
    if (!left.size) {
      resolve();
    }
  };
  inspector.on("markupmutation", onMutations);
  let timer = inspector.panelWin.setTimeout(resolve, EVENT_TIMEOUT);
  try {
    let result = await request();
    await promise;
    return result;
  } finally {
    inspector.panelWin.clearTimeout(timer);
    inspector.off("markupmutation", onMutations);
  }
}

function toPlaces(nodes, parent, next) {
  return nodes.map((node, index) => ({
    node,
    parent,
    next: nodes[index + 1] ?? next,
  }));
}

function getPlaces(nodes) {
  return Promise.all(
    nodes.map(async node => {
      let next = await node.walkerFront.nextSibling(node);
      return {
        node,
        parent: node.parentNode(),
        next: next && isReal(next) ? next : null,
      };
    })
  );
}

async function getChildren(node) {
  let { nodes } = await node.walkerFront.children(node);
  return nodes.filter(isReal);
}

// So that they can be put back after they were removed.
function retain(nodes) {
  return Promise.all(nodes.map(node => node.walkerFront.retainNode(node)));
}

// The last one first, since it is where the one before it goes.
function putIn(places) {
  return Promise.all(
    places
      .toReversed()
      .map(({ node, parent, next }) =>
        node.walkerFront.insertBefore(node, parent, next)
      )
  );
}

function takeOut(nodes) {
  let groups = Map.groupBy(nodes, node => node.walkerFront);
  return Promise.all(
    Array.from(groups, ([walker, group]) => walker.removeNodes(group))
  );
}

// Selects the node that a change is about, unless something else than a removal has
// changed the selection since the change began, such as a click.
async function follow(inspector, before, cursor) {
  let { markup, selection } = inspector;
  let { nodeFront, reason } = selection;
  if (nodeFront == before || reason == "detached") {
    await goTo(inspector, cursor);
    let container = markup.getContainer(cursor);
    if (container) {
      scrollToRow(markup, container, "nearest");
    }
  }
}

// The selection moves in between, so that it is never on a node that goes away.
async function exchange(inspector, incoming, outgoing, cursor) {
  let { nodeFront } = inspector.selection;
  if (incoming.length) {
    let nodes = incoming.map(({ node }) => node);
    await change(inspector, () => putIn(incoming), nodes);
  }
  await follow(inspector, nodeFront, cursor);
  if (outgoing.length) {
    let nodes = outgoing.map(({ node }) => node);
    await change(inspector, () => takeOut(nodes), nodes);
  }
}

/**
 * Adds something that was already done to the undo history, as one step.
 *
 * @param {object} inspector
 * @param {Array} forth The arguments of exchange for redo.
 * @param {Array} back Those for undo.
 */
function record(inspector, forth, back) {
  let { markup } = inspector;
  let isNew = true;
  let run = args => {
    steps.set(markup, exchange(inspector, ...args).catch(console.error));
  };
  markup.undo.do(
    () => {
      if (!isNew) {
        run(forth);
      }
      isNew = false;
    },
    () => run(back)
  );
}

async function perform(inspector, forth, back) {
  await exchange(inspector, ...forth);
  record(inspector, forth, back);
}

async function travel({ markup }, step, count) {
  for (; count > 0; count--) {
    steps.delete(markup);
    if (!markup.undo[step]()) {
      return;
    }
    await steps.get(markup);
  }
}

// What DevTools selects when nodes go away: the next sibling, the previous one or
// the parent, also if only a text is left, which is then shown within the parent.
function getSurvivor(markup, nodes) {
  let first = markup.getContainer(nodes[0]);
  let last = markup.getContainer(nodes.at(-1));
  let before = getSiblings(first);
  let after = getSiblings(last);
  let survivor =
    after[after.indexOf(last) + 1] ?? before[before.indexOf(first) - 1];
  if (!survivor) {
    return nodes[0].parentNode();
  }
  let left = getSiblings(survivor).filter(({ node }) => !nodes.includes(node));
  return left.length == 1 && survivor.node.nodeType == Node.TEXT_NODE
    ? survivor.node.parentNode()
    : survivor.node;
}

async function htmlOf(markup, node) {
  switch (node.nodeType) {
    case Node.ELEMENT_NODE:
      return markup.getNodeOuterHTML(node);
    case Node.COMMENT_NODE:
    case Node.TEXT_NODE: {
      let longString = await node.getNodeValue();
      let value = await longString.string();
      if (node.nodeType == Node.COMMENT_NODE) {
        return `<!--${value}-->`;
      }
      return RAW_TEXT.includes(node.parentNode()?.nodeName.toUpperCase())
        ? value
        : value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
    }
    case Node.DOCUMENT_TYPE_NODE:
      return node.doctypeString;
    default:
      return null;
  }
}

function showCopiedNode({ markup }, node) {
  let container = markup.getContainer(node);
  if (container) {
    lazy.showCopied(container.tagLine);
  }
}

// Returns the first of the nodes that had something to copy.
async function putInClipboard(nodes, read) {
  let texts = await Promise.all(nodes.map(read));
  let first = nodes.find((_, index) => texts[index] != null);
  if (first) {
    lazy.clipboard.copyString(texts.filter(text => text != null).join("\n"));
  }
  return first;
}

async function copyEach(inspector, nodes, read) {
  let first = await putInClipboard(nodes, read);
  if (first) {
    showCopiedNode(inspector, first);
  }
}

async function insertHTML(inspector, node, position, html) {
  let parent = node;
  let next = null;
  if (position == "beforeBegin" || position == "afterEnd") {
    parent = node.parentNode();
    next = position == "afterEnd" ? (await getPlaces([node]))[0].next : node;
  } else if (position == "afterBegin") {
    next = (await getChildren(node))[0] ?? null;
  }
  let { nodes } = await change(inspector, () =>
    // eslint-disable-next-line no-unsanitized/method
    node.walkerFront.insertAdjacentHTML(node, position, html)
  );
  // In place of white space it returns the parent.
  nodes = nodes.filter(added => added != parent);
  await retain(nodes);
  return toPlaces(nodes, parent, next);
}

// Replaces nodes without a step in the undo history.
async function swapHTML(inspector, nodes, html) {
  let anchor = nodes.find(isElement);
  let { walkerFront } = anchor;
  let removed = await getPlaces(nodes);
  let { parent, next } = removed[nodes.indexOf(anchor)];
  let previous = await walkerFront.previousSibling(anchor);
  let survivor = getSurvivor(inspector.markup, nodes);
  await retain(nodes);
  await change(inspector, () => walkerFront.setOuterHTML(anchor, html));
  let children = await getChildren(parent);
  let added = children.slice(
    children.indexOf(previous) + 1,
    next ? children.indexOf(next) : undefined
  );
  await retain(added);
  let cursor = added[0] ?? survivor;
  await exchange(
    inspector,
    [],
    removed.filter(({ node }) => node != anchor),
    cursor
  );
  return { added: toPlaces(added, parent, next), removed, cursor };
}

async function replaceNodes(inspector, nodes, html) {
  let { added, removed, cursor } = await swapHTML(inspector, nodes, html);
  record(inspector, [added, removed, cursor], [removed, added, nodes[0]]);
}

// Calls back with the new HTML, or with null if it was left as it was.
function openEditor(inspector, node, html, keys, commit) {
  let { markup, selection } = inspector;
  markup.htmlEditor ??= new lazy.HTMLEditor(markup.doc);
  markup.htmlEditor.hide();
  markup.htmlEditor.show(markup.getContainer(node).tagLine, html);
  markup.htmlEditor.once("popuphidden", (isChanged, value) => {
    // As in DevTools, so that the tree has the keys again.
    markup.doc.documentElement.focus();
    // Another one if a click on it has closed the editor.
    let { nodeFront } = selection;
    let onCommitted = commit(isChanged ? value : null);
    keys.hold(
      nodeFront == node
        ? onCommitted
        : onCommitted.then(() => goTo(inspector, nodeFront))
    );
  });
}

async function editHTML(inspector, count, keys, motion) {
  let { markup, selection } = inspector;
  let nodes = getNodes(inspector, count, motion, keys);
  if (nodes.length == 1 && !isReplaceable(inspector, nodes[0])) {
    if (nodes[0] == selection.nodeFront && markup.canEditSelectedNodeHTML()) {
      markup.beginEditingHTML(nodes[0]);
    }
    return;
  }
  if (
    !nodes.some(isElement) ||
    !nodes.every(node => isReplaceable(inspector, node))
  ) {
    return;
  }
  let html = await Promise.all(nodes.map(node => htmlOf(markup, node)));
  await goTo(inspector, nodes[0]);
  openEditor(inspector, nodes[0], html.join("\n"), keys, async value => {
    if (value != null) {
      await replaceNodes(inspector, nodes, value);
    }
  });
}

async function insertNode(inspector, count, position, keys) {
  let { node, adjacent } = describe(inspector);
  if (!adjacent) {
    return;
  }
  let [added] = await insertHTML(inspector, node, position, NEW_NODE);
  if (!added) {
    return;
  }
  await goTo(inspector, added.node);
  // One step for the new node and what is made of it.
  openEditor(inspector, added.node, NEW_NODE, keys, async value => {
    let places = [added];
    let cursor = added.node;
    if (value != null || count > 1) {
      let html = (value ?? NEW_NODE).repeat(count);
      ({ added: places, cursor } = await swapHTML(inspector, [cursor], html));
    }
    if (places.length) {
      record(inspector, [places, [], cursor], [[], places, node]);
    }
  });
}

async function paste(inspector, count, position, allowed) {
  let info = describe(inspector);
  let content = lazy.clipboard.getText();
  if (!info[allowed] || !content?.trim()) {
    return;
  }
  let html = content.repeat(count);
  let added = await insertHTML(inspector, info.node, position, html);
  if (!added.length) {
    return;
  }
  let cursor = allowed == "adjacent" ? added[0].node : info.node;
  await follow(inspector, info.node, cursor);
  record(inspector, [added, [], cursor], [[], added, info.node]);
}

async function deleteNodes(inspector, count, keys, motion) {
  let { markup, selection } = inspector;
  if (!motion && !markup.isDeletable(selection.nodeFront)) {
    return;
  }
  let nodes = getNodes(inspector, count, motion, keys).filter(node =>
    markup.isDeletable(node)
  );
  if (!nodes.length) {
    return;
  }
  await putInClipboard(nodes, node => htmlOf(markup, node));
  let removed = await getPlaces(nodes);
  await retain(nodes);
  await perform(
    inspector,
    [[], removed, getSurvivor(markup, nodes)],
    [removed, [], nodes[0]]
  );
}

async function duplicateNode(inspector, count) {
  let { node, editable } = describe(inspector);
  if (!editable || inspector.selection.isRoot()) {
    return;
  }
  let { walkerFront } = node;
  let [{ parent, next }] = await getPlaces([node]);
  await change(inspector, () =>
    Promise.all(
      Array.from({ length: count }, () => walkerFront.duplicateNode(node))
    )
  );
  let children = await getChildren(parent);
  let index = children.indexOf(node) + 1;
  let copies = children.slice(index, index + count);
  await retain(copies);
  let added = toPlaces(copies, parent, next);
  record(inspector, [added, [], node], [[], added, node]);
}

async function moveTo(inspector, nodes, parent, next) {
  let from = await getPlaces(nodes);
  let to = toPlaces(nodes, parent, next);
  await retain(nodes);
  let { nodeFront } = inspector.selection;
  await perform(inspector, [to, [], nodeFront], [from, [], nodeFront]);
}

async function moveAmongSiblings(inspector, offset) {
  let { markup, selection } = inspector;
  let node = selection.nodeFront;
  if (selection.isSlotted() || !markup.getContainer(node)?.isDraggable()) {
    return;
  }
  let parent = node.parentNode();
  let real = await getChildren(parent);
  let elements = real.filter(n => n == node || n.nodeType == Node.ELEMENT_NODE);
  let at = elements.indexOf(node);
  let target =
    elements[Math.min(Math.max(at + offset, 0), elements.length - 1)];
  if (at == -1 || target == node) {
    return;
  }
  let next = offset < 0 ? target : (real[real.indexOf(target) + 1] ?? null);
  await moveTo(inspector, [node], parent, next);
}

// Those of the nodes that can move together, with their parent.
function getMovable(inspector, count, keys, motion) {
  let { markup } = inspector;
  let nodes = getNodes(inspector, count, motion, keys).filter(node =>
    markup.getContainer(node)?.isDraggable()
  );
  let parent = nodes[0]?.parentNode();
  return { parent, nodes: nodes.filter(node => node.parentNode() == parent) };
}

async function moveIn(inspector, count, keys, motion) {
  let { nodes, parent } = getMovable(inspector, count, keys, motion);
  if (!nodes.length) {
    return;
  }
  let real = await getChildren(parent);
  let previous = real
    .slice(0, real.indexOf(nodes[0]))
    .findLast(node => node.nodeType == Node.ELEMENT_NODE);
  if (previous) {
    await moveTo(inspector, nodes, previous, null);
  }
}

async function moveOut(inspector, count, keys, motion) {
  let { nodes, parent } = getMovable(inspector, count, keys, motion);
  let grandparent = parent?.parentNode();
  if (
    !grandparent ||
    parent.isShadowRoot ||
    parent.isDocumentElement ||
    ["BODY", "HEAD"].includes(parent.nodeName) ||
    grandparent.nodeType == Node.DOCUMENT_NODE
  ) {
    return;
  }
  let [{ next }] = await getPlaces([parent]);
  await moveTo(inspector, nodes, grandparent, next);
}

async function copyOuterHTML(inspector, count, keys, motion) {
  let { markup } = inspector;
  let nodes = getNodes(inspector, count, motion, keys);
  if (!nodes.length) {
    return;
  }
  if (nodes.length == 1 && Services.prefs.getBoolPref(BEAUTIFY_PREF, false)) {
    markup.copyOuterHTML();
    showCopiedNode(inspector, nodes[0]);
    return;
  }
  await copyEach(inspector, nodes, node => htmlOf(markup, node));
  // After a motion back, the start is where the cursor goes in Vim.
  if (motion) {
    await goTo(inspector, nodes[0]);
  }
}

function copyFrom(inspector, count, method) {
  let nodes = getNodes(inspector, count).filter(isElement);
  return copyEach(inspector, nodes, node => node[method]());
}

async function textOf({ markup, panelWin }, node) {
  if (isText(node)) {
    let longString = await node.getNodeValue();
    return longString.string();
  }
  let text = await markup.getNodeInnerHTML(node);
  if (!RAW_TEXT.includes(node.nodeName.toUpperCase())) {
    let parsed = new panelWin.DOMParser().parseFromString(
      `<template>${text}</template>`,
      "text/html"
    );
    text = parsed.querySelector("template").content.textContent;
  }
  return text;
}

/**
 * @param {object} container Of the markup view.
 * @param {string} name An attribute that the node has.
 * @param {string} [part]
 *   What to select in the field: the "attribute", its "value", or the value
 *   with its quotes, "quoted".
 */
export function openAttribute({ editor }, name, part = "attribute") {
  let element = editor.attrElements.get(name);
  element.editMode();
  let input = element.querySelector(".editable").inplaceEditor?.input;
  if (!input || part == "attribute") {
    return;
  }
  let start = name.length + 1;
  let end = input.value.length;
  if (part == "value") {
    start++;
    end--;
  }
  input.setSelectionRange(start, end);
}

function editAttribute(inspector, name, part) {
  let { node, editable } = describe(inspector);
  if (!editable) {
    return;
  }
  let container = inspector.markup.getContainer(node);
  if (name && container.editor.attrElements.has(name)) {
    openAttribute(container, name, part);
    return;
  }
  container.addAttribute();
  let input = container.editor.newAttr.inplaceEditor?.input;
  if (name && input) {
    input.value = `${name}=""`;
    input.setSelectionRange(input.value.length - 1, input.value.length - 1);
    input.dispatchEvent(
      new input.documentGlobal.Event("input", { bubbles: true })
    );
  }
}

function clickInPanel({ panelDoc }, id) {
  panelDoc.getElementById(id)?.click();
}

function toggleOverlay(inspector, type) {
  let { node, element } = describe(inspector);
  let { highlighters } = inspector;
  let display = element ? node.displayType : null;
  if (type == "flex") {
    return ["flex", "inline-flex"].includes(display)
      ? highlighters.toggleFlexboxHighlighter(node, "markup")
      : undefined;
  }
  let isGrid = [
    "grid",
    "inline-grid",
    "subgrid",
    "grid-lanes",
    "inline-grid-lanes",
  ].includes(display);
  return isGrid && highlighters.canGridHighlighterToggle(node)
    ? highlighters.toggleGridHighlighter(node, "markup")
    : undefined;
}

export const EDIT_COMMANDS = {
  editAttributes({ markup }) {
    let container = markup.getSelectedContainer();
    container.canFocus = true;
    container.focus();
  },
  addAttribute: inspector => editAttribute(inspector, null),
  editAttribute: (inspector, count, name) => editAttribute(inspector, name),
  editAttributeValue: (inspector, count, name) =>
    editAttribute(inspector, name, "value"),
  async addChildNode(inspector, count) {
    if (!inspector.canAddHTMLChild()) {
      return;
    }
    let { nodeFront } = inspector.selection;
    let html = NEW_NODE.repeat(count);
    let added = await insertHTML(inspector, nodeFront, "beforeEnd", html);
    await inspector.markup.expandNode(nodeFront);
    record(inspector, [added, [], nodeFront], [[], added, nodeFront]);
  },
  editHTML: (inspector, count, argument, keys, motion) =>
    editHTML(inspector, count, keys, motion),
  editTag(inspector) {
    let { node, editable } = describe(inspector);
    if (editable && !node.isDocumentElement) {
      let { tag } = inspector.markup.getContainer(node).editor;
      tag.dispatchEvent(
        new tag.documentGlobal.MouseEvent("dblclick", {
          bubbles: true,
        })
      );
    }
  },
  insertAfter: (inspector, count, argument, keys) =>
    insertNode(inspector, count, "afterEnd", keys),
  insertBefore: (inspector, count, argument, keys) =>
    insertNode(inspector, count, "beforeBegin", keys),
  deleteNode: (inspector, count, argument, keys, motion) =>
    deleteNodes(inspector, count, keys, motion),
  duplicateNode: (inspector, count) => duplicateNode(inspector, count),
  pasteAfter: (inspector, count) =>
    paste(inspector, count, "afterEnd", "adjacent"),
  pasteBefore: (inspector, count) =>
    paste(inspector, count, "beforeBegin", "adjacent"),
  pasteFirstChild: (inspector, count) =>
    paste(inspector, count, "afterBegin", "child"),
  pasteLastChild: (inspector, count) =>
    paste(inspector, count, "beforeEnd", "child"),
  replaceOuterHTML(inspector, count) {
    let { node, element, pasteable } = describe(inspector);
    let content = lazy.clipboard.getText();
    if (!element || !pasteable || !content?.trim()) {
      return undefined;
    }
    let nodes = getNodes(inspector, count);
    return nodes.every(other => isReplaceable(inspector, other))
      ? replaceNodes(inspector, nodes, content)
      : inspector.markup.updateNodeOuterHTML(node, content);
  },
  async replaceInnerHTML(inspector, count) {
    let { markup } = inspector;
    let content = lazy.clipboard.getText();
    if (!describe(inspector).pasteable || !content?.trim()) {
      return;
    }
    let nodes = getNodes(inspector, count).filter(
      node => isReal(node) && hasContent(node)
    );
    let old = await Promise.all(nodes.map(n => markup.getNodeInnerHTML(n)));
    markup.undo.startBatch();
    let updates = nodes.map((node, index) =>
      markup.updateNodeInnerHTML(node, content, old[index])
    );
    markup.undo.endBatch();
    await Promise.all(updates);
  },
  moveNodeDown: (inspector, count) => moveAmongSiblings(inspector, count),
  moveNodeUp: (inspector, count) => moveAmongSiblings(inspector, -count),
  moveNodeIn: (inspector, count, argument, keys, motion) =>
    moveIn(inspector, count, keys, motion),
  moveNodeOut: (inspector, count, argument, keys, motion) =>
    moveOut(inspector, count, keys, motion),
  undo: (inspector, count) => travel(inspector, "undo", count),
  redo: (inspector, count) => travel(inspector, "redo", count),
  copyOuterHTML: (inspector, count, argument, keys, motion) =>
    copyOuterHTML(inspector, count, keys, motion),
  async copyInnerHTML(inspector, count) {
    let { markup } = inspector;
    let nodes = getNodes(inspector, count).filter(hasContent);
    if (nodes.length == 1 && Services.prefs.getBoolPref(BEAUTIFY_PREF, false)) {
      markup.copyInnerHTML();
      showCopiedNode(inspector, nodes[0]);
      return;
    }
    await copyEach(inspector, nodes, node => markup.getNodeInnerHTML(node));
  },
  copyNodeText: (inspector, count) =>
    copyEach(
      inspector,
      getNodes(inspector, count).filter(
        node => hasContent(node) || isText(node)
      ),
      node => textOf(inspector, node)
    ),
  copySelector: (inspector, count) =>
    copyFrom(inspector, count, "getUniqueSelector"),
  copyCSSPath: (inspector, count) => copyFrom(inspector, count, "getCssPath"),
  copyXPath: (inspector, count) => copyFrom(inspector, count, "getXPath"),
  copyAttributeValue(inspector, count) {
    let focused = inspector.markup.doc.activeElement?.closest(".attreditor");
    let owner = focused?.closest("li.child")?.container.node;
    let nodes = getNodes(inspector, count).filter(isElement);
    return copyEach(inspector, nodes, node => {
      let { attributes } = node;
      let name =
        (owner == node ? focused.dataset.attr : null) ??
        (attributes.length == 1
          ? attributes[0].name
          : ["id", "class"].find(attr => node.hasAttribute(attr)));
      return name ? node.getAttribute(name) : null;
    });
  },
  copyNodeLink: (inspector, count) =>
    copyEach(inspector, getNodes(inspector, count), node => {
      let link = inspector.markup
        .getContainer(node)
        .tagLine.querySelector(
          ".link:is([data-type=uri], [data-type=cssresource], [data-type=jsresource])"
        )?.dataset.link;
      return link ? node.inspectorFront.resolveRelativeURL(link, node) : null;
    }),
  copyImageData(inspector) {
    let { node, element } = describe(inspector);
    let container = element && inspector.markup.getContainer(node);
    if (container && container.isPreviewable()) {
      container.copyImageDataUri();
      showCopiedNode(inspector, node);
    }
  },
  screenshotNode(inspector) {
    let { node, element } = describe(inspector);
    return element && node.isTreeDisplayed
      ? inspector.screenshotNode()
      : undefined;
  },
  pseudoClass(inspector, count, name) {
    if (!inspector.canTogglePseudoClassForSelectedNode()) {
      return undefined;
    }
    let pseudo = `:${name}`;
    let { PSEUDO_CLASSES, ELEMENT_SPECIFIC_PSEUDO_CLASSES } = lazy.cssConstants;
    let tag = inspector.selection.nodeFront.tagName?.toLowerCase();
    return PSEUDO_CLASSES.includes(pseudo) ||
      ELEMENT_SPECIFIC_PSEUDO_CLASSES[pseudo]?.has(tag)
      ? inspector.togglePseudoClass(pseudo)
      : undefined;
  },
  clearPseudoClasses(inspector) {
    let { node, element } = describe(inspector);
    return element ? node.walkerFront.clearPseudoClassLocks(node) : undefined;
  },
  toggleClassPanel: inspector => clickInPanel(inspector, "class-panel-toggle"),
  simulateLight: inspector =>
    clickInPanel(inspector, "color-scheme-emulation-light-toggle"),
  simulateDark: inspector =>
    clickInPanel(inspector, "color-scheme-emulation-dark-toggle"),
  simulatePrint(inspector) {
    if (inspector.commands.descriptorFront.isTabDescriptor) {
      clickInPanel(inspector, "print-emulation-enabled");
    }
  },
  pickColor(inspector) {
    inspector.eyeDropperButton?.click();
  },
  toggleGridOverlay: inspector => toggleOverlay(inspector, "grid"),
  toggleFlexboxOverlay: inspector => toggleOverlay(inspector, "flex"),
  breakOn(inspector, count, type) {
    let { node, element } = describe(inspector);
    return element &&
      node.mutationBreakpoints &&
      ["subtree", "attribute", "removal"].includes(type)
      ? inspector.markup.toggleMutationBreakpoint(type)
      : undefined;
  },
  async useInConsole(inspector, count, argument, { toolbox }) {
    let { nodeFront } = inspector.selection;
    await toolbox.openSplitConsole();
    let { hud } = toolbox.getPanel("webconsole");
    let { result } = await toolbox.commands.scriptCommand.execute(
      `{ let i = 0;
        while (window.hasOwnProperty("temp" + i) && i < 1000) {
          i++;
        }
        window["temp" + i] = $0;
        "temp" + i;
      }`,
      {
        selectedNodeActor: nodeFront.actorID,
        disableBreaks: true,
        preferConsoleCommandsOverLocalSymbols: true,
      }
    );
    hud.setInputValue(result);
    inspector.emit("console-var-ready");
  },
  async showDOMProperties(inspector, count, argument, { toolbox }) {
    await toolbox.openSplitConsole();
    let { hud } = toolbox.getPanel("webconsole");
    hud.ui.wrapper.dispatchEvaluateExpression("inspect($0, true)");
  },
  async showAccessibilityProperties(inspector, count, argument, { toolbox }) {
    let { selection } = inspector;
    if (!selection.isElementNode() && !selection.isTextNode()) {
      return;
    }
    let { nodeFront } = selection;
    let panel = await toolbox.selectTool("accessibility");
    let onSelected = panel.once("new-accessible-front-selected");
    panel.selectAccessibleForNode(nodeFront, "inspector-context-menu");
    await onSelected;
  },
};

export const REPEATABLE = new Set([
  "deleteNode",
  "duplicateNode",
  "pasteAfter",
  "pasteBefore",
  "pasteFirstChild",
  "pasteLastChild",
  "replaceOuterHTML",
  "replaceInnerHTML",
  "moveNodeDown",
  "moveNodeUp",
  "moveNodeIn",
  "moveNodeOut",
]);
