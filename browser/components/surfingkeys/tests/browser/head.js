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
const DEVTOOLS_PAGE = TEST_ROOT + "file_devtools.html";

ChromeUtils.defineLazyGetter(this, "gDevTools", () => {
  let { require } = ChromeUtils.importESModule(
    "resource://devtools/shared/loader/Loader.sys.mjs"
  );
  return require("devtools/client/framework/devtools").gDevTools;
});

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

const getToolbox = () => gDevTools.getToolboxForTab(gBrowser.selectedTab);

async function openToolbox(keys) {
  let ready = gDevTools.once("toolbox-ready");
  type(keys);
  let toolbox = await ready;
  await TestUtils.waitForCondition(
    () => toolbox.getPanel("inspector")?.markup?._selectedContainer,
    "The Inspector shows the tree"
  );
  await waitForFocus(toolbox);
  return toolbox;
}

async function closeToolbox() {
  let toolbox = getToolbox();
  await toolbox?.commands.client.waitForRequestsToSettle();
  await toolbox?.closeToolbox();
  Services.prefs.clearUserPref("devtools.toolbox.selectedTool");
}

function clearToolboxPrefsAfter() {
  registerCleanupFunction(() => {
    for (let name of ["host", "previousHost", "selectedTool"]) {
      Services.prefs.clearUserPref(`devtools.toolbox.${name}`);
    }
  });
}

// Runs a task with DevTools open on a page.
async function withToolbox(url, task) {
  await withFocusedTab(url, async browser => {
    await waitForClaim(browser);
    let toolbox = await openToolbox(";I");
    try {
      await task(toolbox, browser);
    } finally {
      await closeToolbox();
    }
  });
}

function isFocusIn(toolbox) {
  let context = Services.focus.focusedWindow?.browsingContext;
  while (context && context != toolbox.win.browsingContext) {
    context = context.parent;
  }
  return !!context;
}

function waitForFocus(toolbox) {
  return TestUtils.waitForCondition(
    // A split console that was just closed can still have it for a moment.
    () =>
      isFocusIn(toolbox) &&
      (toolbox.splitConsole ||
        toolbox.currentToolId == "webconsole" ||
        Services.focus.focusedWindow.frameElement?.id !=
          "toolbox-panel-iframe-webconsole"),
    "The focus is in the toolbox"
  );
}

const nameOf = node => node?.id || node?.displayName;

function waitForNode(toolbox, name, message = `${name} is selected`) {
  return TestUtils.waitForCondition(
    () => nameOf(toolbox.selection.nodeFront) == name,
    message
  ).then(() => ok(true, message));
}

// Into the window that has the focus, which the toolbox may be alone in.
// Takes names such as "<Alt-j>", "<Ctrl-r>" and "KEY_Enter" in an array.
function typeInToolbox(keys) {
  for (let key of keys) {
    let [, modifier, name] = /^<(Alt|Ctrl)-(.)>$/.exec(key) ?? [];
    EventUtils.synthesizeKey(
      name ?? key,
      { altKey: modifier == "Alt", ctrlKey: modifier == "Ctrl" },
      Services.focus.focusedWindow
    );
  }
}

async function press(toolbox, keys, name) {
  typeInToolbox(keys);
  await waitForNode(
    toolbox,
    name,
    `${keys.join?.("") ?? keys} selects ${name}`
  );
}

async function selectNode(toolbox, selector) {
  let inspector = toolbox.getPanel("inspector");
  let node = await inspector.walker.querySelector(
    inspector.walker.rootNode,
    selector
  );
  if (inspector.selection.nodeFront == node) {
    return;
  }
  let updated = inspector.once("inspector-updated");
  inspector.selection.setNodeFront(node, { reason: "test" });
  await updated;
}

async function switchTool(toolbox, keys, id) {
  let selected = toolbox.once(`${id}-selected`);
  typeInToolbox(keys);
  await selected;
  is(toolbox.currentToolId, id, `${keys.join("")} switches to ${id}`);
  await waitForFocus(toolbox);
  // The console puts the focus into its input.
  if (id == "webconsole") {
    let { hud } = toolbox.getPanel(id);
    let isInInput = () => hud.jsterm.editor.hasFocus();
    await TestUtils.waitForCondition(isInInput, "The input has the focus");
    typeInToolbox(["KEY_Escape"]);
    await TestUtils.waitForCondition(() => !isInInput(), "Escape leaves it");
  }
}

async function waitFor(check, message) {
  await TestUtils.waitForCondition(check, message);
  ok(true, message);
}

// Waits for a function of the content window to return the expected JSON.
async function waitForPage(browser, script, expected, message) {
  let found;
  await TestUtils.waitForCondition(async () => {
    found = await SpecialPowers.spawn(browser, [script], source =>
      JSON.stringify(content.eval(source))
    );
    return found == JSON.stringify(expected);
  }, message).catch(e => {
    info(`Last value: ${found}`);
    throw e;
  });
  ok(true, message);
}
