/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

ChromeUtils.defineESModuleGetters(this, {
  UrlbarTestUtils: "resource://testing-common/UrlbarTestUtils.sys.mjs",
});
UrlbarTestUtils.init(this);

const TABLE_PAGE = `data:text/html,<meta charset=utf-8>
  <p><a href="https://example.com/a">Link one</a>
  <p><a href="https://example.com/b">Link two</a>
  <table><tr><th>Name<th>Size<tr><td>one<td>10<tr><td>two<td>20</table>
  <div style="height:5000px">`;

add_setup(async function () {
  await disableAddon();
  await SpecialPowers.pushPrefEnv({
    set: [
      ["general.smoothScroll", false],
      ["privacy.userContext.enabled", true],
    ],
  });
});

add_task(async function test_copy() {
  await withFocusedTab(TABLE_PAGE, async browser => {
    type("yma");
    let label = await getHintLabel(browser, 0);
    await SimpleTest.promiseClipboardChange("https://example.com/a", () =>
      type(label)
    );
    label = await getHintLabel(browser, 1);
    await SimpleTest.promiseClipboardChange(
      "https://example.com/a\nhttps://example.com/b",
      () => type(label)
    );
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => !HintSession.get(browser));

    type("yc");
    label = await getHintLabel(browser, 1);
    await SimpleTest.promiseClipboardChange("Size\n10\n20", () => type(label));

    type("ymv");
    label = await getHintLabel(browser, 0);
    await SimpleTest.promiseClipboardChange("Link one", () => type(label));
    EventUtils.synthesizeKey("KEY_Escape");
  });
});

add_task(async function test_repeat() {
  await withFocusedTab(TABLE_PAGE, async browser => {
    type("2j");
    await waitForScrollTop(browser, top => top == 140, "2j scrolls");
    type(".");
    await waitForScrollTop(browser, top => top == 280, ". does it again");
    let count = gBrowser.tabs.length;
    type("yT");
    await TestUtils.waitForCondition(() => gBrowser.tabs.length == count + 1);
    type(".");
    await TestUtils.waitForCondition(() => gBrowser.tabs.length == count + 2);
    ok(true, ". repeats a command of the window");
    type("j");
    await waitForScrollTop(browser, top => top == 350, "j scrolls");
    type(".");
    await waitForScrollTop(browser, top => top == 420, "The last one counts");
    BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
    BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
  });
});

add_task(async function test_container() {
  await withFocusedTab(TABLE_PAGE, async browser => {
    type(";cl");
    await TestUtils.waitForCondition(() => gURLBar.view.isOpen);
    EventUtils.sendString("work");
    await UrlbarTestUtils.promiseSearchComplete(window);
    EventUtils.synthesizeKey("KEY_Enter");
    let label = await getHintLabel(browser, 1);
    let opened = BrowserTestUtils.waitForNewTab(gBrowser);
    type(label);
    let tab = await opened;
    is(tab.userContextId, 2, "The tab is in the container");
    await TestUtils.waitForCondition(
      () => tab.linkedBrowser.currentURI.spec == "https://example.com/b"
    );
    ok(true, "It has the link");
    BrowserTestUtils.removeTab(tab);
  });
});

add_task(async function test_browser_pages() {
  await withFocusedTab("about:license", async () => {
    let tab = gBrowser.selectedTab;
    type("ge");
    await TestUtils.waitForCondition(
      () => gBrowser.currentURI.spec == "about:addons"
    );
    ok(true, "ge opens the add-ons");
    await BrowserTestUtils.switchTab(gBrowser, () =>
      BrowserTestUtils.removeTab(gBrowser.selectedTab)
    );
    is(gBrowser.selectedTab, tab, "The tab before is there again");
  });
});

add_task(async function test_untrusted_messages() {
  await withFocusedTab(TABLE_PAGE, async browser => {
    let count = gBrowser.tabs.length;
    await SpecialPowers.spawn(browser, [], () => {
      let actor = content.windowGlobalChild.getActor("Surfingkeys");
      actor.sendAsyncMessage("OpenLink", { url: "https://example.com/" });
      actor.sendAsyncMessage("PromptKey", { key: "a" });
      actor.sendAsyncMessage("Command", {
        command: "repeat",
        last: { command: "closeTab", count: 1, time: Infinity },
      });
    });
    await SpecialPowers.spawn(browser, [], () => {});
    await TestUtils.waitForTick();
    is(gBrowser.tabs.length, count, "A document can't ask for this by itself");
  });
});

add_task(async function test_escape_used_by_the_page() {
  await withFocusedTab("about:logins", async browser => {
    const isTyping = () =>
      SpecialPowers.spawn(
        browser,
        [],
        () => content.document.activeElement.localName == "login-list"
      );
    await TestUtils.waitForCondition(isTyping, "The filter has the focus");
    await BrowserTestUtils.synthesizeKey("KEY_Escape", {}, browser);
    ok(await isTyping(), "The first Escape is for the page");
    await BrowserTestUtils.synthesizeKey("KEY_Escape", {}, browser);
    ok(!(await isTyping()), "The second one leaves the field");
  });
});
