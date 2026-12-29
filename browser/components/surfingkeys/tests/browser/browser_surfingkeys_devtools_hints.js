/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

requestLongerTimeout(4);
clearToolboxPrefsAfter();

const { DevtoolsHints } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsHints.sys.mjs"
);
const { PromiseTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/PromiseTestUtils.sys.mjs"
);
// Requests are still being read when a toolbox with the Network monitor closes.
PromiseTestUtils.allowMatchingRejectionsGlobally(
  /REDUX_MIDDLEWARE_IGNORED_REDUX_ACTION/
);

const COMMANDS_PAGE = TEST_ROOT + "file_devtools_page.html";

const isHinting = toolbox => !!DevtoolsHints.get(toolbox)?.isOpen;

// Shows the hints and returns the label of an element.
async function showHints(toolbox, keys, target) {
  typeInToolbox(keys);
  let label;
  await TestUtils.waitForCondition(
    () => (label = DevtoolsHints.get(toolbox)?.getLabel(target)),
    `${keys} labels the element`
  );
  return label;
}

async function follow(toolbox, keys, target) {
  typeInToolbox(await showHints(toolbox, keys, target));
  ok(!isHinting(toolbox), "The label ends the hints");
}

add_task(async function test_controls() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    let inspector = toolbox.getPanel("inspector");
    let { panelDoc } = inspector;
    let { view } = inspector.getPanel("ruleview");
    await selectNode(toolbox, "#grid");

    let value = view.element.querySelector(".ruleview-propertyvalue");
    await follow(toolbox, "f", value);
    await waitFor(
      () => view.styleDocument.activeElement.matches("input, textarea"),
      "The value has an editor"
    );
    typeInToolbox(["KEY_Escape"]);
    await waitFor(
      () => !view.styleDocument.activeElement.matches("input, textarea"),
      "Escape closes it"
    );

    typeInToolbox("wt");
    await follow(toolbox, "f", inspector.searchBox);
    await waitFor(
      () => panelDoc.activeElement == inspector.searchBox,
      "The search box has the focus"
    );
    typeInToolbox(["KEY_Escape"]);
    await waitFor(
      () => panelDoc.activeElement != inspector.searchBox,
      "Escape leaves it"
    );

    await follow(toolbox, "f", panelDoc.getElementById("layoutview-tab"));
    await waitFor(
      () => inspector.sidebar.getCurrentTabID() == "layoutview",
      "The layout is shown"
    );
    await waitForFocus(toolbox);

    typeInToolbox("wr");
    await waitFor(
      () => view.element.contains(view.styleDocument.activeElement),
      "In the rules"
    );
    let focused = view.styleDocument.activeElement;
    let container = inspector.markup.getSelectedContainer();
    let { expanded } = container;
    await follow(toolbox, "f", container.expander);
    await waitFor(() => container.expanded != expanded, "The node is toggled");
    is(Services.focus.focusedElement, focused, "The focus stays in the rules");

    typeInToolbox("wt");
    for (let key of ["KEY_Escape", "1"]) {
      typeInToolbox("f");
      typeInToolbox([key]);
      await waitFor(() => !isHinting(toolbox), `${key} cancels`);
      ok(!toolbox.splitConsole, "The split console stays closed");
      await selectNode(toolbox, "#button");
      await press(toolbox, "j", "grid");
    }

    // The labels depend on what is shown, so let the panes finish.
    await selectNode(toolbox, "#flex");
    let tab = panelDoc.getElementById("computedview-tab");
    let label = await showHints(toolbox, "f", tab);
    typeInToolbox(["KEY_Escape"]);
    typeInToolbox(`f${label}`);
    await waitFor(
      () => inspector.sidebar.getCurrentTabID() == "computedview",
      "A label that is typed at once is followed"
    );
  });
  Services.prefs.clearUserPref("devtools.inspector.activeSidebar");
});

add_task(async function test_netmonitor() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    await switchTool(toolbox, ["g", "n"], "netmonitor");
    let doc = toolbox.doc.getElementById(
      "toolbox-panel-iframe-netmonitor"
    ).contentDocument;
    let filter;
    await waitFor(
      () => (filter = doc.querySelector(".devtools-filterinput")),
      "The filter is there"
    );
    await follow(toolbox, "f", filter);
    await waitFor(() => doc.activeElement == filter, "It has the focus");
    typeInToolbox(["KEY_Escape"]);
  });
});

add_task(async function test_attributes() {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    let { markup } = toolbox.getPanel("inspector");
    await selectNode(toolbox, "#first");
    const attribute = name =>
      markup.getSelectedContainer().editor.attrElements.get(name);
    const className = `document.getElementById("first").getAttribute("class")`;
    const isEditing = () => markup.doc.activeElement.matches("textarea, input");

    await follow(toolbox, "da", attribute("class"));
    await waitForPage(browser, className, null, "da deletes the attribute");
    typeInToolbox("u");
    await waitForPage(browser, className, "item", "u brings it back");

    await waitFor(() => attribute("class")?.checkVisibility(), "It is shown");
    const selected = () => {
      let { value, selectionStart, selectionEnd } = markup.doc.activeElement;
      return value.slice(selectionStart, selectionEnd);
    };
    for (let [keys, part] of [
      ["cia", "item"],
      ["caa", 'class="item"'],
      ["ciq", "item"],
      ["caq", '"item"'],
    ]) {
      await follow(toolbox, keys, attribute("class"));
      await waitFor(isEditing, `${keys} opens the editor`);
      is(markup.doc.activeElement.value, 'class="item"', "Of the attribute");
      is(selected(), part, "With this part selected");
      typeInToolbox(["KEY_Escape"]);
      await waitFor(() => !isEditing(), "Escape closes it");
    }

    await selectNode(toolbox, "#title");
    typeInToolbox("cia");
    await waitFor(isEditing, "A single attribute is edited at once");
    is(markup.doc.activeElement.value, 'id="title"', "The only one");
    is(selected(), "title", "With its value selected");
    typeInToolbox(["KEY_Escape"]);
  });
});

add_task(async function test_pick_command() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    let inspector = toolbox.getPanel("inspector");
    let { view } = inspector.getPanel("ruleview");
    let { doc } = toolbox;
    const list = () => doc.querySelector(".surfingkeys-commands");
    const open = async () => {
      typeInToolbox(":");
      await waitFor(list, ": opens the list");
      ok(doc.activeElement.matches("input"), "The field has the focus");
    };

    await selectNode(toolbox, "#button");
    await open();
    typeInToolbox("duplicate");
    typeInToolbox(["KEY_Enter"]);
    ok(!list(), "Enter closes the list");
    await waitForPage(
      browser,
      `document.querySelectorAll("button").length`,
      2,
      "The node is duplicated"
    );

    await open();
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !list(), "Escape closes the list");
    await selectNode(toolbox, "#grid");
    await press(toolbox, "j", "flex");

    await selectNode(toolbox, "#grid");
    typeInToolbox("wr");
    await waitFor(
      () => view.element.contains(view.styleDocument.activeElement),
      "In the rules"
    );
    await open();
    typeInToolbox("turn property");
    typeInToolbox(["KEY_Enter"]);
    await waitForPage(
      browser,
      `getComputedStyle(document.getElementById("grid")).display`,
      "block",
      "The property is turned off"
    );
  });
});
