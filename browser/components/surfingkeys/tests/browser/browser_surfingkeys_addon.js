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
