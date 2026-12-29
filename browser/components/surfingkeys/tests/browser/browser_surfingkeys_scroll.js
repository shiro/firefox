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

// How the page moves is the same as with Surfingkeys' own scrolling: 70 pixels in
// 100 ms, and on at that speed while the key is down.
async function checkSmoothScrolling(browser) {
  await SpecialPowers.spawn(browser, [], () => {
    content.scrollTo({ top: 0, behavior: "instant" });
    content.positions = [];
    content.addEventListener("scroll", () => {
      content.positions.push([content.performance.now(), content.scrollY]);
    });
  });
  type("jjj");
  await waitForScrollTop(browser, y => y == 210, "Quick presses add up");
  let positions = await SpecialPowers.spawn(
    browser,
    [],
    () => content.positions
  );
  Assert.greater(positions.length, 2, "It takes several frames");
  let last = positions.at(-1);
  Assert.less(last[0] - positions[0][0], 400, "It soon comes to rest");

  EventUtils.synthesizeKey("j", { type: "keydown", code: "KeyJ" });
  await waitForScrollTop(browser, y => y > 500, "A held key goes on scrolling");
  EventUtils.synthesizeKey("j", { type: "keyup", code: "KeyJ" });
  await flushKeys(browser);
  await waitForFrames(browser);
  let end = await getScrollTop(browser);
  await waitForFrames(browser);
  is(await getScrollTop(browser), end, "It stops when the key is released");
  let [first, second] = await SpecialPowers.spawn(browser, [], () => [
    content.positions.find(([, y]) => y > 280),
    content.positions.at(-1),
  ]);
  let speed = (second[1] - first[1]) / (second[0] - first[0]);
  Assert.less(Math.abs(speed - 0.7), 0.2, `The speed is even: ${speed}`);

  type("jk");
  await waitForScrollTop(browser, y => y == end, "Opposite keys cancel out");
  type("gg");
  await waitForScrollTop(browser, y => y == 0, "gg scrolls to the top");
}

add_task(async function test_smooth_scrolling() {
  await withFocusedTab("about:license", checkSmoothScrolling);
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    await checkSmoothScrolling(browser);
  });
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
