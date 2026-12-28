/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { PlacesTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/PlacesTestUtils.sys.mjs"
);
const { PromptTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/PromptTestUtils.sys.mjs"
);
const { SearchService } = ChromeUtils.importESModule(
  "moz-src:///toolkit/components/search/SearchService.sys.mjs"
);
const { UrlbarTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/UrlbarTestUtils.sys.mjs"
);

UrlbarTestUtils.init(this);

registerCleanupFunction(async () => {
  Surfingkeys.setConfig(null);
  await PlacesUtils.history.clear();
});

// Its content script would replace the configuration.
add_setup(disableAddon);

add_task(async function test_added_engine() {
  Surfingkeys.setConfig({
    remaps: { ",s": ":searchWith:ex" },
    engines: { ex: { name: "Example", url: "https://example.com/?q={0}&a=b" } },
  });
  await withFocusedTab("about:license", async browser => {
    let accepted = PromptTestUtils.handleNextPrompt(
      browser,
      { modalType: Services.prompt.MODAL_TYPE_TAB },
      { buttonNumClick: 0 }
    );
    type(",s");
    await accepted;
    await TestUtils.waitForCondition(() => gURLBar.searchMode?.engineName);
    is(gURLBar.searchMode.engineName, "Example", "The user's alias works");
    let loaded = BrowserTestUtils.browserLoaded(browser);
    EventUtils.sendString("two words");
    EventUtils.synthesizeKey("KEY_Enter");
    await loaded;
    is(
      browser.currentURI.spec,
      "https://example.com/?q=two+words&a=b",
      "It searches there"
    );
  });
  await SearchService.removeEngine(SearchService.getEngineByName("Example"));
  Surfingkeys.setConfig(null);
});

add_task(async function test_result_keys() {
  Surfingkeys.setConfig({
    escapeKeys: ["<Esc>", "<Ctrl-[>"],
    urlbarKeys: { "<Ctrl-j>": "<Tab>", "<Ctrl-k>": "<Shift-Tab>" },
  });
  await PlacesTestUtils.addVisits([
    "https://example.com/visited-1",
    "https://example.com/visited-2",
  ]);
  await withFocusedTab("about:license", async browser => {
    await UrlbarTestUtils.promiseAutocompleteResultPopup({
      window,
      value: "visited",
    });
    let first = UrlbarTestUtils.getSelectedRowIndex(window);
    EventUtils.synthesizeKey("j", { ctrlKey: true });
    is(UrlbarTestUtils.getSelectedRowIndex(window), first + 1, "Next result");
    EventUtils.synthesizeKey("k", { ctrlKey: true });
    is(UrlbarTestUtils.getSelectedRowIndex(window), first, "Previous result");
    EventUtils.synthesizeKey("[", { ctrlKey: true });
    is(document.activeElement, browser, "The escape key leaves the URL bar");
    is(gURLBar.view.isOpen, false, "It closes the results");
  });
  Surfingkeys.setConfig(null);
});
