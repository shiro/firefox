/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  require: "resource://devtools/shared/loader/Loader.sys.mjs",
});

ChromeUtils.defineLazyGetter(lazy, "clipboard", () =>
  lazy.require("resource://devtools/shared/platform/clipboard.js")
);
ChromeUtils.defineLazyGetter(lazy, "cssConstants", () =>
  lazy.require("resource://devtools/shared/css/constants.js")
);

const NEW_NODE = "<div></div>";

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

function select(inspector, nodeFront) {
  inspector.selection.setNodeFront(nodeFront, { reason: "treepanel" });
}

function reveal(markup, node) {
  markup.getContainer(node)?.tagLine.scrollIntoView({ block: "nearest" });
}

async function htmlOf(markup, node) {
  switch (node.nodeType) {
    case Node.ELEMENT_NODE:
      return markup.getNodeOuterHTML(node);
    case Node.COMMENT_NODE:
    case Node.TEXT_NODE: {
      let longString = await node.getNodeValue();
      let value = await longString.string();
      return node.nodeType == Node.COMMENT_NODE ? `<!--${value}-->` : value;
    }
    default:
      return "";
  }
}

async function insertNode(inspector, position) {
  let { markup } = inspector;
  let { node, adjacent } = describe(inspector);
  if (!adjacent) {
    return;
  }
  let onMutations = inspector.once("markupmutation");
  let { nodes } = await markup.insertAdjacentHTMLToNode(
    node,
    position,
    NEW_NODE
  );
  await onMutations;
  let added = nodes.find(n => n.nodeType == Node.ELEMENT_NODE);
  if (added) {
    let onUpdated = inspector.once("inspector-updated");
    select(inspector, added);
    await onUpdated;
    markup.beginEditingHTML(added);
  }
}

function paste(inspector, count, position, allowed) {
  let info = describe(inspector);
  let content = lazy.clipboard.getText();
  if (!info[allowed] || !content?.trim()) {
    return undefined;
  }
  return inspector.markup.insertAdjacentHTMLToNode(
    info.node,
    position,
    content.repeat(count)
  );
}

async function deleteNodes(inspector, count) {
  let { markup } = inspector;
  if (describe(inspector).slotted) {
    return;
  }
  let selected = markup.getSelectedContainer();
  let siblings = Array.from(
    selected.elt.parentNode.children,
    element => element.container
  ).filter(container => container?.visible);
  let index = siblings.indexOf(selected);
  let nodes = (index == -1 ? [selected] : siblings.slice(index, index + count))
    .map(container => container.node)
    .filter(node => markup.isDeletable(node));
  if (!nodes.length || nodes[0] != selected.node) {
    return;
  }
  let html = await Promise.all(nodes.map(node => htmlOf(markup, node)));
  lazy.clipboard.copyString(html.join("\n"));
  let onMutations = inspector.once("markupmutation");
  // The selected one last, so that the selection moves past all of them.
  for (let node of nodes.reverse()) {
    markup.deleteNode(node);
  }
  await onMutations;
}

async function moveTo(inspector, node, parent, sibling, oldSibling) {
  let { markup } = inspector;
  let oldParent = node.parentNode();
  await node.walkerFront.retainNode(node);
  let onMutations = inspector.once("markupmutation");
  markup.undo.do(
    () => {
      node.walkerFront.insertBefore(node, parent, sibling).catch(console.error);
    },
    () => {
      node.walkerFront
        .insertBefore(node, oldParent, oldSibling)
        .catch(console.error);
    }
  );
  await onMutations;
  await markup.expandNode(parent);
  if (inspector.selection.nodeFront != node) {
    select(inspector, node);
  }
  reveal(markup, node);
}

async function moveNode(inspector, count, direction) {
  let node = inspector.selection.nodeFront;
  if (
    describe(inspector).slotted ||
    !inspector.markup.getContainer(node)?.isDraggable()
  ) {
    return;
  }
  let parent = node.parentNode();
  let { nodes } = await node.walkerFront.children(parent);
  let real = nodes.filter(n => !n.isPseudoElement && !n.isNativeAnonymous);
  let index = real.indexOf(node);
  if (index == -1) {
    return;
  }
  let elements = real.filter(n => n == node || n.nodeType == Node.ELEMENT_NODE);
  let at = elements.indexOf(node);
  let oldSibling = real[index + 1] ?? null;

  if (direction == "up" || direction == "down") {
    let step = direction == "up" ? -count : count;
    let target =
      elements[Math.min(Math.max(at + step, 0), elements.length - 1)];
    if (target == node) {
      return;
    }
    let sibling =
      direction == "up" ? target : (real[real.indexOf(target) + 1] ?? null);
    await moveTo(inspector, node, parent, sibling, oldSibling);
    return;
  }

  if (direction == "in") {
    let previous = elements[at - 1];
    if (!previous) {
      return;
    }
    await inspector.markup.expandNode(previous);
    await moveTo(inspector, node, previous, null, oldSibling);
  } else {
    let grandparent = parent.parentNode();
    if (
      parent.isShadowRoot ||
      parent.isDocumentElement ||
      ["BODY", "HEAD"].includes(parent.nodeName) ||
      !grandparent ||
      grandparent.nodeType == Node.DOCUMENT_NODE
    ) {
      return;
    }
    let around = await node.walkerFront.children(grandparent);
    let after = around.nodes.filter(n => !n.isPseudoElement);
    await moveTo(
      inspector,
      node,
      grandparent,
      after[after.indexOf(parent) + 1] ?? null,
      oldSibling
    );
  }
  if (count > 1) {
    await moveNode(inspector, count - 1, direction);
  }
}

function copyFrom(inspector, method) {
  let { node, element } = describe(inspector);
  return element
    ? node[method]().then(text => lazy.clipboard.copyString(text))
    : undefined;
}

async function copyNodeText(inspector) {
  let { markup, selection, panelWin } = inspector;
  let { node, element, fragment } = describe(inspector);
  let text;
  if (selection.isTextNode() || selection.isCommentNode()) {
    let longString = await node.getNodeValue();
    text = await longString.string();
  } else if (element || fragment) {
    text = await markup.getNodeInnerHTML(node);
    // Their text is not escaped in the HTML.
    if (!["SCRIPT", "STYLE"].includes(node.nodeName.toUpperCase())) {
      let parsed = new panelWin.DOMParser().parseFromString(
        `<template>${text}</template>`,
        "text/html"
      );
      text = parsed.querySelector("template").content.textContent;
    }
  } else {
    return;
  }
  lazy.clipboard.copyString(text);
}

function editAttribute(inspector, name) {
  let { node, editable } = describe(inspector);
  if (!editable) {
    return;
  }
  let container = inspector.markup.getContainer(node);
  if (name && container.editor.attrElements.has(name)) {
    container.editAttribute(name);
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
  addChildNode: inspector =>
    inspector.canAddHTMLChild() ? inspector.addNode() : undefined,
  editHTML({ markup, selection }) {
    if (!selection.isSlotted() && markup.canEditSelectedNodeHTML()) {
      markup.beginEditingHTML(selection.nodeFront);
    }
  },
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
  insertAfter: inspector => insertNode(inspector, "afterEnd"),
  insertBefore: inspector => insertNode(inspector, "beforeBegin"),
  deleteNode: (inspector, count) => deleteNodes(inspector, count),
  duplicateNode(inspector, count) {
    let { node, editable } = describe(inspector);
    if (!editable || inspector.selection.isRoot()) {
      return undefined;
    }
    return Promise.all(
      Array.from({ length: count }, () => node.walkerFront.duplicateNode(node))
    );
  },
  pasteAfter: (inspector, count) =>
    paste(inspector, count, "afterEnd", "adjacent"),
  pasteBefore: (inspector, count) =>
    paste(inspector, count, "beforeBegin", "adjacent"),
  pasteFirstChild: (inspector, count) =>
    paste(inspector, count, "afterBegin", "child"),
  pasteLastChild: (inspector, count) =>
    paste(inspector, count, "beforeEnd", "child"),
  replaceOuterHTML(inspector) {
    let { node, element, pasteable } = describe(inspector);
    let content = lazy.clipboard.getText();
    return element && pasteable && content?.trim()
      ? inspector.markup.updateNodeOuterHTML(node, content)
      : undefined;
  },
  async replaceInnerHTML(inspector) {
    let { node, pasteable } = describe(inspector);
    let content = lazy.clipboard.getText();
    if (pasteable && content?.trim()) {
      let oldContent = await inspector.markup.getNodeInnerHTML(node);
      await inspector.markup.updateNodeInnerHTML(node, content, oldContent);
    }
  },
  moveNodeDown: (inspector, count) => moveNode(inspector, count, "down"),
  moveNodeUp: (inspector, count) => moveNode(inspector, count, "up"),
  moveNodeIn: (inspector, count) => moveNode(inspector, count, "in"),
  moveNodeOut: (inspector, count) => moveNode(inspector, count, "out"),
  undo({ markup }, count) {
    while (count-- > 0 && markup.undo.undo()) {
      // Until there is nothing left to undo.
    }
  },
  redo({ markup }, count) {
    while (count-- > 0 && markup.undo.redo()) {
      // Until there is nothing left to redo.
    }
  },
  copyOuterHTML(inspector) {
    if (describe(inspector).element) {
      inspector.markup.copyOuterHTML();
    }
  },
  copyInnerHTML(inspector) {
    let { element, fragment } = describe(inspector);
    if (element || fragment) {
      inspector.markup.copyInnerHTML();
    }
  },
  copyNodeText: inspector => copyNodeText(inspector),
  copySelector: inspector => copyFrom(inspector, "getUniqueSelector"),
  copyCSSPath: inspector => copyFrom(inspector, "getCssPath"),
  copyXPath: inspector => copyFrom(inspector, "getXPath"),
  copyAttributeValue(inspector) {
    let { node, element } = describe(inspector);
    if (!element) {
      return;
    }
    let { markup } = inspector;
    let focused = markup.doc.activeElement?.closest(".attreditor");
    if (focused?.closest("li.child")?.container.node != node) {
      focused = null;
    }
    let { attributes } = node;
    let name =
      focused?.dataset.attr ??
      (attributes.length == 1
        ? attributes[0].name
        : ["id", "class"].find(attr => node.hasAttribute(attr)));
    if (name) {
      lazy.clipboard.copyString(node.getAttribute(name));
    }
  },
  async copyNodeLink(inspector) {
    let { node } = describe(inspector);
    let link = inspector.markup
      .getSelectedContainer()
      .tagLine.querySelector(
        ".link:is([data-type=uri], [data-type=cssresource], [data-type=jsresource])"
      )?.dataset.link;
    if (link) {
      lazy.clipboard.copyString(
        await node.inspectorFront.resolveRelativeURL(link, node)
      );
    }
  },
  copyImageData(inspector) {
    let { node, element } = describe(inspector);
    let container = element && inspector.markup.getContainer(node);
    if (container && container.isPreviewable()) {
      container.copyImageDataUri();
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
