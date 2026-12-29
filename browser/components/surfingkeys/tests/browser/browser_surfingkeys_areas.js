/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { ObjectUtils } = ChromeUtils.importESModule(
  "resource://gre/modules/ObjectUtils.sys.mjs"
);

const AREAS_PAGE = TEST_ROOT + "file_areas.html";

// How far each area is scrolled.
function getPositions(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    let { document } = content;
    let areas = {
      page: document.scrollingElement,
      outer: document.getElementById("outer"),
      inner: document.getElementById("inner"),
      shadow: document
        .getElementById("host")
        .openOrClosedShadowRoot.getElementById("shadow"),
      added: document.getElementById("added"),
    };
    return Object.fromEntries(
      Object.entries(areas)
        .filter(([, area]) => area?.scrollTop || area?.scrollLeft)
        .map(([name, { scrollTop, scrollLeft }]) => [
          name,
          [scrollLeft, scrollTop],
        ])
    );
  });
}

async function waitForPositions(browser, expected, message) {
  let positions;
  await TestUtils.waitForCondition(async () => {
    positions = await getPositions(browser);
    return ObjectUtils.deepEqual(positions, expected);
  }, message).catch(() => {});
  Assert.deepEqual(positions, expected, message);
}

add_setup(async function () {
  // No default key goes to the next area.
  let file = await IOUtils.createUniqueFile(PathUtils.tempDir, "areas.js");
  await IOUtils.writeUTF8(
    file,
    `api.mapkey("cs", "Next area", api.nativeCommand("nextScrollArea"));`
  );
  registerCleanupFunction(async () => {
    Services.prefs.clearUserPref("browser.surfingkeys.configFile");
    Surfingkeys.setConfig(null);
    await IOUtils.remove(file);
  });
  await Surfingkeys.useConfigFile(file);
  is(Surfingkeys.configError, "", "The settings have no error");
});

for (let hasAddon of [true, false]) {
  add_task(async function test_areas() {
    if (!hasAddon) {
      await disableAddon();
    }
    await withFocusedTab(AREAS_PAGE, async browser => {
      if (hasAddon) {
        await waitForClaim(browser);
      }
      type("j");
      await waitForPositions(browser, { page: [0, 70] }, "j scrolls the page");
      type("csj");
      await waitForPositions(
        browser,
        { page: [0, 70], outer: [0, 70] },
        "cs goes to the next area"
      );
      type("cs");
      type("2j");
      await waitForPositions(
        browser,
        { page: [0, 70], outer: [0, 70], inner: [0, 140] },
        "It gets to a nested area"
      );
      type("l");
      await waitForPositions(
        browser,
        { page: [0, 70], outer: [0, 70], inner: [35, 140] },
        "The area is also the one for horizontal scrolling"
      );
      type("csG");
      let positions;
      await TestUtils.waitForCondition(async () => {
        positions = await getPositions(browser);
        return positions.shadow?.[1] > 2000;
      });
      ok(true, "It gets to an area in a shadow root");
      type("gg");
      await waitForPositions(
        browser,
        { page: [0, 70], outer: [0, 70], inner: [35, 140] },
        "gg uses the area too"
      );
      type("ssgg");
      await waitForPositions(
        browser,
        { outer: [0, 70], inner: [35, 140] },
        "ss goes back to the page"
      );

      type("cscsj");
      await waitForPositions(
        browser,
        { outer: [0, 70], inner: [35, 210] },
        "cs starts with the page again"
      );
      await SpecialPowers.spawn(browser, [], () => {
        let { document } = content;
        document.getElementById("outer").remove();
        let added = document.createElement("div");
        added.id = "added";
        added.style = "width: 200px; height: 100px; overflow: auto";
        added.innerHTML = "<div style='height: 1000px'>Added</div>";
        document.body.prepend(added);
      });
      type("j");
      await waitForPositions(
        browser,
        { page: [0, 70] },
        "Without the area the keys are for the page"
      );
      type("csj");
      await waitForPositions(
        browser,
        { page: [0, 70], added: [0, 70] },
        "cs finds areas that were added later"
      );
    });
  });

  add_task(async function test_hints_for_areas_and_frames() {
    await withFocusedTab(AREAS_PAGE, async browser => {
      if (hasAddon) {
        await waitForClaim(browser);
      }
      let frame = browser.browsingContext.children.find(
        ({ currentURI }) => currentURI.host == "example.org"
      );
      type("sf");
      let session = await TestUtils.waitForCondition(() => {
        let current = HintSession.get(browser);
        return current?.getLabel(0) && current;
      });
      // The page, the outer, the inner one and the one in the shadow root.
      type(session.getLabel(2));
      await TestUtils.waitForCondition(() => !HintSession.get(browser));
      type("j");
      await waitForPositions(
        browser,
        { inner: [0, 70] },
        "sf chooses an area by its label"
      );

      type("w");
      await TestUtils.waitForCondition(
        () => Services.focus.focusedContentBrowsingContext == frame
      );
      ok(true, "w goes to a frame of another site");
      type("G");
      await TestUtils.waitForCondition(() =>
        SpecialPowers.spawn(
          frame,
          [],
          () => content.document.scrollingElement.scrollTop > 0
        )
      );
      ok(true, "Keys scroll the frame");
      type("w");
      await TestUtils.waitForCondition(
        () =>
          Services.focus.focusedContentBrowsingContext ==
          browser.browsingContext
      );
      ok(true, "w goes on to the page");
    });
  });
}
