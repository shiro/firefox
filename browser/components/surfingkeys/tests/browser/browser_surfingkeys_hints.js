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

async function checkWebPage(waitForKeys) {
  await openHintsPage(async browser => {
    await waitForKeys(browser);
    type("fa");
    await TestUtils.waitForCondition(
      async () => (await getClicks(browser)).length
    );
    Assert.deepEqual(
      await getClicks(browser),
      [{ id: "first", isTrusted: true }],
      "The first label belongs to the topmost element"
    );
    ok(
      await SpecialPowers.spawn(
        browser,
        [],
        () => !content.document.querySelector(".surfingkeys_hints_host")
      ),
      "The add-on draws no labels"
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

  for (let keys of ["afs", "fS"]) {
    await openHintsPage(async browser => {
      await waitForKeys(browser);
      let opened = BrowserTestUtils.waitForNewTab(gBrowser, SYNTHETIC_PAGE);
      type(keys);
      let tab = await opened;
      is(gBrowser.selectedTab, tab, `${keys} opens a new selected tab`);
      BrowserTestUtils.removeTab(tab);
      is(browser.currentURI.spec, HINTS_PAGE, "The first page stays");
    });
  }

  await openHintsPage(async browser => {
    await waitForKeys(browser);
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
}

add_task(async function test_web_page_with_addon() {
  await checkWebPage(waitForClaim);
});

add_task(async function test_hints_of_settings() {
  let file = await IOUtils.createUniqueFile(PathUtils.tempDir, "hints.js");
  await IOUtils.writeUTF8(
    file,
    `
    api.mapkey(",t", "Text of a button", () =>
      api.Hints.create("button, a", element => {
        document.title = "chosen " + element.id;
      })
    );
    api.mapkey(",m", "Several", () =>
      api.Hints.create("button, a", element => {
        document.title += " " + element.id;
      }, { multipleHits: true })
    );
    api.imapkey("<Ctrl-y>", "Open a link", () =>
      api.Hints.create("", api.Hints.dispatchMouseClick, {
        tabbed: true,
        active: true,
      })
    );`
  );
  await Surfingkeys.useConfigFile(file);
  is(Surfingkeys.configError, "", "The settings have no error");

  await openHintsPage(async browser => {
    await waitForClaim(browser);
    let waitForTitle = title =>
      waitFor(() => browser.contentTitle == title, `The title is ${title}`);
    type(",t");
    type(await getHintLabel(browser, 1));
    await waitForTitle("chosen link");
    type(",m");
    type(await getHintLabel(browser, 0));
    await waitForTitle("chosen link first");
    type(await getHintLabel(browser, 1));
    await waitForTitle("chosen link first link");
    type(["KEY_Escape"]);
    await TestUtils.waitForCondition(() => !HintSession.get(browser));
    Assert.deepEqual(await getClicks(browser), [], "Nothing was clicked");

    type("i");
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(
        () => content.document.activeElement.id == "text"
      )
    );
    type("x");
    let opened = BrowserTestUtils.waitForNewTab(gBrowser, SYNTHETIC_PAGE);
    EventUtils.synthesizeKey("y", { ctrlKey: true });
    type("s");
    let tab = await opened;
    ok(true, "Hints can be used from a field");
    BrowserTestUtils.removeTab(tab);
    is(
      await SpecialPowers.spawn(
        browser,
        [],
        () => content.document.getElementById("text").value
      ),
      "x",
      "The keys of the label are not typed into it"
    );
  });
  Services.prefs.clearUserPref("browser.surfingkeys.configFile");
  Surfingkeys.setConfig(null);
  await IOUtils.remove(file);
});

add_task(async function test_texts_with_addon() {
  let html = "<!DOCTYPE html><p>First words</p><p>Second words</p>";
  let url = `https://example.com/document-builder.sjs?html=${encodeURIComponent(html)}`;
  await withFocusedTab(url, async browser => {
    await waitForClaim(browser);
    type("yv");
    let label = await getHintLabel(browser, 2);
    await SimpleTest.promiseClipboardChange("Second words", () => type(label));

    type("v");
    type(await getHintLabel(browser, 2));
    await waitForPage(
      browser,
      "getSelection().focusNode?.data",
      "Second words",
      "Visual mode of the add-on starts at the label"
    );
  });
});

const LONG_PAGE = `https://example.com/document-builder.sjs?html=${encodeURIComponent(
  `<!DOCTYPE html><body style="margin:0;height:5000px">
   <a href="#top">Top</a> <a href="#top2">Top</a>
   <a href="#below" style="position:absolute;top:2000px">Below</a>
   <a href="#below2" style="position:absolute;top:2050px">Below</a>
   <a href="#below3" style="position:absolute;top:2075px">Below</a>
   <script>onscroll = () => { document.title = scrollY; }</script>`
)}`;

add_task(async function test_scroll_during_hints() {
  await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
  await withFocusedTab(LONG_PAGE, async browser => {
    await waitForClaim(browser);
    let { innerHeight } = await SpecialPowers.spawn(browser, [], () => ({
      innerHeight: content.innerHeight,
    }));
    type("f");
    await getHintLabel(browser, 1);
    let presses = Math.ceil((2100 - innerHeight) / 70);
    for (let i = 0; i < presses; i++) {
      type("j");
    }
    await waitForScrollTop(browser, y => y == presses * 70, "j scrolls");
    // Only two of the links were there before.
    await getHintLabel(browser, 2);
    type(await getHintLabel(browser, 0));
    await waitFor(
      () => browser.currentURI.ref == "below",
      "What has come into view has labels"
    );
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_web_page_without_addon() {
  await disableAddon();
  await checkWebPage(() => {});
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
