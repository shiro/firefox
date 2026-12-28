/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { TabStateFlusher } = ChromeUtils.importESModule(
  "moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs"
);
const { UrlbarTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/UrlbarTestUtils.sys.mjs"
);

const { RESULT_SOURCE } = UrlbarShared;
const BOOKMARK_URL = "https://example.com/surfingkeys-bookmark";

UrlbarTestUtils.init(this);

add_setup(async function () {
  let bookmark = await PlacesUtils.bookmarks.insert({
    parentGuid: PlacesUtils.bookmarks.toolbarGuid,
    title: "Marked page",
    url: BOOKMARK_URL,
  });
  registerCleanupFunction(async () => {
    await PlacesUtils.bookmarks.remove(bookmark);
    await PlacesUtils.history.clear();
  });
});

function closeTabsAfter(tab) {
  while (gBrowser.tabs.at(-1) != tab) {
    BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
  }
}

// Types keys on a page and checks which search mode the URL bar then has.
async function checkSearchMode(url, keys, expected, { newTab }) {
  await withFocusedTab(url, async browser => {
    if (url.startsWith("https:")) {
      await waitForClaim(browser);
    }
    let tab = gBrowser.selectedTab;
    type(keys);
    await TestUtils.waitForCondition(
      () => gURLBar.focused && gURLBar.searchMode,
      `${keys} opens the URL bar on ${url}`
    );
    for (let [name, value] of Object.entries(expected)) {
      is(gURLBar.searchMode[name], value, `${keys} sets ${name} on ${url}`);
    }
    is(gBrowser.selectedTab != tab, newTab, "It opens a new tab if it should");
    await UrlbarTestUtils.promisePopupClose(window);
    gURLBar.handleRevert();
    closeTabsAfter(tab);
  });
}

for (let url of [SYNTHETIC_PAGE, "about:license"]) {
  add_task(async function test_search_modes() {
    await checkSearchMode(
      url,
      "b",
      { source: RESULT_SOURCE.BOOKMARKS },
      { newTab: true }
    );
    await checkSearchMode(
      url,
      "oh",
      { source: RESULT_SOURCE.HISTORY },
      { newTab: true }
    );
    await checkSearchMode(
      url,
      "T",
      { source: RESULT_SOURCE.TABS },
      { newTab: false }
    );
    await checkSearchMode(
      url,
      "og",
      { engineName: "Google" },
      { newTab: true }
    );
  });

  add_task(async function test_open_url() {
    await withFocusedTab(url, async browser => {
      if (url.startsWith("https:")) {
        await waitForClaim(browser);
      }
      let tab = gBrowser.selectedTab;
      type("go");
      await TestUtils.waitForCondition(() => gURLBar.focused);
      is(gBrowser.selectedTab, tab, "go uses the current tab");
      browser.focus();
      type("t");
      await TestUtils.waitForCondition(() => gBrowser.selectedTab != tab);
      await TestUtils.waitForCondition(() => gURLBar.focused);
      ok(true, "t opens a new tab with the URL bar");
      closeTabsAfter(tab);
    });
  });
}

add_task(async function test_closed_tabs() {
  let closed = BrowserTestUtils.addTab(gBrowser, HINTS_PAGE);
  await BrowserTestUtils.browserLoaded(closed.linkedBrowser);
  await TabStateFlusher.flush(closed.linkedBrowser);
  BrowserTestUtils.removeTab(closed);

  await withFocusedTab("about:license", async () => {
    let tab = gBrowser.selectedTab;
    type("ox");
    await TestUtils.waitForCondition(() => gURLBar.focused);
    await UrlbarTestUtils.promiseSearchComplete(window);
    let { url, source } = await UrlbarTestUtils.getDetailsOfResultAt(window, 0);
    is(url, HINTS_PAGE, "ox lists the closed tab first");
    is(source, RESULT_SOURCE.HISTORY, "It is a result from history");
    let loaded = BrowserTestUtils.browserLoaded(gBrowser.selectedBrowser);
    EventUtils.synthesizeKey("KEY_ArrowDown");
    EventUtils.synthesizeKey("KEY_Enter");
    await loaded;
    is(gBrowser.currentURI.spec, HINTS_PAGE, "Enter opens it");
    isnot(gBrowser.selectedTab, tab, "In a new tab");
    closeTabsAfter(tab);

    gURLBar.focus();
    await UrlbarTestUtils.promiseAutocompleteResultPopup({
      window,
      value: "file_hints",
    });
    let results = UrlbarTestUtils.getResultCount(window);
    let details = [];
    for (let i = 0; i < results; i++) {
      details.push(await UrlbarTestUtils.getDetailsOfResultAt(window, i));
    }
    ok(
      details.some(result => result.source == RESULT_SOURCE.SEARCH),
      "The URL bar works as usual afterwards"
    );
    await UrlbarTestUtils.promisePopupClose(window);
    gURLBar.handleRevert();
  });
});

add_task(async function test_prefer_omnibar() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.surfingkeys.urlbar", false]],
  });
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    type("b");
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(() =>
        [...content.document.documentElement.children].some(element =>
          element.openOrClosedShadowRoot?.querySelector("iframe")
        )
      )
    );
    ok(!gURLBar.focused, "The add-on's omnibar opens instead");
  });
  await SpecialPowers.popPrefEnv();
});
