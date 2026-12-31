/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const TEXT_PAGE = TEST_ROOT + "file_notices.html";

const getNotices = (win = window) =>
  Array.from(win.document.querySelectorAll(".surfingkeys-notice"));

async function waitForNotice(text, message, win) {
  await TestUtils.waitForCondition(() => getNotices(win).length, message);
  let [notice] = getNotices(win);
  is(notice.textContent, text, message);
  return notice;
}

async function waitForNone(win) {
  await TestUtils.waitForCondition(
    () => !getNotices(win).length,
    "The notice goes away"
  );
}

async function checkIsAbove(browser, notice, selector) {
  let [left, top, right] = await SpecialPowers.spawn(
    browser,
    [selector],
    query => {
      let rect = content.document.querySelector(query).getBoundingClientRect();
      return [rect.left, rect.top, rect.right];
    }
  );
  let area = browser.getBoundingClientRect();
  let bottom = parseFloat(notice.style.top) + notice.offsetHeight;
  let start = parseFloat(notice.style.left);
  Assert.lessOrEqual(bottom, area.top + top, "The notice is above the text");
  Assert.greater(bottom, area.top + top - 40, "It is near the text");
  ok(
    start < area.left + right && start + notice.offsetWidth > area.left + left,
    "It is over the text"
  );
}

async function checkCopying(browser) {
  await SpecialPowers.spawn(browser, [], () => {
    let { document } = content;
    document.keys = [];
    content.addEventListener("keyup", ({ key }) => document.keys.push(key));
    let node = document.getElementById("text").firstChild;
    content.getSelection().setPosition(node, 6);
  });
  type("V");
  await TestUtils.waitForCondition(
    () =>
      browser.browsingContext.currentWindowGlobal.getActor("Surfingkeys")
        .isVisual
  );
  await SimpleTest.promiseClipboardChange("words", () => type("yiw"));
  let notice = await waitForNotice("Copied to clipboard", "yiw says so");
  await checkIsAbove(browser, notice, "#text");
  is(
    getComputedStyle(notice).pointerEvents,
    "none",
    "Clicks go through the notice"
  );
  let animations = notice.getAnimations();
  ok(
    animations.length && animations.every(({ playState }) => playState),
    "It is animated"
  );
  await waitForNone();
  EventUtils.synthesizeKey("KEY_Escape");
  EventUtils.synthesizeKey("KEY_Escape");
  let keys = await SpecialPowers.spawn(
    browser,
    [],
    () => content.document.keys
  );
  ok(!keys.includes("y"), "The page doesn't get the keys of visual mode");

  type("yma");
  let label = await getHintLabel(browser, 0);
  await SimpleTest.promiseClipboardChange("https://example.com/a", () =>
    type(label)
  );
  notice = await waitForNotice("Copied to clipboard", "A hint says so");
  await checkIsAbove(browser, notice, "#link");
  EventUtils.synthesizeKey("KEY_Escape");
  await waitForNone();

  await SimpleTest.promiseClipboardChange(browser.currentURI.spec, () =>
    type("yy")
  );
  notice = await waitForNotice("Copied to clipboard", "yy says so");
  Assert.greater(
    parseFloat(notice.style.top),
    browser.getBoundingClientRect().top,
    "What isn't in the page has its notice at the top"
  );
  await waitForNone();
}

add_task(async function test_theme() {
  await withFocusedTab(TEXT_PAGE, async () => {
    let { style } = document.documentElement;
    style.setProperty("--toolbarbutton-icon-fill-attention", "rgb(1, 2, 3)");
    Surfingkeys.showNoticeInTab(gBrowser.selectedTab, { text: "Some text" });
    let notice = await waitForNotice("Some text", "The notice has the text");
    is(getComputedStyle(notice).color, "rgb(1, 2, 3)", "It has the accent");
    style.removeProperty("--toolbarbutton-icon-fill-attention");
    await waitForNone();
  });
});

add_task(async function test_limits() {
  await withFocusedTab(TEXT_PAGE, async browser => {
    let tab = gBrowser.selectedTab;
    let area = browser.getBoundingClientRect();
    let rect = { x: area.left, y: area.top, width: 10, height: 10 };
    Surfingkeys.showNoticeInTab(tab, { text: "a".repeat(5000), rect });
    let [notice] = getNotices();
    Assert.less(notice.textContent.length, 1000, "A long text is cut");
    Assert.greaterOrEqual(
      parseFloat(notice.style.top),
      area.top,
      "A text of others stays off the toolbars"
    );
    Assert.lessOrEqual(notice.offsetWidth, area.width, "It fits");
    notice.getAnimations().forEach(animation => animation.finish());
    await waitForNone();

    Surfingkeys.showNoticeInTab(tab, { text: "One", rect: { x: "a" } });
    Surfingkeys.showNoticeInTab(tab, { text: " " });
    is(getNotices().length, 1, "Only what has a text is shown");
    await waitForNone();

    for (let i = 0; i < 30; i++) {
      Surfingkeys.showNoticeInTab(tab, { rect: { ...rect, y: 200 + i * 9 } });
    }
    Assert.less(getNotices().length, 10, "There are only a few at a time");
    await waitForNone();

    let other = await BrowserTestUtils.openNewForegroundTab(gBrowser);
    Surfingkeys.showNoticeInTab(tab, { text: "In the background" });
    is(getNotices().length, 0, "Only the selected tab shows any");
    BrowserTestUtils.removeTab(other);
  });
});

add_task(async function test_addon() {
  await withFocusedTab(TEST_ROOT + "file_keys.html", async browser => {
    await waitForClaim(browser);
    EventUtils.synthesizeKey("s", { altKey: true });
    await TestUtils.waitForCondition(() => getNotices().length);
    ok(
      getNotices()[0].textContent.includes("OFF"),
      "What the add-on says is shown in the same way"
    );
    EventUtils.synthesizeKey("s", { altKey: true });
    await TestUtils.waitForCondition(() =>
      getNotices().some(({ textContent }) => textContent.includes("ON"))
    );
    await waitForNone();
  });
  await withFocusedTab(TEXT_PAGE, async browser => {
    await waitForClaim(browser);
    await checkCopying(browser);
  });
});

add_task(async function test_devtools() {
  await withToolbox(DEVTOOLS_PAGE, async toolbox => {
    await selectNode(toolbox, "#first");
    let { topChromeWindow } = toolbox.win.browsingContext;
    typeInToolbox("yy");
    let notice = await waitForNotice(
      "Copied to clipboard",
      "Copying a node says so",
      topChromeWindow
    );
    let { markup, selection } = toolbox.getPanel("inspector");
    let { tagLine } = markup.getContainer(selection.nodeFront);
    let top = tagLine.getBoundingClientRect().top + markup.win.mozInnerScreenY;
    let bottom =
      parseFloat(notice.style.top) +
      notice.offsetHeight +
      topChromeWindow.mozInnerScreenY;
    Assert.lessOrEqual(bottom, top, "The notice is above the node");
    Assert.greater(bottom, top - 40, "It is near the node");
    await waitForNone(topChromeWindow);

    let { nodeFront } = selection;
    typeInToolbox("dd");
    await TestUtils.waitForCondition(() => selection.nodeFront != nodeFront);
    ok(!getNotices(topChromeWindow).length, "Deleting a node doesn't");
  });
});

add_task(async function test_native() {
  await disableAddon();
  await withFocusedTab(TEXT_PAGE, checkCopying);
});
