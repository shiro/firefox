/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

add_task(async function test_addon_state() {
  let addon = await AddonManager.getAddonByID(ADDON_ID);
  ok(addon.isActive, "The add-on is active");
  ok(addon.isBuiltin && addon.isPrivileged, "It is built in and privileged");
  ok(
    WebExtensionPolicy.getByID(ADDON_ID).privateBrowsingAllowed,
    "It works in private windows"
  );
});

add_task(async function test_one_layer_per_key() {
  await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    let first = gBrowser.tabs[0];
    let tabs = [];
    for (let i = 0; i < 3; i++) {
      tabs.push(
        BrowserTestUtils.addTab(gBrowser, "about:blank", { tabIndex: 1 })
      );
    }
    let count = 0;
    let onSelect = () => count++;
    gBrowser.tabContainer.addEventListener("TabSelect", onSelect);
    type("E");
    await TestUtils.waitForCondition(() => count);
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    await new Promise(resolve => setTimeout(resolve, 500));
    gBrowser.tabContainer.removeEventListener("TabSelect", onSelect);
    is(count, 1, "The key moves the selection once");
    isnot(gBrowser.selectedTab, first, "It moves by one tab");
    tabs.forEach(tab => BrowserTestUtils.removeTab(tab));
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_restricted_site() {
  await SpecialPowers.pushPrefEnv({
    set: [["extensions.webextensions.restrictedDomains", "example.com"]],
  });
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    ok(true, "The add-on runs on restricted sites");
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_remap_sync() {
  await setAddonStorage({ basicMappings: { j: "J", x: "" } });
  registerCleanupFunction(async () => {
    await setAddonStorage({});
    Surfingkeys.setConfig(null);
  });
  await withFocusedTab(SYNTHETIC_PAGE, async () => {
    await TestUtils.waitForCondition(() => buildKeymap(Surfingkeys.config).J);
    let keymap = buildKeymap(Surfingkeys.config);
    is(keymap.J, "scrollDown", "A changed key is changed here too");
    ok(!("x" in keymap), "A removed mapping is removed here too");
    is(keymap.gg, "scrollTop", "Other mappings are kept");
  });
});

add_task(async function test_containers() {
  let { extension } = WebExtensionPolicy.getByID(ADDON_ID);
  ok(
    !extension.hasPermission("contextualIdentities"),
    "The add-on doesn't turn containers on"
  );
  let view = [...extension.views].find(v => v.viewType == "background");
  let get = () =>
    SpecialPowers.spawn(view.xulBrowser, [], async () =>
      JSON.stringify(
        await content.wrappedJSObject.browser.surfingkeysNative.getContainers()
      )
    );
  await SpecialPowers.pushPrefEnv({
    set: [["privacy.userContext.enabled", true]],
  });
  let containers = JSON.parse(await get());
  ok(containers.length, "It lists the containers");
  let { cookieStoreId, name } = containers[0];
  ok(name && cookieStoreId.startsWith("firefox-container-"), cookieStoreId);
  await SpecialPowers.pushPrefEnv({
    set: [["privacy.userContext.enabled", false]],
  });
  is(await get(), "[]", "It lists none if they are off");
});

add_task(async function test_blank_pages() {
  const isClaimed = context =>
    SpecialPowers.spawn(
      context,
      [],
      () => content.windowGlobalChild.getActor("Surfingkeys").isClaimed
    );
  await withFocusedTab("about:blank", async browser => {
    // The add-on would have the older tab by the time it has the newer one.
    let page = BrowserTestUtils.addTab(gBrowser, SYNTHETIC_PAGE);
    await BrowserTestUtils.browserLoaded(page.linkedBrowser);
    await waitForClaim(page.linkedBrowser);
    BrowserTestUtils.removeTab(page);
    ok(!(await isClaimed(browser)), "The add-on isn't in a blank tab");
    let loaded = BrowserTestUtils.browserLoaded(browser, false, SYNTHETIC_PAGE);
    BrowserTestUtils.startLoadingURIString(browser, SYNTHETIC_PAGE);
    await loaded;
    await waitForClaim(browser);
    ok(true, "It has the page that is loaded into the tab");

    await SpecialPowers.spawn(browser, [], () => {
      let frame = content.document.createElement("iframe");
      content.document.body.append(frame);
    });
    await TestUtils.waitForCondition(() => browser.browsingContext.children[0]);
    let [frame] = browser.browsingContext.children;
    // In frames, the add-on starts with the first key.
    await SpecialPowers.spawn(frame, [], () => content.focus());
    EventUtils.synthesizeKey("KEY_Shift");
    await TestUtils.waitForCondition(() => isClaimed(frame), "Blank frame");
    ok(true, "It is in a blank frame of the page");

    let opened = BrowserTestUtils.waitForNewTab(gBrowser, "about:blank");
    await SpecialPowers.spawn(browser, [], () => {
      content.open("about:blank");
    });
    let tab = await opened;
    await TestUtils.waitForCondition(
      () => isClaimed(tab.linkedBrowser),
      "Blank tab of a page"
    );
    ok(true, "It is in a blank tab that belongs to the page");
    BrowserTestUtils.removeTab(tab);
  });
});

add_task(async function test_no_frame_without_use() {
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    // The add-on shows its status after a second.
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    await new Promise(resolve => setTimeout(resolve, 1300));
    is(
      browser.browsingContext.children.length,
      0,
      "A page has no frame of the add-on until there is something to show"
    );
  });
});

add_task(async function test_editable_document() {
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    await SpecialPowers.spawn(browser, [], () => {
      content.document.designMode = "on";
      content.getSelection().collapse(content.document.body, 0);
    });
    type("ijx");
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(() =>
        content.document.body.textContent.includes("jx")
      )
    );
    ok(
      browser.isConnected,
      "After i, keys are typed into an editable document"
    );
  });
});
