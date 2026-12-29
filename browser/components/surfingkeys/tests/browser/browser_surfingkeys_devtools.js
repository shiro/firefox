/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const PAGE = DEVTOOLS_PAGE;

requestLongerTimeout(4);

add_setup(async function () {
  let dir = await IOUtils.createUniqueDirectory(
    PathUtils.tempDir,
    "surfingkeys"
  );
  registerCleanupFunction(async () => {
    Services.prefs.clearUserPref("browser.surfingkeys.configFile");
    await setAddonStorage({});
    Surfingkeys.setConfig(null);
    await IOUtils.remove(dir, { recursive: true });
    for (let name of ["host", "previousHost", "selectedTool"]) {
      Services.prefs.clearUserPref(`devtools.toolbox.${name}`);
    }
  });
  this.settingsPath = PathUtils.join(dir, "devtools.js");
});

add_task(async function test_toggle() {
  for (let url of ["about:license", PAGE]) {
    await withFocusedTab(url, async browser => {
      if (url == PAGE) {
        await waitForClaim(browser);
      }
      let toolbox = await openToolbox([";", "I"]);
      ok(getToolbox(), `;I opens DevTools on ${url}`);
      let destroyed = toolbox.once("destroyed");
      type(";I");
      await destroyed;
      ok(!getToolbox(), `;I closes DevTools on ${url}`);
    });
  }
});

async function inspect(browser, index) {
  type(";i");
  type(await getHintLabel(browser, index));
}

add_task(async function test_inspect() {
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    let ready = gDevTools.once("toolbox-ready");
    // The second element is the first item of the list.
    await inspect(browser, 1);
    let toolbox = await ready;
    await waitForNode(toolbox, "first");
    is(toolbox.currentToolId, "inspector", "The Inspector is open");
    await waitForFocus(toolbox);
    await TestUtils.waitForCondition(
      () => toolbox.getPanel("inspector")?.markup?._selectedContainer
    );

    await SimpleTest.promiseFocus(browser);
    await inspect(browser, 0);
    await waitForNode(toolbox, "title");
    await waitForFocus(toolbox);
    await press(toolbox, "j", "list");
    await closeToolbox();
  });
});

add_task(async function test_tools() {
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    let toolbox = await openToolbox(";I");
    let ids = toolbox.component.panelDefinitions.map(tool => tool.id);
    is(ids[0], "inspector", "The Inspector is the first tool");
    await switchTool(toolbox, ["R"], ids[1]);
    await switchTool(toolbox, ["E"], ids[0]);
    await switchTool(toolbox, ["g", "n"], "netmonitor");
    await switchTool(toolbox, ["g", "1"], ids[0]);
    await switchTool(toolbox, ["g", "$"], ids.at(-1));
    await switchTool(toolbox, ["<Ctrl-6>"], ids[0]);
    await switchTool(toolbox, ["2", "R"], ids[2]);
    await switchTool(toolbox, ["g", "i"], "inspector");
    let updated = toolbox.getPanel("inspector").once("inspector-updated");
    await press(toolbox, "j", nameOfNext(toolbox));
    await updated;
    await closeToolbox();
  });
});

function nameOfNext(toolbox) {
  let { markup } = toolbox.getPanel("inspector");
  let walker = markup._selectionWalker();
  return nameOf(walker.nextNode().container.node);
}

add_task(async function test_tree() {
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    let toolbox = await openToolbox(";I");
    let { markup } = toolbox.getPanel("inspector");
    let isExpanded = () =>
      markup.getContainer(toolbox.selection.nodeFront).expanded;
    await selectNode(toolbox, "#first");

    await press(toolbox, "j", "second");
    await press(toolbox, "k", "first");
    await press(toolbox, "2j", "third");
    await press(toolbox, "k", "second");

    type("l");
    await TestUtils.waitForCondition(isExpanded, "l expands");
    await press(toolbox, "l", "label");
    await press(toolbox, "h", "second");
    type("h");
    await TestUtils.waitForCondition(() => !isExpanded(), "h collapses");

    await press(toolbox, "K", "first");
    await press(toolbox, "J", "second");
    await press(toolbox, "-", "list");
    await press(toolbox, "j", "first");
    await press(toolbox, "$", "third");
    await press(toolbox, "0", "first");

    await press(toolbox, "gb", "body");
    await press(toolbox, "''", "first");
    type("1G");
    await TestUtils.waitForCondition(
      () => toolbox.selection.nodeFront.nodeType == Node.DOCUMENT_TYPE_NODE,
      "1G selects the first row"
    );
    await press(toolbox, "2G", "html");
    await selectNode(toolbox, "#third");
    await press(toolbox, "l", "paragraph");
    await selectNode(toolbox, "#first");

    type("gg");
    await TestUtils.waitForCondition(
      () => toolbox.selection.nodeFront.nodeType == Node.DOCUMENT_TYPE_NODE,
      "gg selects the first node"
    );
    // The add-on may have put something of its own at the end of the page.
    let isLastRow = () => {
      let walker = markup._selectionWalker();
      return !walker.nextNode()?.container;
    };
    type("G");
    await TestUtils.waitForCondition(isLastRow, "G selects the last node");
    await press(toolbox, "gh", "head");
    await press(toolbox, "gb", "body");

    await selectNode(toolbox, "#list");
    let wasExpanded = isExpanded();
    type("za");
    await TestUtils.waitForCondition(
      () => isExpanded() != wasExpanded,
      "za toggles the node"
    );
    type("za");
    await TestUtils.waitForCondition(
      () => isExpanded() == wasExpanded,
      "za toggles it back"
    );
    type("zM");
    await waitForNode(toolbox, "html", "zM selects the root element");
    await press(toolbox, "j", "head");
    await press(toolbox, "j", "body");
    ok(!isExpanded(), "zM collapses the tree");

    await selectNode(toolbox, "#first");
    await press(toolbox, "j", "second");
    await press(toolbox, "B", "first");
    await press(toolbox, "F", "second");

    await selectNode(toolbox, "#first");
    type("ma");
    await press(toolbox, "2j", "third");
    await press(toolbox, "'a", "first");

    await selectNode(toolbox, "#second");
    ok(!isExpanded(), "The item is collapsed");
    await press(toolbox, "ljj", "inner");

    await selectNode(toolbox, "#third");
    let isHidden = () =>
      SpecialPowers.spawn(
        browser,
        [],
        () =>
          content.getComputedStyle(content.document.getElementById("third"))
            .visibility == "hidden"
      );
    await press(toolbox, "h", "list");
    ok(!(await isHidden()), "h hides nothing");
    await selectNode(toolbox, "#third");
    type("x");
    await TestUtils.waitForCondition(isHidden, "x hides the node");
    await TestUtils.waitForCondition(
      () => toolbox.selection.nodeFront.hidden,
      "The Inspector knows"
    );
    type("x");
    await TestUtils.waitForCondition(
      async () => !(await isHidden()),
      "x shows it again"
    );
    await closeToolbox();
  });
});

add_task(async function test_search() {
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    let toolbox = await openToolbox(";I");
    let inspector = toolbox.getPanel("inspector");
    let { searchBox } = inspector;
    let isSearching = () => searchBox.ownerDocument.activeElement == searchBox;
    await selectNode(toolbox, "#title");

    type("/");
    await TestUtils.waitForCondition(isSearching, "/ focuses the search");
    type("li.item");
    is(searchBox.value, "li.item", "The letters are typed");
    is(nameOf(toolbox.selection.nodeFront), "title", "They are not run");
    type(["KEY_Enter"]);
    await waitForNode(toolbox, "first", "Enter finds the first result");
    for (let i = 0; i < 2 && isSearching(); i++) {
      type(["KEY_Escape"]);
    }
    await TestUtils.waitForCondition(() => !isSearching(), "Escape leaves");
    await waitForFocus(toolbox);
    ok(!toolbox.splitConsole, "The split console stays closed");

    await press(toolbox, "n", "second");
    await press(toolbox, "N", "first");

    await selectNode(toolbox, "#second");
    await press(toolbox, "*", "third");
    await press(toolbox, "#", "second");
    await closeToolbox();
  });
});

// The add-on sends its settings when it starts in a page, so these are set
// after that.
function setRemaps() {
  Surfingkeys.setConfig({
    devtoolsRemaps: { L: "R", R: null, w: ":nextNode" },
    remaps: { gz: ";i", ";i": null },
  });
}

add_task(async function test_remaps() {
  await withFocusedTab("about:addons", async () => {
    setRemaps();
    type("gz");
    await getHintLabel(gBrowser.selectedBrowser, 0);
    ok(true, "gz starts the hints");
    type(["KEY_Escape"]);
  });
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    let toolbox = await openToolbox(";I");
    setRemaps();
    let ids = toolbox.component.panelDefinitions.map(tool => tool.id);
    await selectNode(toolbox, "#first");
    await press(toolbox, "w", "second");
    type("R");
    await press(toolbox, "k", "first");
    is(toolbox.currentToolId, "inspector", "R stands for nothing");
    await switchTool(toolbox, ["L"], ids[1]);
    await closeToolbox();
  });
  Surfingkeys.setConfig(null);
});

add_task(async function test_user_settings() {
  await IOUtils.writeUTF8(
    this.settingsPath,
    `api.dmap("L", "R");
api.dunmap("x");
api.dmapkey("w", "Next", api.nativeCommand("nextNode"));
api.map("gz", ";i");`
  );
  await Surfingkeys.useConfigFile(this.settingsPath);
  await TestUtils.waitForCondition(
    () => Surfingkeys.config.devtoolsRemaps.w,
    "The settings arrive"
  );
  Assert.deepEqual(
    Surfingkeys.config.devtoolsRemaps,
    { L: "R", w: ":nextNode", x: null },
    "The keys of DevTools"
  );
  is(Surfingkeys.config.remaps.gz, ";i", "The key for the hints");
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    type("gz");
    await getHintLabel(browser, 0);
    ok(true, "gz starts the hints with the add-on");
    type(["KEY_Escape"]);
  });
});

add_task(async function test_window_host() {
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    let toolbox = await openToolbox(";I");
    await selectNode(toolbox, "#first");
    await toolbox.switchHost("window");
    await waitForFocus(toolbox);
    await press(toolbox, "j", "second");
    let ids = toolbox.component.panelDefinitions.map(tool => tool.id);
    await switchTool(toolbox, ["g", "n"], "netmonitor");
    await switchTool(toolbox, ["g", "1"], ids[0]);
    await press(toolbox, "k", "first");
    await toolbox.switchHost("bottom");
    await closeToolbox();
  });
});

add_task(async function test_disabled() {
  await withFocusedTab(PAGE, async browser => {
    await waitForClaim(browser);
    let toolbox = await openToolbox(";I");
    await selectNode(toolbox, "#first");
    await SpecialPowers.pushPrefEnv({
      set: [["browser.surfingkeys.enabled", false]],
    });
    type("j");
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    await new Promise(resolve => setTimeout(resolve, 500));
    is(nameOf(toolbox.selection.nodeFront), "first", "j does nothing");
    await SpecialPowers.popPrefEnv();
    await press(toolbox, "j", "second");
    await closeToolbox();
  });
});
