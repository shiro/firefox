/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

ChromeUtils.defineESModuleGetters(this, {
  PromptTestUtils: "resource://testing-common/PromptTestUtils.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
});

const ROOT = "https://example.com/browser/";
const ENGINES = {
  a: { name: "First", url: `${ROOT}?tab=a&q=` },
  b: {
    name: "Second",
    url: `${ROOT}?tab=b&q={0}`,
    suggestUrl: `${ROOT}suggest?q=`,
  },
  c: { name: "Third", url: "https://example.org/find/{0}/all" },
};

let initial, defaultEngine;

// Its content script would replace the configuration.
add_setup(async function () {
  await disableAddon();
  initial = (await SearchService.getEngines()).map(({ name }) => name);
  defaultEngine = await SearchService.getDefault();
  registerCleanupFunction(async () => {
    Surfingkeys.setConfig(null);
    await PlacesUtils.history.clear();
  });
});

async function getNewEngines() {
  let engines = await SearchService.getEngines();
  return engines
    .map(({ name }) => name)
    .filter(name => !initial.includes(name));
}

async function openURLBar(browser, key) {
  browser.focus();
  type(key);
  await TestUtils.waitForCondition(() => gURLBar.focused);
}

const waitForEngine = name =>
  TestUtils.waitForCondition(
    () => gURLBar.searchMode?.engineName == name,
    `The URL bar searches with ${name}`
  );

function answerPrompt(browser, buttonNumClick) {
  let message;
  return PromptTestUtils.waitForPrompt(browser, {
    modalType: Services.prompt.MODAL_TYPE_TAB,
  }).then(async prompt => {
    message = prompt.args.text;
    await PromptTestUtils.handlePrompt(prompt, { buttonNumClick });
    return message;
  });
}

add_task(async function test_all_at_once() {
  Surfingkeys.setConfig({
    remaps: { ",a": ":searchWith:a", ",b": ":searchWith:b" },
    engines: ENGINES,
  });
  await withFocusedTab("about:license", async browser => {
    let answered = answerPrompt(browser, 1);
    type(",a");
    await answered;
    Assert.deepEqual(await getNewEngines(), [], "Nothing is added after a no");

    answered = answerPrompt(browser, 0);
    browser.focus();
    type(",a");
    let message = await answered;
    for (let { name, url, suggestUrl } of Object.values(ENGINES)) {
      ok(message.includes(`${name}: ${url}`), `The question names ${name}`);
      ok(message.includes(suggestUrl ?? ""), "It names the suggestions, too");
    }
    await waitForEngine("First");
    Assert.deepEqual(
      (await getNewEngines()).sort(),
      ["First", "Second", "Third"],
      "All of them are added"
    );
    ok(
      SearchService.getEngineByName("Second").supportsResponseType(
        "application/x-suggestions+json"
      ),
      "Suggestions come from the address in the settings"
    );

    await openURLBar(browser, ",b");
    await waitForEngine("Second");
    let loaded = BrowserTestUtils.browserLoaded(browser);
    EventUtils.sendString("two words");
    EventUtils.synthesizeKey("KEY_Enter");
    await loaded;
    is(
      browser.currentURI.spec,
      `${ROOT}?tab=b&q=two+words`,
      "Two aliases on one site are kept apart"
    );
  });
  is(await SearchService.getDefault(), defaultEngine, "The default stays");
});

add_task(async function test_typed_alias() {
  await withFocusedTab("about:license", async browser => {
    await openURLBar(browser, "go");
    gURLBar.value = "";
    EventUtils.sendString("a cats and dogs");
    await waitForEngine("First");
    await TestUtils.waitForCondition(() => gURLBar.value == "cats and dogs");
    gURLBar.handleRevert();

    // One of the aliases of Surfingkeys itself.
    await openURLBar(browser, "go");
    gURLBar.value = "";
    EventUtils.sendString("g cats");
    await waitForEngine("Google");
    gURLBar.handleRevert();
    browser.focus();

    gURLBar.focus();
    gURLBar.value = "";
    EventUtils.sendString("g cats");
    is(gURLBar.value, "g cats", "They only count after a Surfingkeys key");
    is(gURLBar.searchMode, null, "The URL bar is as usual otherwise");
    gURLBar.handleRevert();

    let engine = SearchService.getEngineByName(initial[0]);
    engine.alias = "c";
    gURLBar.focus();
    gURLBar.value = "";
    EventUtils.sendString("c ");
    await waitForEngine(initial[0]);
    ok(true, "A keyword that is set in Firefox comes first");
    engine.alias = "";
    gURLBar.handleRevert();
    browser.focus();
  });
});

add_task(async function test_selected_text() {
  Surfingkeys.setConfig({
    remaps: {
      sa: ":searchText:a",
      soa: ":searchTextOnSite:a",
      sA: ":editSearchText:a",
    },
    engines: ENGINES,
  });
  await withFocusedTab(`${TEST_ROOT}file_keys.html`, async browser => {
    let tab = gBrowser.selectedTab;
    let checkResults = async (keys, query) => {
      let opened = BrowserTestUtils.waitForNewTab(gBrowser, null, true);
      type(keys);
      let results = await opened;
      is(
        results.linkedBrowser.currentURI.spec,
        `${ROOT}?tab=a&q=${query}`,
        `${keys} searches for the text`
      );
      await BrowserTestUtils.switchTab(gBrowser, tab);
      BrowserTestUtils.removeTab(results);
      browser.focus();
    };
    await SimpleTest.promiseClipboardChange("copied", () =>
      SpecialPowers.clipboardCopyString("copied")
    );
    await checkResults("sa", "copied");
    await SpecialPowers.spawn(browser, [], () => {
      content.document.body.prepend("chosen words");
      let node = content.document.body.firstChild;
      content.getSelection().setBaseAndExtent(node, 0, node, node.length);
    });
    await checkResults("sa", "chosen+words");
    await checkResults("soa", "site%3Aexample.com+chosen+words");
    type("sA");
    await waitForEngine("First");
    await TestUtils.waitForCondition(() => gURLBar.value == "chosen words");
    ok(true, "sA opens the URL bar with the text");
    closeTabsAfter(tab);

    let { open } = SelectTranslationsPanel;
    let { promise, resolve } = Promise.withResolvers();
    SelectTranslationsPanel.open = async (...args) => resolve(args[3]);
    browser.focus();
    type(";t");
    is(await promise, "chosen words", ";t gives the text to the translation");
    SelectTranslationsPanel.open = open;
  });
});

add_task(async function test_changes() {
  let added = { d: { name: "Fourth", url: `${ROOT}?tab=d&q=` } };
  Surfingkeys.setConfig({
    remaps: { ",d": ":searchWith:d" },
    engines: { a: ENGINES.a, ...added },
  });
  await TestUtils.waitForCondition(
    async () => (await getNewEngines()).join() == "First",
    "Engines that the settings no longer have are removed"
  );
  await withFocusedTab("about:license", async browser => {
    let answered = answerPrompt(browser, 0);
    type(",d");
    let message = await answered;
    ok(message.includes("Fourth: "), "The question names the new engine");
    ok(!message.includes("First: "), "It doesn't name the one that is there");
    await waitForEngine("Fourth");
    gURLBar.handleRevert();
    browser.focus();
  });
  let own = await SearchService.addUserEngine({
    name: "Added by the user",
    url: `${ROOT}?own={searchTerms}`,
  });
  Surfingkeys.setConfig(null);
  await TestUtils.waitForCondition(
    async () => (await getNewEngines()).join() == own.name,
    "Only what was added for the settings is removed"
  );
  await SearchService.removeEngine(own);
});
