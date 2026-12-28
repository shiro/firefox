/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

function getClicks(context) {
  return SpecialPowers.spawn(context, [], () =>
    Cu.cloneInto(content.wrappedJSObject.clicks, {})
  );
}

async function openHintsPage(task) {
  await withFocusedTab(HINTS_PAGE, async browser => {
    await TestUtils.waitForCondition(
      () =>
        browser.browsingContext.children[0]?.currentWindowGlobal.documentURI
          .host == "example.org"
    );
    await SpecialPowers.spawn(browser.browsingContext.children[0], [], () =>
      ContentTaskUtils.waitForCondition(
        () => content.document.readyState == "complete"
      )
    );
    await task(browser);
  });
}

add_task(async function test_about_page() {
  await withFocusedTab("about:addons", async browser => {
    await SpecialPowers.spawn(browser, [], () => {
      content.clicked = null;
      content.addEventListener(
        "click",
        event => {
          content.clicked = event.isTrusted;
        },
        { capture: true, once: true }
      );
    });
    type("f");
    // The first element is the search field.
    type(await getHintLabel(browser, 1));
    await SpecialPowers.spawn(browser, [], async () => {
      await ContentTaskUtils.waitForCondition(() => content.clicked !== null);
      ok(content.clicked, "A hint clicks an element of an about: page");
    });
  });
});

add_task(async function test_addon_on_web_page() {
  await openHintsPage(async browser => {
    await waitForClaim(browser);
    type("f");
    let label = await SpecialPowers.spawn(browser, [], async () => {
      let find = () =>
        [
          ...(content.document
            .querySelector(".surfingkeys_hints_host")
            ?.shadowRoot.querySelectorAll("section > div") ?? []),
        ].find(node => {
          let button = content.document.getElementById("first");
          return (
            Math.abs(
              node.getBoundingClientRect().top -
                button.getBoundingClientRect().top
            ) < 15
          );
        });
      await ContentTaskUtils.waitForCondition(find);
      return find().textContent;
    });
    type(label.toLowerCase());
    await TestUtils.waitForCondition(
      async () => (await getClicks(browser)).length
    );
    is(
      (await getClicks(browser))[0].id,
      "first",
      "The add-on clicks the button"
    );
    is((await getClicks(browser)).length, 1, "Only one layer reacts");
  });
});

add_task(async function test_native_on_web_page() {
  await disableAddon();

  await openHintsPage(async browser => {
    type("fa");
    await TestUtils.waitForCondition(
      async () => (await getClicks(browser)).length
    );
    Assert.deepEqual(
      await getClicks(browser),
      [{ id: "first", isTrusted: true }],
      "The first label belongs to the topmost element"
    );

    type("fg");
    let frame = browser.browsingContext.children[0];
    await TestUtils.waitForCondition(
      async () => (await getClicks(frame)).length
    );
    Assert.deepEqual(
      await getClicks(frame),
      [{ id: "inner", isTrusted: true }],
      "Labels extend into frames of other sites"
    );
  });

  await openHintsPage(async browser => {
    let opened = BrowserTestUtils.waitForNewTab(gBrowser, SYNTHETIC_PAGE);
    type("afs");
    let tab = await opened;
    is(gBrowser.selectedTab, tab, "af opens the link in a new selected tab");
    BrowserTestUtils.removeTab(tab);
    is(browser.currentURI.spec, HINTS_PAGE, "The first page stays");
  });

  await openHintsPage(async browser => {
    type("fd");
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(
        () => content.document.activeElement.id == "text"
      )
    );
    type("fa");
    await SpecialPowers.spawn(browser, [], async () => {
      let input = content.document.getElementById("text");
      await ContentTaskUtils.waitForCondition(() => input.value == "fa");
      ok(true, "A hint on a text field starts text input");
    });
  });
});

add_task(async function test_cancel() {
  await withFocusedTab("about:license", async browser => {
    type("f");
    await TestUtils.waitForCondition(() => HintSession.get(browser));
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => !HintSession.get(browser));
    type("G");
    await waitForScrollTop(
      browser,
      y => y > 0,
      "Escape returns to the normal commands"
    );
  });
});
