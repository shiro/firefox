/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

add_task(async function test_disabled() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.surfingkeys.enabled", false]],
  });
  await withFocusedTab("about:license", async browser => {
    let tab = gBrowser.selectedTab;
    type("GEx");
    await flushKeys(browser);
    is(await getScrollTop(browser), 0, "The page does not scroll");
    is(gBrowser.selectedTab, tab, "The tab stays selected");
    ok(!tab.closing, "The tab stays open");

    Services.focus.clearFocus(window);
    type("E");
    is(gBrowser.selectedTab, tab, "The window handles no keys either");
  });

  await SpecialPowers.popPrefEnv();
  await withFocusedTab("about:license", async browser => {
    type("G");
    await waitForScrollTop(
      browser,
      y => y > 0,
      "The pref takes effect without a restart"
    );
  });
});
