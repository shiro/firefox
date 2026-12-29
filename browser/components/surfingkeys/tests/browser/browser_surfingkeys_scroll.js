/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

async function checkScrolling(browser) {
  await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
  is(await getScrollTop(browser), 0, "Starts at the top");
  type("j");
  await waitForScrollTop(browser, y => y == 70, "j scrolls one step down");
  type("3j");
  await waitForScrollTop(
    browser,
    y => y == 280,
    "A count multiplies the distance"
  );
  type("k");
  await waitForScrollTop(browser, y => y == 210, "k scrolls one step up");
  type("G");
  await waitForScrollTop(browser, y => y > 1000, "G scrolls to the bottom");
  let bottom = await getScrollTop(browser);
  type("e");
  await waitForScrollTop(browser, y => y < bottom, "e scrolls half a page up");
  type("gg");
  await waitForScrollTop(browser, y => y == 0, "gg scrolls to the top");
  await SpecialPowers.popPrefEnv();
}

add_task(async function test_about_page() {
  await withFocusedTab("about:license", checkScrolling);
});

add_task(async function test_nested_scroller() {
  await withFocusedTab("about:preferences", async browser => {
    await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
    // The page focuses its search field.
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(() =>
        content.document.activeElement?.localName.includes("search")
      )
    );
    EventUtils.synthesizeKey("KEY_Escape");
    type("j");
    await SpecialPowers.spawn(browser, [], async () => {
      await ContentTaskUtils.waitForCondition(() =>
        [...content.document.querySelectorAll("*")].some(
          element => element.scrollTop > 0
        )
      );
      ok(true, "j scrolls the main area, which is not the root element");
    });
    await SpecialPowers.popPrefEnv();
  });
});

add_task(async function test_web_page_without_addon() {
  await disableAddon();
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await checkScrolling(browser);
    let keys = await SpecialPowers.spawn(
      browser,
      [],
      () => content.wrappedJSObject.keys.length
    );
    is(keys, 0, "The page never sees the keys");
  });
});
