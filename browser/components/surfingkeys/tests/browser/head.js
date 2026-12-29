/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { ADDON_ID, DEFAULT_KEYMAP, buildKeymap } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/SurfingkeysKeys.sys.mjs"
);
const { HintSession } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/SurfingkeysParent.sys.mjs"
);
const { Surfingkeys } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/Surfingkeys.sys.mjs"
);

const TEST_ROOT = getRootDirectory(gTestPath).replace(
  "chrome://mochitests/content",
  "https://example.com"
);
const HINTS_PAGE = TEST_ROOT + "file_hints.html";
const SYNTHETIC_PAGE = TEST_ROOT + "file_synthetic.html";

/**
 * Leaves web pages to the native layer for the rest of a test file.
 */
async function disableAddon() {
  let addon = await AddonManager.getAddonByID(ADDON_ID);
  await addon.disable({ allowSystemAddons: true });
  registerCleanupFunction(() => addon.enable({ allowSystemAddons: true }));
}

// Replaces the settings that the add-on has stored.
function setAddonStorage(settings) {
  let { extension } = WebExtensionPolicy.getByID(ADDON_ID);
  let view = [...extension.views].find(v => v.viewType == "background");
  return SpecialPowers.spawn(view.xulBrowser, [settings], async data => {
    let { local } = content.wrappedJSObject.browser.storage;
    await local.clear();
    await local.set(Cu.cloneInto(data, content));
  });
}

function waitForFrames(browser) {
  return SpecialPowers.spawn(
    browser,
    [],
    () =>
      new Promise(resolve =>
        content.requestAnimationFrame(() =>
          content.requestAnimationFrame(resolve)
        )
      )
  );
}

async function withFocusedTab(url, task) {
  await BrowserTestUtils.withNewTab(url, async browser => {
    await SimpleTest.promiseFocus(browser);
    is(document.activeElement, browser, "The page has the focus");
    await task(browser);
  });
}

function type(keys) {
  for (let key of keys) {
    EventUtils.synthesizeKey(key);
  }
}

function closeTabsAfter(tab) {
  while (gBrowser.tabs.at(-1) != tab) {
    BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
  }
}

// Resolves once the content process has handled the keys sent so far.
function flushKeys(browser) {
  return SpecialPowers.spawn(browser, [], () => {});
}

function getScrollTop(browser) {
  return SpecialPowers.spawn(
    browser,
    [],
    () => content.document.scrollingElement.scrollTop
  );
}

async function waitForScrollTop(browser, check, message) {
  await TestUtils.waitForCondition(
    async () => check(await getScrollTop(browser)),
    message
  );
  ok(true, message);
}

// Resolves once the add-on's content script handles the keys of a page.
async function waitForClaim(browser) {
  await TestUtils.waitForCondition(async () => {
    try {
      return await SpecialPowers.spawn(
        browser,
        [],
        () => content.windowGlobalChild.getActor("Surfingkeys").isClaimed
      );
    } catch {
      // The page of a new tab has just replaced the blank one.
      return false;
    }
  }, "The add-on has the keys");
}

// Labels are given out from top to bottom.
async function getHintLabel(browser, index) {
  await TestUtils.waitForCondition(() =>
    HintSession.get(browser)?.getLabel(index)
  );
  return HintSession.get(browser).getLabel(index);
}
