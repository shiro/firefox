/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

requestLongerTimeout(4);
clearToolboxPrefsAfter();

const { PromiseTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/PromiseTestUtils.sys.mjs"
);
// Requests are still being read when a toolbox with the Network monitor closes.
PromiseTestUtils.allowMatchingRejectionsGlobally(
  /REDUX_MIDDLEWARE_IGNORED_REDUX_ACTION/
);

const COMMANDS_PAGE = TEST_ROOT + "file_devtools_page.html";

const panelDoc = (toolbox, id) =>
  toolbox.doc.getElementById(`toolbox-panel-iframe-${id}`).contentDocument;

add_task(async function test_panes() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    let inspector = toolbox.getPanel("inspector");
    let { view } = inspector.getPanel("ruleview");
    const inRules = () =>
      view.element.contains(view.styleDocument.activeElement) &&
      Services.focus.focusedWindow == view.styleDocument.defaultView;
    const inSidebar = () =>
      !!inspector.panelDoc.activeElement?.closest(
        "#inspector-sidebar-container"
      );
    const treeWorks = async () => {
      await selectNode(toolbox, "#button");
      let updated = inspector.once("inspector-updated");
      await press(toolbox, "j", "grid");
      await updated;
    };
    await selectNode(toolbox, "#button");

    typeInToolbox("`");
    await waitFor(() => toolbox.splitConsole, "` opens the split console");
    await waitFor(() => toolbox.isSplitConsoleFocused(), "With the focus");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !toolbox.splitConsole, "Escape closes it");
    await waitForFocus(toolbox);

    typeInToolbox("ww");
    await waitFor(inRules, "ww goes to the rules");
    typeInToolbox("ww");
    await waitFor(inSidebar, "ww goes to the sidebar");
    typeInToolbox("ww");
    await waitFor(() => !inSidebar() && !inRules(), "ww goes to the tree");
    await treeWorks();

    typeInToolbox("wr");
    await waitFor(inRules, "wr");
    typeInToolbox("wt");
    await waitFor(() => !inRules(), "wt");
    await treeWorks();

    typeInToolbox("ws");
    await waitFor(inSidebar, "ws");
    typeInToolbox("wt");
    await waitFor(() => !inSidebar(), "wt");
    await treeWorks();

    typeInToolbox("wc");
    await waitFor(() => toolbox.isSplitConsoleFocused(), "wc");
    let { hud } = toolbox.getPanel("webconsole");
    await waitFor(() => hud.jsterm.editor.hasFocus(), "The input");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !toolbox.splitConsole, "Escape closes it");
    await waitForFocus(toolbox);
    await treeWorks();

    typeInToolbox("wp");
    await waitFor(
      () => Services.focus.focusedElement == browser,
      "wp goes to the page"
    );
    toolbox.win.focus();
    await waitForFocus(toolbox);
    typeInToolbox("wt");

    for (let [keys, host] of [
      ["WH", "left"],
      ["WL", "right"],
      ["WJ", "bottom"],
      ["WO", "window"],
      ["WW", "bottom"],
    ]) {
      let changed = toolbox.once("host-changed");
      typeInToolbox(keys);
      await changed;
      is(toolbox.hostType, host, `${keys} docks: ${host}`);
      await waitForFocus(toolbox);
      await treeWorks();
    }

    for (let keys of ["r", "gR"]) {
      await SpecialPowers.spawn(browser, [], () => {
        content.wrappedJSObject.marker = 1;
      });
      let reloaded = inspector.once("reloaded");
      typeInToolbox(keys);
      await reloaded;
      await waitForPage(browser, `window.marker ?? 0`, 0, `${keys} reloads`);
      await waitForFocus(toolbox);
    }
  });
});

add_task(async function test_help() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    await selectNode(toolbox, "#button");
    let { doc } = toolbox;
    const help = () => doc.querySelector(".surfingkeys-help");
    typeInToolbox("?");
    await waitFor(help, "? opens the help");
    Assert.greater(help().querySelectorAll("dt").length, 50, "With rows");
    is(doc.activeElement, help(), "It has the focus");
    typeInToolbox("j");
    await waitFor(() => help().scrollTop > 0, "j scrolls it");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !help(), "Escape closes it");
    await press(toolbox, "j", "grid");
  });
});

add_task(async function test_computed_filter() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    let inspector = toolbox.getPanel("inspector");
    await selectNode(toolbox, "#grid");
    typeInToolbox("tcws");
    let doc = inspector.panelDoc;
    let box = doc.getElementById("computed-searchbox");
    await waitFor(
      () => doc.activeElement?.closest("#computedview-panel"),
      "ws goes to the computed styles"
    );
    typeInToolbox("/");
    await waitFor(() => doc.activeElement == box, "/ focuses the filter");
    typeInToolbox("display");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => doc.activeElement != box, "Escape leaves it");
    is(box.value, "display", "The text stays");
    typeInToolbox("j");
    is(box.value, "display", "j is not typed");
    ok(!toolbox.splitConsole, "The split console stays closed");
    typeInToolbox("/");
    await waitFor(() => doc.activeElement == box, "/ goes back");
    is(box.selectionEnd - box.selectionStart, 7, "The text is selected");
    typeInToolbox(["KEY_Escape"]);
  });
  Services.prefs.clearUserPref("devtools.inspector.activeSidebar");
});

const scrollTops = doc =>
  Array.from(doc.querySelectorAll("*"), element => element.scrollTop);

add_task(async function test_half_pages() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    let inspector = toolbox.getPanel("inspector");
    let doc = inspector.panelDoc;
    await selectNode(toolbox, "#grid");
    // Fills the list of the computed styles.
    doc.getElementById("browser-style-checkbox").click();
    for (let [tab, panel] of [
      ["tc", "computedview-panel"],
      ["tl", "layoutview-panel"],
    ]) {
      typeInToolbox(`wt${tab}ws`);
      await waitFor(
        () => doc.activeElement?.closest(`#${panel}`),
        `In ${panel}`
      );
      let before = scrollTops(doc).join();
      typeInToolbox(["<Ctrl-d>"]);
      await waitFor(
        () => scrollTops(doc).join() != before,
        `<Ctrl-d> scrolls ${panel}`
      );
      let down = scrollTops(doc).join();
      typeInToolbox(["<Ctrl-u>"]);
      await waitFor(
        () => scrollTops(doc).join() != down,
        `<Ctrl-u> scrolls ${panel} back`
      );
    }
  });
  Services.prefs.clearUserPref("devtools.inspector.activeSidebar");
});

add_task(async function test_netmonitor() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    await switchTool(toolbox, ["g", "n"], "netmonitor");
    let panel = toolbox.getPanel("netmonitor");
    let doc = panelDoc(toolbox, "netmonitor");
    await SpecialPowers.spawn(browser, [], async () => {
      for (let i = 0; i < 3; i++) {
        await content.fetch(`file_devtools_page.html?${i}`);
      }
    });
    const rows = () => doc.querySelectorAll(".request-list-item");
    await waitFor(() => rows().length >= 3, "The requests are listed");
    const selected = () => panel.panelWin.store.getState().requests.selectedId;
    // As a click would, without the pointer, which the columns move under.
    rows()[0].focus();
    EventUtils.sendMouseEvent({ type: "click" }, rows()[0]);
    await waitFor(selected, "One is selected");
    let first = selected();
    typeInToolbox("j");
    await waitFor(() => selected() != first, "j selects the next");
    typeInToolbox("k");
    await waitFor(() => selected() == first, "k selects the previous");

    await SpecialPowers.spawn(browser, [], async () => {
      for (let i = 3; i < 60; i++) {
        await content.fetch(`file_devtools_page.html?${i}`);
      }
    });
    await waitFor(
      () => panel.panelWin.store.getState().requests.requests.length >= 60,
      "Many requests"
    );
    const index = () =>
      panel.panelWin.store
        .getState()
        .requests.requests.findIndex(r => r.id == selected());
    let start = index();
    typeInToolbox(["<Ctrl-d>"]);
    await waitFor(() => index() > start + 1, "<Ctrl-d> moves a page down");
    typeInToolbox(["<Ctrl-u>"]);
    await waitFor(() => index() == start, "<Ctrl-u> moves back up");
    typeInToolbox("/");
    await waitFor(
      () => doc.activeElement?.matches(".devtools-filterinput"),
      "/ focuses the filter"
    );
    let filter = doc.activeElement;
    const isLeft = () => doc.activeElement != filter;
    typeInToolbox("zz");
    is(filter.value, "zz", "The letters are typed");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(isLeft, "Escape leaves the filter");
    is(filter.value, "zz", "The text stays");

    typeInToolbox("/");
    await waitFor(() => !isLeft(), "/ goes back");
    is(filter.selectionEnd - filter.selectionStart, 2, "The text is selected");
    typeInToolbox("sta");
    const popup = () => doc.querySelector(".devtools-autocomplete-popup");
    await waitFor(popup, "Suggestions are shown");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !popup(), "Escape closes them");
    ok(!isLeft(), "The filter keeps the focus");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(isLeft, "The next Escape leaves it");
    is(filter.value, "sta", "With its text");
  });
});

add_task(async function test_storage() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    await SpecialPowers.spawn(browser, [], () => {
      content.localStorage.setItem("a", "1");
      content.localStorage.setItem("b", "2");
    });
    await switchTool(toolbox, ["g", "s"], "storage");
    let panel = toolbox.getPanel("storage");
    let { UI } = panel;
    let doc = panelDoc(toolbox, "storage");
    await UI.tree.selectedItem;
    UI.tree.selectedItem = ["localStorage", "https://example.com"];
    await waitFor(
      () => doc.querySelector(`.table-widget-column#name .table-widget-cell`),
      "The items are listed"
    );
    // As a click would.
    doc.defaultView.focus();
    EventUtils.sendMouseEvent(
      { type: "mousedown" },
      doc.querySelector(`.table-widget-column#name [data-id="a"]`)
    );
    EventUtils.sendMouseEvent(
      { type: "mouseup" },
      doc.querySelector(`.table-widget-column#name [data-id="a"]`)
    );
    await waitFor(() => UI.table.selectedRow?.name == "a", "a is selected");
    typeInToolbox("j");
    await waitFor(() => UI.table.selectedRow?.name == "b", "j moves down");
    typeInToolbox("k");
    await waitFor(() => UI.table.selectedRow?.name == "a", "k moves up");
    typeInToolbox("/");
    await waitFor(
      () => doc.activeElement?.id == "storage-searchbox",
      "/ focuses the filter"
    );
    typeInToolbox(["KEY_Escape"]);
    await SpecialPowers.spawn(browser, [], () => content.localStorage.clear());
  });
});

add_task(async function test_console() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    await switchTool(toolbox, ["g", "c"], "webconsole");
    let { hud } = toolbox.getPanel("webconsole");
    const output = () => hud.ui.outputNode.textContent;
    await SpecialPowers.spawn(browser, [], () =>
      content.console.log("a message")
    );
    await waitFor(() => output().includes("a message"), "Logged");
    typeInToolbox("C");
    await waitFor(() => !output().includes("a message"), "C clears");
    typeInToolbox("i");
    await waitFor(() => hud.jsterm.editor.hasFocus(), "i focuses the input");
    typeInToolbox("1+1");
    is(hud.getInputValue(), "1+1", "The letters are typed");
    hud.setInputValue("");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !hud.jsterm.editor.hasFocus(), "Escape leaves");
  });
});

add_task(async function test_debugger() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    await switchTool(toolbox, ["g", "d"], "jsdebugger");
    let panel = toolbox.getPanel("jsdebugger");
    await SpecialPowers.spawn(browser, [], () => {
      content.wrappedJSObject.setTimeout(content.wrappedJSObject.pause);
    });
    const line = () =>
      panel.isPaused()
        ? panel._selectors.getSelectedFrame(panel._getState())?.location.line
        : 0;
    await waitFor(line, "Paused");
    await SimpleTest.promiseFocus(toolbox.win);
    let start = line();
    typeInToolbox("n");
    await waitFor(() => line() > start, "n steps");
    await toolbox.commands.client.waitForRequestsToSettle();
    typeInToolbox("c");
    await waitForPage(browser, `window.done`, 2, "c resumes");
    await waitFor(() => !line(), "Not paused");
  });
});

add_task(async function test_remap() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    Surfingkeys.setConfig({ devtoolsRemaps: { t9: "j" } });
    await selectNode(toolbox, "#button");
    await press(toolbox, "t9", "grid");
    Surfingkeys.setConfig(null);
  });
});
