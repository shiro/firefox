/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const BUSY_PAGE = TEST_ROOT + "file_busy.sjs";
const SLOW_PAGE = TEST_ROOT + "file_slow.sjs";
const TARGET = HINTS_PAGE.replace("example.com", "example.org");

// The point is to press keys at certain moments of a page load.
// eslint-disable-next-line mozilla/no-arbitrary-setTimeout
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

add_setup(async function () {
  await setAddonStorage({ marks: { a: { url: TARGET } } });
  await TestUtils.waitForCondition(() => Surfingkeys.blocklist);
  registerCleanupFunction(() => setAddonStorage({}));
});

// The load event is far off, so this doesn't wait for it.
async function openPage(url) {
  let tab = BrowserTestUtils.addTab(gBrowser, url);
  gBrowser.selectedTab = tab;
  await TestUtils.waitForCondition(
    () => tab.linkedBrowser.currentURI.spec == url
  );
  await SimpleTest.promiseFocus(tab.linkedBrowser);
  return tab;
}

add_task(async function test_mark_opens_while_page_is_frozen() {
  let tab = await openPage(BUSY_PAGE + "?script");
  // Well into the five seconds of the script.
  await wait(2000);
  let opened = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "TabOpen");
  let start = ChromeUtils.now();
  type("'a");
  let { target } = await opened;
  let time = ChromeUtils.now() - start;
  Assert.less(time, 1000, "The mark opens without waiting for the page");
  await TestUtils.waitForCondition(
    () => target.linkedBrowser.currentURI.spec == TARGET
  );
  BrowserTestUtils.removeTab(target);
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_mark_keys_are_text_in_a_field() {
  let tab = await openPage(BUSY_PAGE);
  let browser = tab.linkedBrowser;
  await waitForClaim(browser);
  await BrowserTestUtils.synthesizeMouseAtCenter("input", {}, browser);
  await TestUtils.waitForCondition(
    () => window.windowUtils.IMEStatus == window.windowUtils.IME_STATUS_ENABLED,
    "The window knows that a field has the focus"
  );
  let count = gBrowser.tabs.length;
  type("'a");
  await TestUtils.waitForCondition(() =>
    SpecialPowers.spawn(
      browser,
      [],
      () => content.document.querySelector("input").value == "'a"
    )
  );
  is(gBrowser.tabs.length, count, "No mark was opened");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_mark_keys_of_a_disabled_site() {
  await setAddonStorage({
    marks: { a: { url: TARGET } },
    blocklist: { "https://example.com": 1 },
  });
  await TestUtils.waitForCondition(
    () => Surfingkeys.blocklist["https://example.com"]
  );
  let tab = await openPage(BUSY_PAGE);
  await waitForClaim(tab.linkedBrowser);
  let count = gBrowser.tabs.length;
  type("'a");
  await wait(1000);
  is(gBrowser.tabs.length, count, "The keys are left to the page");
  BrowserTestUtils.removeTab(tab);
  await setAddonStorage({ marks: { a: { url: TARGET } } });
  await TestUtils.waitForCondition(
    () => !Surfingkeys.blocklist["https://example.com"]
  );
});

add_task(async function test_mark_scrolls_before_the_page_is_complete() {
  await setAddonStorage({
    marks: { s: { url: SLOW_PAGE, scrollLeft: 0, scrollTop: 3000 } },
  });
  await withFocusedTab("about:license", async () => {
    let start = gBrowser.selectedTab;
    type("'s");
    await TestUtils.waitForCondition(() => gBrowser.selectedTab != start);
    let tab = gBrowser.selectedTab;
    await TestUtils.waitForCondition(
      () => tab.linkedBrowser.currentURI.spec == SLOW_PAGE
    );
    await waitForScrollTop(
      tab.linkedBrowser,
      y => y == 3000,
      "The page is at the position of the mark"
    );
    ok(tab.hasAttribute("busy"), "The page is still loading");
    BrowserTestUtils.removeTab(tab);
  });
});
