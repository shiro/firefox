/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

add_task(async function test_url_bar() {
  await withFocusedTab("about:blank", async () => {
    let tab = gBrowser.selectedTab;
    gURLBar.focus();
    gURLBar.value = "";
    type("xEjgg");
    is(gURLBar.value, "xEjgg", "The URL bar gets the text");
    is(gBrowser.selectedTab, tab, "No command runs");
    gURLBar.view.close();
    gURLBar.value = "";
  });
});

add_task(async function test_find_bar() {
  await withFocusedTab("about:license", async () => {
    let findBar = await gFindBarPromise;
    await findBar.onFindCommand();
    await TestUtils.waitForCondition(() =>
      findBar.contains(document.activeElement)
    );
    let tab = gBrowser.selectedTab;
    type("xE");
    is(
      findBar.getElement("findbar-textbox").value,
      "xE",
      "The find bar gets the text"
    );
    is(gBrowser.selectedTab, tab, "No command runs");
    findBar.close();
  });
});

async function checkField(browser, setUp, getText, click) {
  await SpecialPowers.spawn(browser, [setUp], setUpSource => {
    content.eval(setUpSource);
  });
  if (click) {
    await BrowserTestUtils.synthesizeMouseAtCenter("#t", {}, browser);
  }
  let tab = gBrowser.selectedTab;
  type("xEj");
  await SpecialPowers.spawn(browser, [getText], getTextSource =>
    ContentTaskUtils.waitForCondition(
      () => content.eval(getTextSource).trim() == "xEj",
      `${getTextSource} is xEj`
    )
  );
  is(gBrowser.selectedTab, tab, `No command runs for ${getText}`);
}

const FIELDS = [
  [
    "document.body.innerHTML = '<input id=t>'; t.focus()",
    "document.getElementById('t').value",
  ],
  [
    "document.body.innerHTML = '<textarea id=t></textarea>'; t.focus()",
    "document.getElementById('t').value",
  ],
  [
    "document.body.innerHTML = '<p contenteditable id=t></p>'; t.focus()",
    "document.getElementById('t').textContent",
  ],
  [
    "document.body.innerHTML = '<p id=t></p>'; window.root = t.attachShadow({ mode: 'closed' }); root.innerHTML = '<input>'; root.firstChild.focus()",
    "window.root.firstChild.value",
  ],
  [
    "document.body.innerHTML = ''; document.designMode = 'on'; document.body.focus()",
    "document.body.textContent",
  ],
];

add_task(async function test_fields_with_addon() {
  for (let [setUp, getText] of FIELDS.slice(0, 3)) {
    await withFocusedTab(SYNTHETIC_PAGE, async browser => {
      await waitForClaim(browser);
      // Surfingkeys takes the focus away from fields that a script focuses.
      await checkField(browser, setUp, getText, true);
    });
  }
});

// As the cursor in GitHub's code view, which has a shortcut on "y".
async function checkReadOnlyField(browser, attribute) {
  await SpecialPowers.spawn(browser, [attribute], name => {
    let { document } = content;
    document.body.innerHTML = `<textarea id=t inputmode=none ${name}></textarea>`;
    content.wrappedJSObject.eval(
      "window.keys = []; t.onkeydown = e => keys.push(e.key)"
    );
  });
  await BrowserTestUtils.synthesizeMouseAtCenter("#t", {}, browser);
  await SimpleTest.promiseClipboardChange(browser.currentURI.spec, () =>
    type("yy")
  );
  let keys = await SpecialPowers.spawn(browser, [], () =>
    content.wrappedJSObject.keys.join()
  );
  is(keys, "", `The page gets no key with ${attribute}`);
}

async function checkReadOnlyFields(hasAddon) {
  for (let attribute of ["readonly", "aria-readonly=true"]) {
    await withFocusedTab(SYNTHETIC_PAGE, async browser => {
      if (hasAddon) {
        await waitForClaim(browser);
      }
      await checkReadOnlyField(browser, attribute);
    });
  }
}

add_task(async function test_read_only_fields_with_addon() {
  await checkReadOnlyFields(true);
});

add_task(async function test_fields_without_addon() {
  await disableAddon();
  for (let [setUp, getText] of FIELDS) {
    await withFocusedTab(SYNTHETIC_PAGE, browser =>
      checkField(browser, setUp, getText)
    );
  }
  await checkReadOnlyFields(false);
});

// The page is busy when the keys are pressed, and moves the focus before it gets
// to see them. The parent process can't know about the text field in time.
add_task(async function test_focus_race() {
  await withFocusedTab("about:license", async browser => {
    let tab = gBrowser.selectedTab;
    await SpecialPowers.spawn(browser, [], () => {
      let { document } = content;
      let input = document.createElement("input");
      input.id = "race";
      document.body.prepend(input);
      content.setTimeout(() => {
        let end = Date.now() + 1000;
        while (Date.now() < end) {
          // Block the content process.
        }
        input.focus();
      }, 0);
    });
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    await new Promise(resolve => setTimeout(resolve, 300));
    type("xE");
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(
        () => content.document.getElementById("race").value == "xE",
        "The keys are text"
      )
    );
    is(gBrowser.selectedTab, tab, "No command runs");
  });
});

add_task(async function test_composition() {
  await withFocusedTab("about:license", async browser => {
    let tab = gBrowser.selectedTab;
    EventUtils.synthesizeKey("x", { isComposing: true, keyCode: 229 });
    await flushKeys(browser);
    is(gBrowser.selectedTab, tab, "A key of an input method is no command");
    ok(!tab.closing, "The tab stays open");
  });
});
