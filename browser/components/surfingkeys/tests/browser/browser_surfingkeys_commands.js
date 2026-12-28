/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const KEYS_PAGE = TEST_ROOT + "file_keys.html";

add_setup(async function () {
  await disableAddon();
  await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
});

function getScroll(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    let { scrollLeft, scrollTop, scrollLeftMax, scrollTopMax } =
      content.document.scrollingElement;
    return { scrollLeft, scrollTop, scrollLeftMax, scrollTopMax };
  });
}

async function waitForScroll(browser, check, message) {
  await TestUtils.waitForCondition(
    async () => check(await getScroll(browser)),
    message
  );
  ok(true, message);
}

function waitForActive(browser, id) {
  return SpecialPowers.spawn(browser, [id], value =>
    ContentTaskUtils.waitForCondition(
      () => content.document.activeElement.id == value,
      `${value} has the focus`
    )
  );
}

function waitForURL(browser, spec) {
  return TestUtils.waitForCondition(
    () => browser.currentURI.spec == spec,
    `The address is ${spec}`
  );
}

add_task(async function test_scroll() {
  await withFocusedTab(KEYS_PAGE, async browser => {
    type("$");
    await waitForScroll(
      browser,
      ({ scrollLeft, scrollLeftMax }) =>
        scrollLeft && scrollLeft == scrollLeftMax,
      "$ goes to the far right"
    );
    type("0");
    await waitForScroll(browser, s => !s.scrollLeft, "0 goes to the far left");
    type("50%");
    await waitForScroll(
      browser,
      ({ scrollTop, scrollTopMax }) =>
        Math.abs(scrollTop - scrollTopMax / 2) <= 1,
      "50% goes to the middle"
    );
  });
});

add_task(async function test_hints_and_links() {
  await withFocusedTab(KEYS_PAGE, async browser => {
    type("]]");
    await waitForURL(browser, `${KEYS_PAGE}#next`);
    type("[[");
    await waitForURL(browser, `${KEYS_PAGE}#previous`);
    type("g#");
    await waitForURL(browser, KEYS_PAGE);
    await SimpleTest.promiseFocus(browser);

    type("gi");
    await waitForActive(browser, "field");
    EventUtils.synthesizeKey("KEY_Escape");
    type("i");
    await waitForActive(browser, "field");
    EventUtils.synthesizeKey("KEY_Escape");

    type("q");
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(
        () => content.document.getElementById("button").textContent == "clicked"
      )
    );
    ok(true, "q clicks the only button");

    type("ya");
    let label = await getHintLabel(browser, 2);
    await SimpleTest.promiseClipboardChange(
      "https://example.com/elsewhere",
      () => type(label)
    );

    let count = gBrowser.tabs.length;
    type("cf");
    for (let index of [0, 1]) {
      type(await getHintLabel(browser, index));
      await TestUtils.waitForCondition(
        () => gBrowser.tabs.length == count + index + 1
      );
    }
    ok(HintSession.get(browser), "cf keeps the hints for more links");
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => !HintSession.get(browser));
    while (gBrowser.tabs.length > count) {
      BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
    }
  });
});

add_task(async function test_find() {
  await withFocusedTab(KEYS_PAGE, async browser => {
    let findBar = await gFindBarPromise(browser);
    type("/");
    await TestUtils.waitForCondition(() => !findBar.hidden);
    EventUtils.sendString("words");
    await TestUtils.waitForCondition(() => findBar._findField.value == "words");
    EventUtils.synthesizeKey("KEY_Escape");
    await SimpleTest.promiseFocus(browser);
    let getOffset = () =>
      SpecialPowers.spawn(browser, [], () => {
        let selection = content.getSelection();
        return selection.rangeCount ? selection.getRangeAt(0).startOffset : -1;
      });
    let first = "Some ".length;
    let second = "Some words, then some more ".length;
    await TestUtils.waitForCondition(async () => (await getOffset()) == first);
    // Once the find bar is closed, the first try stays at the same match, as it
    // does with F3.
    let goTo = (key, offset) =>
      TestUtils.waitForCondition(async () => {
        if ((await getOffset()) == offset) {
          return true;
        }
        type(key);
        return false;
      }, `${key} goes to the match at ${offset}`);
    await goTo("n", second);
    await goTo("N", first);
    ok(true, "n and N go through the matches");
    findBar.close();
  });
});

function gFindBarPromise(browser) {
  return gBrowser.getFindBar(gBrowser.getTabForBrowser(browser));
}

add_task(async function test_url_and_bookmark() {
  await withFocusedTab(`${KEYS_PAGE}?query#hash`, async browser => {
    let url = browser.currentURI.spec;
    await PlacesUtils.bookmarks.insert({
      parentGuid: PlacesUtils.bookmarks.toolbarGuid,
      url,
    });
    type(";db");
    await TestUtils.waitForCondition(
      async () => !(await PlacesUtils.bookmarks.fetch({ url }))
    );
    ok(true, ";db removes the bookmark");
    type("g?");
    await waitForURL(browser, KEYS_PAGE);
  });
});

add_task(async function test_tabs() {
  let first = gBrowser.selectedTab;
  let open = async () => {
    let tab = await BrowserTestUtils.openNewForegroundTab(
      gBrowser,
      "about:license"
    );
    await SimpleTest.promiseFocus(tab.linkedBrowser);
    return tab;
  };
  let go = async (keys, tab) => {
    type(keys);
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab, keys);
    ok(true, `${keys} selects the right tab`);
    await SimpleTest.promiseFocus(tab.linkedBrowser);
  };
  let [a, b, c] = [await open(), await open(), await open()];
  await go("B", b);
  await go("B", a);
  await go("F", b);
  await go("gt", c);
  await go("2B", a);
  gBrowser.selectedTab = c;
  await SimpleTest.promiseFocus(c.linkedBrowser);
  await go("B", a);
  gBrowser.selectedTab = c;
  await SimpleTest.promiseFocus(c.linkedBrowser);

  type("gxt");
  await TestUtils.waitForCondition(() => !b.isConnected || b.closing);
  ok(!a.closing, "gxt closes one tab on the left");
  type("gx0");
  await TestUtils.waitForCondition(() => !a.isConnected || a.closing);
  ok(!first.isConnected || first.closing, "gx0 closes all on the left");
  await TestUtils.waitForCondition(() => gBrowser.tabs.length == 1);
  BrowserTestUtils.addTab(gBrowser, "about:blank");
  BrowserTestUtils.removeTab(c);
});

add_task(async function test_pass_through() {
  await withFocusedTab("about:license", async browser => {
    EventUtils.synthesizeKey("i", { altKey: true });
    type("G");
    is((await getScroll(browser)).scrollTop, 0, "The page has all keys");
    EventUtils.synthesizeKey("KEY_Escape");
    type("G");
    await waitForScroll(browser, s => s.scrollTop, "Escape ends that");
  });
});

add_task(async function test_typed_keys() {
  await withFocusedTab("about:license", async () => {
    let label = document.getElementById("statuspanel-label");
    type("2g");
    await TestUtils.waitForCondition(
      () => StatusPanel.isVisible && label.value == "2g"
    );
    ok(true, "An unfinished sequence is shown");
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => !StatusPanel.isVisible);
    ok(true, "It goes away again");
  });
});

add_task(async function test_windows() {
  let win = await BrowserTestUtils.openNewBrowserWindow();
  BrowserTestUtils.addTab(win.gBrowser, "about:mozilla");
  await SimpleTest.promiseFocus(window);
  let closed = BrowserTestUtils.windowClosed(win);
  await withFocusedTab("about:license", async browser => {
    let tab = gBrowser.getTabForBrowser(browser);
    let count = gBrowser.tabs.length;
    type(";gw");
    await TestUtils.waitForCondition(() => gBrowser.tabs.length == count + 2);
    await closed;
    ok(true, ";gw takes all tabs of the other window, which closes");

    await SimpleTest.promiseFocus(browser);
    let index = tab.index;
    type(">>");
    await TestUtils.waitForCondition(() => tab.index == index + 1);
    type("<<");
    await TestUtils.waitForCondition(() => tab.index == index);
    EventUtils.synthesizeKey("p", { altKey: true });
    await TestUtils.waitForCondition(() => tab.pinned);
    EventUtils.synthesizeKey("p", { altKey: true });
    await TestUtils.waitForCondition(() => !tab.pinned);
    EventUtils.synthesizeKey("m", { altKey: true });
    await TestUtils.waitForCondition(() => tab.muted);
    EventUtils.synthesizeKey("m", { altKey: true });
    await TestUtils.waitForCondition(() => !tab.muted);
    ok(true, "Tabs can be moved, pinned and muted");

    type(";G");
    await TestUtils.waitForCondition(() => tab.group);
    ok(true, ";G puts tabs into groups");

    let { length } = gBrowser.tabs;
    await SimpleTest.promiseClipboardChange("https://example.com/", () =>
      Cc["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Ci.nsIClipboardHelper)
        .copyString("https://example.com/")
    );
    type("cc");
    await TestUtils.waitForCondition(
      () => gBrowser.tabs.length == length + 1 && gBrowser.selectedTab != tab
    );
    ok(true, "cc opens the address in the clipboard");
  });
  while (gBrowser.tabs.length > 1) {
    BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
  }
});
