/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

function dispatchFromPage(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    content.eval(`
      for (let key of ["G", "x", "E", "f", "a"]) {
        for (let target of [document, document.body, window]) {
          target.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
          );
        }
      }
    `);
  });
}

add_task(async function test_synthetic_keys() {
  await disableAddon();
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    let tab = gBrowser.selectedTab;
    await dispatchFromPage(browser);
    await flushKeys(browser);
    is(await getScrollTop(browser), 0, "The page does not scroll");
    is(gBrowser.selectedTab, tab, "The tab stays selected");
    ok(!tab.closing, "The tab stays open");
  });
});

// What a compromised content process could send.
add_task(async function test_untrusted_messages() {
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    let tab = gBrowser.selectedTab;
    let send = messages =>
      SpecialPowers.spawn(browser, [messages], list => {
        let actor = content.windowGlobalChild.getActor("Surfingkeys");
        for (let [name, data] of list) {
          actor.sendAsyncMessage(name, data);
        }
      });
    await send([
      ["Command", { command: "closeTab", count: 1 }],
      ["Command", { command: "previousTab", count: 1 }],
      ["Command", { command: "constructor", count: 1 }],
      ["Command", { command: { toString: null }, count: "x" }],
      ["Command", null],
      ["HintKey", { key: 1 }],
      ["HintKey", { key: "a" }],
      ["Unknown", {}],
    ]);
    await flushKeys(browser);
    is(gBrowser.selectedTab, tab, "No tab command runs without a key press");
    ok(!tab.closing, "The tab stays open");
  });
});

add_task(async function test_state_is_hidden_from_page() {
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await SpecialPowers.spawn(browser, [], () => {
      ok(
        !content.eval(
          "Object.getOwnPropertyNames(window).some(name => /surfingkeys/i.test(name))"
        ),
        "The page sees no global of the native layer"
      );
    });
  });
});
