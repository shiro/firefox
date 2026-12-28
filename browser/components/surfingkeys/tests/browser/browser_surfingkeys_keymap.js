/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const CONFIG_PREF = "browser.surfingkeys.config";

registerCleanupFunction(() => Surfingkeys.setConfig(null));

add_setup(async function () {
  await disableAddon();
  await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
});

add_task(async function test_remap() {
  Surfingkeys.setConfig({
    remaps: { J: "j", j: null, "<Ctrl-y>": "G", ",t": ":scrollTop" },
    options: { scrollStepSize: 30 },
  });
  await withFocusedTab("about:license", async browser => {
    type("j");
    is(await getScrollTop(browser), 0, "The default key is gone");
    type("J");
    await waitForScrollTop(browser, y => y == 30, "The new key works");
    EventUtils.synthesizeKey("y", { ctrlKey: true });
    await waitForScrollTop(browser, y => y > 70, "Modifiers work");
    type(",t");
    await waitForScrollTop(browser, y => y == 0, "Command names work");
  });
  let cached = JSON.parse(Services.prefs.getStringPref(CONFIG_PREF));
  is(cached.remaps.J, "j", "The mapping is cached for the next startup");
});

add_task(async function test_site_rules() {
  Surfingkeys.setConfig({
    sites: [
      { pattern: "^about:license", flags: "", keys: "J", source: "j" },
      { pattern: "^ABOUT:support", flags: "i", only: ["G"] },
    ],
  });
  await withFocusedTab("about:license", async browser => {
    type("J");
    await waitForScrollTop(browser, y => y == 70, "A site can add a key");
  });
  await withFocusedTab("about:support", async browser => {
    type("j");
    is(await getScrollTop(browser), 0, "A site can drop keys");
    type("G");
    await waitForScrollTop(browser, y => y > 0, "Except for some");
  });
});

add_task(async function test_escape_and_hint_characters() {
  Surfingkeys.setConfig({
    escapeKeys: ["<Ctrl-[>"],
    options: { hintCharacters: "1234567890" },
  });
  await withFocusedTab(HINTS_PAGE, async browser => {
    type("f");
    let label = await getHintLabel(browser, 0);
    ok(/^[0-9]+$/.test(label), `The label ${label} uses the set characters`);
    EventUtils.synthesizeKey("[", { ctrlKey: true });
    await TestUtils.waitForCondition(() => !HintSession.get(browser));
    ok(true, "The other escape key hides the hints");
  });
});

add_task(function test_invalid() {
  Surfingkeys.setConfig(null);
  ok(!Services.prefs.prefHasUserValue(CONFIG_PREF), "Defaults are not stored");
  let tooMany = Array.from({ length: 5000 }, (_, i) => [`${i}`, "r"]);
  for (let config of [
    "x",
    { remaps: "x", sites: "x", escapeKeys: {}, options: "x" },
    { remaps: Object.fromEntries(tooMany) },
    { sites: [null, { pattern: "(", flags: "", keys: "a", source: "r" }] },
    { options: { scrollStepSize: "x", hintCharacters: "a" } },
  ]) {
    Surfingkeys.setConfig(config);
    ok(
      !Services.prefs.prefHasUserValue(CONFIG_PREF),
      "Unusable settings are ignored"
    );
  }
  Surfingkeys.setConfig({
    remaps: {
      a: "r",
      ",b": ":eval",
      o1: ":searchWith:a b",
      c: ":toString",
      ["e".repeat(100)]: "r",
    },
  });
  Assert.deepEqual(
    buildKeymap(Surfingkeys.config),
    { ...DEFAULT_KEYMAP, a: "reload", "<Esc>": "escape" },
    "Only built-in commands can be mapped"
  );
});
