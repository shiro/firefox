/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const SLOW_PAGE = TEST_ROOT + "file_slow.sjs";
const STEP = 70;

// The point is to press keys at different moments of a page load.
// eslint-disable-next-line mozilla/no-arbitrary-setTimeout
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function openSlowPage() {
  let tab = BrowserTestUtils.addTab(gBrowser, SLOW_PAGE);
  gBrowser.selectedTab = tab;
  let browser = tab.linkedBrowser;
  await TestUtils.waitForCondition(
    () => browser.currentURI.spec == SLOW_PAGE,
    "The page has started to load"
  );
  await SimpleTest.promiseFocus(browser);
  await TestUtils.waitForCondition(() =>
    SpecialPowers.spawn(
      browser,
      [],
      () => content.document.scrollingElement?.scrollTopMax > 0
    )
  );
  return tab;
}

const isLoading = browser =>
  SpecialPowers.spawn(
    browser,
    [],
    () => content.document.readyState == "loading"
  );

// The page is passed on from the native layer to the add-on while it loads.
add_task(async function test_scroll_while_loading() {
  let tab = await openSlowPage();
  let browser = tab.linkedBrowser;
  ok(await isLoading(browser), "The page is still loading");
  let count = 30;
  for (let i = 0; i < count; i++) {
    type("j");
    await wait(40);
  }
  await waitForScrollTop(
    browser,
    y => y == count * STEP,
    "Each key press has scrolled one step"
  );
  type("gg");
  await waitForScrollTop(browser, y => y == 0, "gg goes back");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_count_while_loading() {
  for (let delay of [0, 30, 60, 100, 200]) {
    let tab = await openSlowPage();
    let browser = tab.linkedBrowser;
    let page = await SpecialPowers.spawn(
      browser,
      [],
      () => content.innerHeight / 2
    );
    type("3");
    await wait(delay);
    type("d");
    await waitForScrollTop(
      browser,
      y => Math.abs(y - 3 * page) <= 1,
      `3d scrolls three times, with ${delay} ms between the keys`
    );
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function test_key_during_navigation() {
  await withFocusedTab(SLOW_PAGE, async browser => {
    let loaded = BrowserTestUtils.browserLoaded(browser, false, HINTS_PAGE);
    BrowserTestUtils.startLoadingURIString(browser, HINTS_PAGE);
    for (let i = 0; i < 10; i++) {
      type("j");
      await wait(20);
    }
    await loaded;
    await SimpleTest.promiseFocus(browser);
    type("R");
    ok(browser.isConnected, "Keys during a navigation do no harm");
    let tab = gBrowser.getTabForBrowser(browser);
    await TestUtils.waitForCondition(() => gBrowser.selectedTab != tab);
    ok(true, "Keys work on the new page");
  });
});

add_task(async function test_same_everywhere() {
  let positions = [];
  let measure = async browser => {
    for (let keys of ["j", "3j", "d", "P", "U", "2e", "k"]) {
      type(keys);
      let before;
      await TestUtils.waitForCondition(async () => {
        let last = before;
        before = await getScrollTop(browser);
        return before == last;
      });
      positions.push(before);
    }
  };
  await withFocusedTab(SLOW_PAGE, async browser => {
    await waitForClaim(browser);
    await measure(browser);
  });
  let withAddon = positions.splice(0);
  await disableAddon();
  await withFocusedTab(SLOW_PAGE, measure);
  Assert.deepEqual(
    positions,
    withAddon,
    "The steps don't depend on the add-on"
  );
});
