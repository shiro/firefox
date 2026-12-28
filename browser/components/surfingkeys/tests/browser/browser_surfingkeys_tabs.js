/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

add_task(async function test_switch_from_blank_tab() {
  let first = gBrowser.selectedTab;
  let blank = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  let last = await BrowserTestUtils.addTab(gBrowser, "about:blank");

  await SimpleTest.promiseFocus(blank.linkedBrowser);
  let selected = BrowserTestUtils.waitForEvent(
    gBrowser.tabContainer,
    "TabSelect"
  );
  type("E");
  await selected;
  is(gBrowser.selectedTab, first, "E selects the previous tab");

  gBrowser.selectedTab = blank;
  await SimpleTest.promiseFocus(blank.linkedBrowser);
  selected = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "TabSelect");
  type("R");
  await selected;
  is(gBrowser.selectedTab, last, "R selects the next tab");

  await SimpleTest.promiseFocus(last.linkedBrowser);
  selected = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "TabSelect");
  type("2E");
  await selected;
  is(gBrowser.selectedTab, first, "A count applies to the command");

  BrowserTestUtils.removeTab(last);
  BrowserTestUtils.removeTab(blank);
});

add_task(async function test_close_and_restore() {
  let first = gBrowser.selectedTab;
  let tab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:license"
  );
  await SimpleTest.promiseFocus(tab.linkedBrowser);
  let closed = BrowserTestUtils.waitForTabClosing(tab);
  type("x");
  await closed;
  is(gBrowser.selectedTab, first, "x closes the tab");

  let blank = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  await SimpleTest.promiseFocus(blank.linkedBrowser);
  await TestUtils.waitForCondition(
    () => !tab.isConnected && SessionStore.getClosedTabCount(window)
  );
  type("X");
  let restored = await TestUtils.waitForCondition(() =>
    gBrowser.tabs.find(
      ({ linkedBrowser }) => linkedBrowser.currentURI.spec == "about:license"
    )
  );
  ok(restored, "X restores the tab");
  BrowserTestUtils.removeTab(restored);
  BrowserTestUtils.removeTab(blank);
});

add_task(async function test_copy_url_and_history() {
  await withFocusedTab("about:license", async browser => {
    await SimpleTest.promiseClipboardChange("about:license", () => type("yy"));

    let loaded = BrowserTestUtils.browserLoaded(
      browser,
      false,
      "about:mozilla"
    );
    BrowserTestUtils.startLoadingURIString(browser, "about:mozilla");
    await loaded;
    await SimpleTest.promiseFocus(browser);

    let shown = BrowserTestUtils.waitForLocationChange(
      gBrowser,
      "about:license"
    );
    type("S");
    await shown;
    ok(gBrowser.canGoForward, "S goes back");

    await SimpleTest.promiseFocus(browser);
    shown = BrowserTestUtils.waitForLocationChange(gBrowser, "about:mozilla");
    type("D");
    await shown;
    ok(!gBrowser.canGoForward, "D goes forward");
  });
});

add_task(async function test_url_bar_commands() {
  await withFocusedTab("about:license", async () => {
    type("go");
    await TestUtils.waitForCondition(() => gURLBar.focused);
    ok(true, "go focuses the URL bar");
    gURLBar.view.close();
  });
  await withFocusedTab("about:license", async () => {
    type("T");
    await TestUtils.waitForCondition(
      () => gURLBar.focused && gURLBar.searchMode
    );
    is(
      gURLBar.searchMode.source,
      UrlbarShared.RESULT_SOURCE.TABS,
      "T searches the open tabs"
    );
    gURLBar.searchMode = null;
    gURLBar.view.close();
  });
});

add_task(async function test_nothing_focused_in_window() {
  let first = gBrowser.selectedTab;
  let blank = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  Services.focus.clearFocus(window);
  type("E");
  is(
    gBrowser.selectedTab,
    first,
    "The window handles the key when no page can receive it"
  );
  BrowserTestUtils.removeTab(blank);
});
