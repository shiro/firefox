/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

requestLongerTimeout(4);
clearToolboxPrefsAfter();

const COMMANDS_PAGE = TEST_ROOT + "file_devtools_page.html";

add_task(async function test_pseudo_classes() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#button");
    let matches = name => `button.matches(":${name}")`;
    let { selection } = toolbox.getPanel("inspector");
    // The Inspector hears of a lock a little after the page has it.
    let isLocked = (name, expected) =>
      waitFor(
        () => selection.nodeFront.hasPseudoClassLock(`:${name}`) == expected,
        `The Inspector knows of :${name}`
      );
    for (let [key, name] of [
      ["h", "hover"],
      ["a", "active"],
      ["f", "focus"],
      ["v", "focus-visible"],
      ["w", "focus-within"],
    ]) {
      typeInToolbox([";", key]);
      await waitForPage(browser, matches(name), true, `;${key} on`);
      await isLocked(name, true);
      typeInToolbox([";", key]);
      await waitForPage(browser, matches(name), false, `;${key} off`);
      await isLocked(name, false);
    }
    typeInToolbox(";h;f");
    await waitForPage(browser, matches("focus"), true, "Two are on");
    typeInToolbox(";0");
    await waitForPage(
      browser,
      `[button.matches(":hover"), button.matches(":focus")]`,
      [false, false],
      ";0 turns them off"
    );
  });
});

add_task(async function test_rule_view_buttons() {
  await withToolbox(COMMANDS_PAGE, async (toolbox, browser) => {
    let inspector = toolbox.getPanel("inspector");
    let panel = inspector.panelDoc.getElementById("ruleview-class-panel");
    typeInToolbox(";c");
    await waitFor(() => panel.checkVisibility(), ";c shows the classes");
    await waitForFocus(toolbox);
    typeInToolbox(["KEY_Escape"]);
    typeInToolbox("wt;c");
    await waitFor(() => !panel.checkVisibility(), ";c hides them");

    const scheme = `matchMedia("(prefers-color-scheme: dark)").matches`;
    let wasDark = await SpecialPowers.spawn(
      browser,
      [],
      () => content.matchMedia("(prefers-color-scheme: dark)").matches
    );
    typeInToolbox(wasDark ? ";l" : ";d");
    await waitForPage(browser, scheme, !wasDark, "The scheme is simulated");
    typeInToolbox(wasDark ? ";d" : ";l");
    await waitForPage(browser, scheme, wasDark, "And the other one");
    typeInToolbox(wasDark ? ";d" : ";l");
    await waitForPage(browser, scheme, wasDark, "And off");

    const print = `matchMedia("print").matches`;
    typeInToolbox(";p");
    await waitForPage(browser, print, true, ";p simulates printing");
    typeInToolbox(";p");
    await waitForPage(browser, print, false, ";p ends it");

    typeInToolbox(";e");
    let isPicking = () =>
      inspector.eyeDropperButton.classList.contains("checked");
    await waitFor(isPicking, ";e picks a color");
    await inspector.hideEyeDropper();
    toolbox.win.focus();
    await waitForFocus(toolbox);
  });
});

add_task(async function test_overlays_and_breakpoints() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    let inspector = toolbox.getPanel("inspector");
    let { highlighters } = inspector;
    for (let [selector, keys] of [
      ["#grid", ";g"],
      ["#flex", ";x"],
    ]) {
      await selectNode(toolbox, selector);
      let shown = highlighters.once("highlighter-shown");
      typeInToolbox(keys);
      await shown;
      ok(true, `${keys} shows the overlay`);
      let hidden = highlighters.once("highlighter-hidden");
      typeInToolbox(keys);
      await hidden;
      ok(true, `${keys} hides it`);
    }

    await selectNode(toolbox, "#grid");
    for (let [key, type] of [
      ["s", "subtree"],
      ["a", "attribute"],
      ["r", "removal"],
    ]) {
      let isSet = () =>
        !!inspector.selection.nodeFront.mutationBreakpoints[type];
      typeInToolbox([";", "b", key]);
      await waitFor(isSet, `;b${key} sets a breakpoint`);
      typeInToolbox([";", "b", key]);
      await waitFor(() => !isSet(), `;b${key} removes it`);
    }
  });
});

add_task(async function test_console_and_accessibility() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    await selectNode(toolbox, "#button");
    typeInToolbox(";u");
    await waitFor(
      () => toolbox.getPanel("webconsole")?.hud.getInputValue() == "temp0",
      ";u puts a variable into the console"
    );
    ok(toolbox.splitConsole, "In the split console");
    await waitFor(() => toolbox.isSplitConsoleFocused(), "With the focus");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !toolbox.splitConsole, "Escape closes it");
    await waitForFocus(toolbox);
    typeInToolbox(";D");
    let output = () =>
      toolbox.getPanel("webconsole")?.hud.ui.outputNode.textContent;
    await waitFor(
      () => output()?.includes("button"),
      ";D shows the properties"
    );
    await waitFor(() => toolbox.isSplitConsoleFocused(), "With the focus");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !toolbox.splitConsole, "Escape closes it");
    await waitForFocus(toolbox);
    await selectNode(toolbox, "#button");
    let selected = toolbox.once("accessibility-selected");
    typeInToolbox(";A");
    await selected;
    ok(true, ";A shows the accessibility properties");
    // The panel goes on asking for what it shows.
    let { panelWin } = toolbox.getPanel("accessibility");
    await waitFor(
      () => panelWin.document.querySelector(".treeRow.selected"),
      "The tree of the panel is shown"
    );
  });
});

add_task(async function test_toolbar_buttons() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    let isChecked = name =>
      toolbox.toolbarButtons.find(b => b.id == `command-button-${name}`)
        .isChecked;
    for (let [keys, name] of [
      [";r", "rulers"],
      [";m", "measure"],
    ]) {
      typeInToolbox(keys);
      await waitFor(() => isChecked(name), `${keys} turns ${name} on`);
      typeInToolbox(keys);
      await waitFor(() => !isChecked(name), `${keys} turns ${name} off`);
    }

    let { require } = ChromeUtils.importESModule(
      "resource://devtools/shared/loader/Loader.sys.mjs"
    );
    let ResponsiveUIManager = require("devtools/client/responsive/manager");
    let isResponsive = () =>
      ResponsiveUIManager.isActiveForTab(gBrowser.selectedTab);
    typeInToolbox(";R");
    await waitFor(isResponsive, ";R starts Responsive Design Mode");
    await waitFor(() => isChecked("responsive"), "The button knows");
    await ResponsiveUIManager.getResponsiveUIForTab(gBrowser.selectedTab)
      .initialized;
    let { toolWindow } = ResponsiveUIManager.getResponsiveUIForTab(
      gBrowser.selectedTab
    );
    await waitFor(
      () => toolWindow.store.getState().devices.listState == "LOADED",
      "The devices are loaded"
    );
    toolbox.win.focus();
    await waitForFocus(toolbox);
    typeInToolbox("wt;R");
    await waitFor(() => !isResponsive(), ";R ends it");

    toolbox.win.focus();
    await waitForFocus(toolbox);
    typeInToolbox("wte");
    await waitFor(() => toolbox.nodePicker.isPicking, "e picks an element");
    await toolbox.nodePicker.stop({ canceled: true });
    await toolbox.commands.client.waitForRequestsToSettle();
  });
});

add_task(async function test_sidebar_tabs() {
  await withToolbox(COMMANDS_PAGE, async toolbox => {
    let inspector = toolbox.getPanel("inspector");
    let current = () => inspector.sidebar.getCurrentTabID();
    for (let [keys, id] of [
      ["tl", "layoutview"],
      ["tc", "computedview"],
      ["th", "changesview"],
      ["to", "compatibilityview"],
      ["tf", "fontinspector"],
      ["ta", "animationinspector"],
    ]) {
      typeInToolbox(keys);
      await waitFor(() => current() == id, `${keys} shows ${id}`);
    }
    typeInToolbox("tl");
    await waitFor(() => current() == "layoutview", "tl");
    typeInToolbox("]]");
    await waitFor(() => current() == "computedview", "]] is the next tab");
    typeInToolbox("[[");
    await waitFor(() => current() == "layoutview", "[[ is the previous one");

    let wasThree = inspector.isThreePaneModeEnabled;
    typeInToolbox("t3");
    await waitFor(
      () => inspector.isThreePaneModeEnabled != wasThree,
      "t3 toggles the panes"
    );
    // It has declarations for the focus to go to.
    await selectNode(toolbox, "#grid");
    typeInToolbox("tr");
    await waitFor(() => current() == "ruleview", "tr shows the rules");
    typeInToolbox("wtt3");
    await waitFor(
      () => inspector.isThreePaneModeEnabled == wasThree,
      "t3 toggles them back"
    );
    typeInToolbox("tr");
    let view = inspector.getPanel("ruleview").view;
    await waitFor(
      () => view.element.contains(view.styleDocument.activeElement),
      "tr goes to the rules"
    );
  });
  Services.prefs.clearUserPref("devtools.inspector.three-pane-enabled");
  Services.prefs.clearUserPref("devtools.inspector.activeSidebar");
});

add_task(async function test_toggle_sidebar() {
  for (let isThreePane of [true, false]) {
    await SpecialPowers.pushPrefEnv({
      set: [["devtools.inspector.three-pane-enabled", isThreePane]],
    });
    await withToolbox(COMMANDS_PAGE, async toolbox => {
      let inspector = toolbox.getPanel("inspector");
      let doc = inspector.panelDoc;
      let sidebar = doc.getElementById("inspector-sidebar-container");
      let tree = doc.getElementById("inspector-main-content");
      let { view } = inspector.getPanel("ruleview");
      const sizes = () =>
        [
          "inspector-sidebar-container",
          ...(isThreePane ? ["inspector-rules-container"] : []),
        ].map(id => {
          let { width, height } = doc
            .getElementById(id)
            .getBoundingClientRect();
          return `${Math.round(width)}x${Math.round(height)}`;
        });
      const isHidden = () => !sidebar.checkVisibility();
      const isShown = () => sidebar.checkVisibility();
      const inRules = () =>
        view.element.contains(view.styleDocument.activeElement);
      const treeMoves = async () => {
        await selectNode(toolbox, "#button");
        let updated = inspector.once("inspector-updated");
        await press(toolbox, "j", "grid");
        await updated;
      };
      const hide = async () => {
        typeInToolbox("tt");
        await waitFor(isHidden, "tt hides the sidebar");
      };

      await selectNode(toolbox, "#grid");
      let before = sizes();
      let narrow = tree.getBoundingClientRect().width;
      await hide();
      ok(!view.element.checkVisibility(), "With the rules");
      ok(
        !Array.from(doc.querySelectorAll(".splitter")).some(splitter =>
          splitter.checkVisibility()
        ),
        "And the splitters"
      );
      let wide = tree.getBoundingClientRect().width;
      Assert.greater(wide, narrow, "The tree gets wider");
      Assert.lessOrEqual(
        Math.abs(wide - doc.documentElement.clientWidth),
        1,
        "It has the full width"
      );

      typeInToolbox("ww");
      await selectNode(toolbox, "#button");
      await treeMoves();
      ok(isHidden(), "Still hidden after selecting other nodes");

      typeInToolbox("tt");
      await waitFor(isShown, "tt shows it again");
      await waitFor(
        () => sizes().join() == before.join(),
        "With the same size"
      );

      await hide();
      for (let host of ["right", "bottom"]) {
        await toolbox.switchHost(host);
        await waitForFocus(toolbox);
        await treeMoves();
        ok(isHidden(), `Still hidden after docking: ${host}`);
      }
      typeInToolbox("tt");
      await waitFor(isShown, "tt shows it");

      await selectNode(toolbox, "#grid");
      typeInToolbox("wr");
      await waitFor(inRules, "In the rules");
      await hide();
      await treeMoves();

      typeInToolbox("tt");
      await waitFor(isShown, "tt shows it");
      for (let keys of ["wr", "ws", "tl", "t3"]) {
        await selectNode(toolbox, "#grid");
        typeInToolbox("wt");
        await hide();
        let refreshed = inspector.once("rule-view-refreshed");
        typeInToolbox(keys);
        await waitFor(isShown, `${keys} shows it again`);
        // t3 moves the rules to a tab and draws them there.
        if (keys == "t3" && isThreePane) {
          await refreshed;
        }
      }
      await inspector.getPanel("ruleview").view.refreshPanel();
    });
    await SpecialPowers.popPrefEnv();
  }
  Services.prefs.clearUserPref("devtools.inspector.three-pane-enabled");
  Services.prefs.clearUserPref("devtools.inspector.activeSidebar");
});
