/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { BrowserHints } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs"
);

const KEYS_PAGE = TEST_ROOT + "file_keys.html";

const isHinting = () => !!BrowserHints.get(window)?.isOpen;

async function showHints(target, keys = ";f") {
  // The page has to know that the last hints are gone.
  await flushKeys(gBrowser.selectedBrowser);
  type(keys);
  let label;
  await TestUtils.waitForCondition(
    () => (label = BrowserHints.get(window)?.getLabel(target)),
    `${keys} labels #${target.id}`
  );
  return label;
}

async function follow(target, keys) {
  type(await showHints(target, keys));
  ok(!isHinting(), "The label ends the hints");
}

function addButton(id) {
  let clicks = [];
  CustomizableUI.createWidget({
    id,
    defaultArea: CustomizableUI.AREA_NAVBAR,
    label: id,
    onCommand: event => clicks.push(event.isTrusted),
  });
  registerCleanupFunction(() => CustomizableUI.destroyWidget(id));
  return { button: document.getElementById(id), clicks };
}

let button, clicks;

add_setup(async function () {
  ({ button, clicks } = addButton("surfingkeys-test-button"));
  await TestUtils.waitForCondition(
    () => button.getBoundingClientRect().width,
    "The button is shown"
  );
});

async function checkHints(browser) {
  clicks.length = 0;
  await follow(button);
  Assert.deepEqual(clicks, [true], "The button is clicked once");
  is(document.activeElement, browser, "The page keeps the focus");

  await showHints(button);
  let hints = BrowserHints.get(window);
  ok(hints.getLabel(gBrowser.selectedTab), "Tabs have a label");
  ok(hints.getLabel(gURLBar.inputField), "The URL bar has one");
  ok(
    hints.getLabel(document.getElementById("PanelUI-menu-button")),
    "The menu has one"
  );
  ok(
    !hints.getLabel(document.getElementById("back-button")),
    "A disabled button has none"
  );
  ok(!hints.getLabel(browser), "The page has none");
  Surfingkeys.typeBrowserHint(window, "1");
  ok(isHinting(), "A page can't send keys that weren't typed");
  type(["KEY_Escape"]);
  ok(!isHinting(), "Escape ends the hints");
  is(clicks.length, 1, "Nothing else is clicked");

  // The labels are the same as long as nothing changes.
  let label = await showHints(button);
  type(["KEY_Escape"]);
  await flushKeys(browser);
  type(`;f${label}`);
  await TestUtils.waitForCondition(() => clicks.length == 2);
  ok(true, "A label that is typed at once is followed");

  await follow(gURLBar.inputField);
  ok(gURLBar.focused, "The URL bar has the focus");
  browser.focus();
}

add_task(async function test_web_page_with_addon() {
  await withFocusedTab(KEYS_PAGE, async browser => {
    await waitForClaim(browser);
    await checkHints(browser);

    type(await showHints(button));
    type("G");
    await waitForScrollTop(browser, top => top > 0, "The page has keys again");
  });
});

add_task(async function test_about_page() {
  await withFocusedTab("about:support", checkHints);
});

add_task(async function test_popups() {
  await withFocusedTab(KEYS_PAGE, async browser => {
    await waitForClaim(browser);
    let shown = BrowserTestUtils.waitForEvent(PanelUI.panel, "popupshown");
    await follow(document.getElementById("PanelUI-menu-button"));
    await shown;
    ok(true, "The menu opens");

    let item = document.getElementById("appMenu-history-button");
    await showHints(item);
    let hints = BrowserHints.get(window);
    ok(!hints.getLabel(button), "Only the menu has labels");
    let host = PanelUI.panel.querySelector(".surfingkeys-hints");
    let near = (a, b) => Math.abs(a - b) <= 1;
    let panelRect = PanelUI.panel.getBoundingClientRect();
    let hostRect = host.getBoundingClientRect();
    ok(
      near(hostRect.width, panelRect.width) &&
        near(hostRect.height, panelRect.height),
      "The labels are laid out in the panel"
    );
    let itemRect = item.getBoundingClientRect();
    let label = hints.getLabel(item);
    let node = [...host.shadowRoot.children].find(
      ({ textContent }) => textContent == label
    );
    let nodeRect = node.getBoundingClientRect();
    ok(
      near(nodeRect.left, itemRect.left) && near(nodeRect.top, itemRect.top),
      "The label is at its item"
    );
    let viewShown = BrowserTestUtils.waitForEvent(PanelUI.panel, "ViewShown");
    type(label);
    let { target: view } = await viewShown;
    is(view.id, "PanelUI-history", "The history is shown");
    ok(!host.isConnected, "The labels are gone");
    is(PanelUI.panel.state, "open", "The label opens the submenu");

    let inner = view.querySelector("toolbarbutton:not([hidden], [disabled])");
    inner.focus();
    await showHints(inner);
    hints = BrowserHints.get(window);
    ok(!hints.getLabel(item), "The menu before it has no labels");
    type(["KEY_Escape"]);
    is(PanelUI.panel.state, "open", "Escape only ends the hints");

    let hidden = BrowserTestUtils.waitForEvent(PanelUI.panel, "popuphidden");
    PanelUI.hide();
    await hidden;
    browser.focus();

    let site = [
      "trust-icon-container",
      "identity-icon-box",
      "tracking-protection-icon-container",
    ]
      .map(id => document.getElementById(id))
      .find(element => element?.getBoundingClientRect().width);
    shown = BrowserTestUtils.waitForEvent(window, "popupshown", true);
    await follow(site);
    let { target: panel } = await shown;
    ok(true, `#${site.id} opens a panel`);
    hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await hidden;
  });
});

add_task(async function test_extensions_panel_and_prompt() {
  await withFocusedTab(KEYS_PAGE, async browser => {
    await waitForClaim(browser);
    let shown = BrowserTestUtils.waitForEvent(window, "popupshown", true);
    await follow(document.getElementById("unified-extensions-button"));
    let { target: panel } = await shown;
    is(panel.id, "unified-extensions-panel", "The extensions are shown");
    await flushKeys(browser);
    type(";f");
    await TestUtils.waitForCondition(
      () => panel.querySelector(".surfingkeys-hints"),
      "They have labels"
    );
    type(["KEY_Escape"]);
    let hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await hidden;
    await SimpleTest.promiseFocus(browser);

    let accepted = 0;
    shown = BrowserTestUtils.waitForEvent(
      PopupNotifications.panel,
      "popupshown"
    );
    let notification = PopupNotifications.show(
      browser,
      "surfingkeys-test",
      "Test",
      null,
      { label: "Accept", accessKey: "A", callback: () => accepted++ },
      [{ label: "Reject", accessKey: "R", callback() {} }],
      { persistent: true }
    );
    await shown;
    let [popup] = PopupNotifications.panel.childNodes;
    let accept = popup.button.shadowRoot.querySelector("button");
    await showHints(accept);
    ok(
      BrowserHints.get(window).getLabel(button),
      "A prompt that stays has labels along with the window"
    );
    // Prompts ignore clicks right after they were shown.
    notification.timeShown = 0;
    hidden = BrowserTestUtils.waitForEvent(
      PopupNotifications.panel,
      "popuphidden"
    );
    type(BrowserHints.get(window).getLabel(accept));
    await hidden;
    is(accepted, 1, "The label accepts the prompt");
  });
});

add_task(async function test_extensions_panel_scrolls() {
  await withFocusedTab(KEYS_PAGE, async browser => {
    await waitForClaim(browser);
    let extension = ExtensionTestUtils.loadExtension({
      manifest: { browser_action: {} },
    });
    await extension.startup();
    let filler = document.createElement("div");
    filler.style = "min-height: 3000px";
    document
      .querySelector("#unified-extensions-view .panel-subview-body")
      ?.append(filler);

    let shown = BrowserTestUtils.waitForEvent(window, "popupshown", true);
    await follow(document.getElementById("unified-extensions-button"));
    let { target: panel } = await shown;
    if (!filler.isConnected) {
      panel.querySelector(".panel-subview-body").append(filler);
      panel.hidePopup();
      shown = BrowserTestUtils.waitForEvent(panel, "popupshown");
      panel.openPopup(button);
      await shown;
    }
    let area = filler.parentElement;
    await flushKeys(browser);
    type("j");
    await waitForScroll(area, top => top > 0, "j scrolls the list at once");
    is(await getScrollTop(browser), 0, "The page stays where it is");

    let hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await hidden;
    filler.remove();
    await SimpleTest.promiseFocus(browser);
    type("j");
    await waitForScrollTop(browser, top => top > 0, "The page has them again");
    await extension.unload();
  });
});

function addArea(parent) {
  let area = document.createElement("div");
  area.style = "width: 200px; height: 100px; overflow: auto";
  let content = document.createElement("div");
  content.style.height = "2000px";
  area.append(content);
  parent.append(area);
  return area;
}

async function checkScroll(browser, area) {
  let top = area.scrollTop;
  type("j");
  await waitForScroll(area, position => position > top, "j scrolls the area");
  type("G");
  await waitForScroll(area, position => position == area.scrollTopMax, "G too");
  type("gg");
  await waitForScroll(area, position => !position, "And keys such as gg");
  is(await getScrollTop(browser), 0, "The page stays where it is");
}

async function waitForScroll(area, check, message) {
  await TestUtils.waitForCondition(() => check(area.scrollTop), message);
  ok(true, message);
}

async function chooseArea(browser, area) {
  type(await showHints(area, ";sf"));
  ok(!isHinting(), "The area is chosen");
  await flushKeys(browser);
}

add_task(async function test_scroll_areas() {
  let toolbox = document.getElementById("navigator-toolbox");
  let areas = [addArea(toolbox), addArea(toolbox)];
  let panel = document.createXULElement("panel");
  panel.setAttribute("noautofocus", "true");
  document.getElementById("mainPopupSet").append(panel);
  let inPanel = addArea(panel);
  let inPanelToo = addArea(panel);
  let panelButton = document.createElement("button");
  panel.append(panelButton);

  for (let url of [KEYS_PAGE, "about:support"]) {
    await withFocusedTab(url, async browser => {
      if (url == KEYS_PAGE) {
        await waitForClaim(browser);
      }
      await chooseArea(browser, areas[1]);
      await checkScroll(browser, areas[1]);
      is(areas[0].scrollTop, 0, "Only the chosen area is scrolled");

      type(";ss");
      await flushKeys(browser);
      await checkScroll(browser, areas[0]);
      is(areas[1].scrollTop, 0, ";ss is for the first area");

      type("ssj");
      await waitForScrollTop(browser, top => top > 0, "ss is for the page");
      is(areas[0].scrollTop, 0, "The area stays where it is");
      type("gg");
      await waitForScrollTop(browser, top => !top, "gg scrolls the page");

      let shown = BrowserTestUtils.waitForEvent(panel, "popupshown");
      panel.openPopup(button);
      await shown;
      await chooseArea(browser, inPanelToo);
      await checkScroll(browser, inPanelToo);
      type(";ss");
      await flushKeys(browser);
      await checkScroll(browser, inPanel);
      panelButton.focus();
      type("j");
      await waitForScroll(
        inPanel,
        top => top > 0,
        "The keys work with the focus in the panel"
      );
      is(inPanelToo.scrollTop, 0, "The other one stays where it is");

      let hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
      panel.hidePopup();
      await hidden;
      inPanel.scrollTop = 0;
      await SimpleTest.promiseFocus(browser);
      type("j");
      await waitForScrollTop(
        browser,
        top => top > 0,
        "The keys are for the page after the panel has closed"
      );
    });
  }

  await withFocusedTab(KEYS_PAGE, async browser => {
    await waitForClaim(browser);
    await chooseArea(browser, areas[0]);
    type("ssj");
    await waitForScrollTop(browser, top => top > 0, "ss is for the page too");
    await chooseArea(browser, areas[0]);
    let tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, KEYS_PAGE);
    await waitForClaim(tab.linkedBrowser);
    type("j");
    await waitForScrollTop(
      tab.linkedBrowser,
      top => top > 0,
      "Another tab has its own keys"
    );
    BrowserTestUtils.removeTab(tab);
  });
  areas.forEach(area => area.remove());
  panel.remove();
});

add_task(async function test_addon_popup() {
  let extension = ExtensionTestUtils.loadExtension({
    manifest: {
      browser_action: { default_popup: "popup.html", default_area: "navbar" },
    },
    files: {
      "popup.html": `<!DOCTYPE html><meta charset="utf-8">
        <script src="popup.js"></script>
        <button id="first">First</button><button id="second">Second</button>
        <input id="field"><div style="height: 3000px"></div>`,
      "popup.js": `
        addEventListener("click", ({ target, isTrusted }) =>
          browser.test.sendMessage("clicked", [target.id, isTrusted]));
        addEventListener("keydown", ({ key }) =>
          browser.test.sendMessage("key", key));
        addEventListener("load", () => browser.test.sendMessage("loaded"));
      `,
    },
  });
  await extension.startup();
  await withFocusedTab(KEYS_PAGE, async browser => {
    await waitForClaim(browser);
    let action = await TestUtils.waitForCondition(() =>
      document.querySelector(
        `#nav-bar [data-extensionid="${extension.id}"] .unified-extensions-item-action-button`
      )
    );
    await follow(action);
    await extension.awaitMessage("loaded");
    let popup = await TestUtils.waitForCondition(() => {
      let found = document.querySelector("panel .webextension-popup-browser");
      return found?.closest("panel").state == "open" && found;
    });
    await SimpleTest.promiseFocus(popup);
    await waitForFrames(popup);

    type("j");
    await waitForScrollTop(
      popup,
      top => top > 0,
      "The popup has the scroll keys"
    );
    type("gg");
    await waitForScrollTop(popup, top => !top, "And gg scrolls it back");

    type(";f");
    type(await getHintLabel(popup, 1));
    Assert.deepEqual(
      await extension.awaitMessage("clicked"),
      ["second", true],
      "A label clicks a button of the popup"
    );
    await TestUtils.waitForCondition(() => !HintSession.get(popup));

    type("q");
    is(
      await extension.awaitMessage("key"),
      "q",
      "The popup gets other keys, but none of those before"
    );

    type(";sf");
    await TestUtils.waitForCondition(() => !HintSession.get(popup));
    type("G");
    await waitForScrollTop(popup, top => top > 0, ";sf scrolls the popup");
    type(";ss");
    type("gg");
    await waitForScrollTop(popup, top => !top, ";ss scrolls it too");
    is(await getScrollTop(browser), 0, "The page stays where it is");

    let hidden = BrowserTestUtils.waitForEvent(
      popup.closest("panel"),
      "popuphidden"
    );
    popup.closest("panel").hidePopup();
    await hidden;
  });
  await extension.unload();
});

add_task(async function test_tabs() {
  let first = gBrowser.selectedTab;
  await withFocusedTab(KEYS_PAGE, async browser => {
    await waitForClaim(browser);
    await follow(first);
    is(gBrowser.selectedTab, first, "The label of a tab selects it");
    await TestUtils.waitForCondition(
      () => document.activeElement == first.linkedBrowser,
      "Its page has the focus"
    );

    await BrowserTestUtils.switchTab(
      gBrowser,
      gBrowser.getTabForBrowser(browser)
    );
    await SimpleTest.promiseFocus(browser);
    await showHints(button);
    await BrowserTestUtils.switchTab(gBrowser, first);
    ok(!isHinting(), "Another tab ends the hints");
  });
});

add_task(async function test_remapped() {
  registerCleanupFunction(() => Surfingkeys.setConfig(null));
  await withFocusedTab("about:support", async () => {
    Surfingkeys.setConfig({ remaps: { ";f": null, ",b": ";f" } });
    clicks.length = 0;
    await follow(button, ",b");
    is(clicks.length, 1, "Another key can show the hints");
    type(";f");
    await flushKeys(gBrowser.selectedBrowser);
    ok(!isHinting(), "The default key can be removed");
  });
  Surfingkeys.setConfig(null);
});
