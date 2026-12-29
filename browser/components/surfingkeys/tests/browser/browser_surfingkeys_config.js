/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const CONFIG_FILE_PREF = "browser.surfingkeys.configFile";

const CONFIG = `
api.map("J", "j");
api.unmap("x");
api.map(",n", "R");
api.map("<Ctrl-y>", "G");
api.mapkey("P", "Code of the user", () => { document.title = "ran"; });
api.mapkey(",p", "Previous tab", api.nativeCommand("previousTab"));
api.map(",l", "G", /^about:license/);
api.unmap("yy", /example\\.org/);
api.map("<Ctrl-[>", "<Esc>");
api.cmap("<Ctrl-j>", "<Tab>");
api.addSearchAlias("q", "Example", "https://example.com/?q=");
api.map(",o", "oq");
api.aceVimMap("jj", "<Esc>", "insert");
api.Hints.setCharacters("1234567890");
settings.scrollStepSize = 30;
`;

let dir, file;

add_setup(async function () {
  dir = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "surfingkeys");
  file = PathUtils.join(dir, "surfingkeys config.js");
  await IOUtils.writeUTF8(file, CONFIG);
  registerCleanupFunction(async () => {
    Services.prefs.clearUserPref(CONFIG_FILE_PREF);
    await setAddonStorage({});
    Surfingkeys.setConfig(null);
    await IOUtils.remove(dir, { recursive: true });
  });
  await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
});

const getKeymap = url => buildKeymap(Surfingkeys.config, url);

add_task(async function test_file_from_pref() {
  Services.prefs.setStringPref(CONFIG_FILE_PREF, file);
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    await TestUtils.waitForCondition(() => getKeymap().J);
    let keymap = getKeymap();
    is(keymap.J, "scrollDown", "map");
    is(keymap.j, "scrollDown", "map keeps the original key");
    is(keymap[",n"], "nextTab", "map with several keys");
    is(keymap["<Ctrl-y>"], "scrollBottom", "map with a modifier");
    ok(!("x" in keymap), "unmap");
    ok(!("P" in keymap), "mapkey with code of the user replaces a command");
    is(keymap[",p"], "previousTab", "mapkey with a native command");
    is(keymap[",l"], undefined, "A mapping for other sites");
    is(getKeymap("about:license")[",l"], "scrollBottom", "The site has it");
    is(keymap.yy, "copyURL", "An unmap for other sites");
    is(getKeymap("https://example.org/").yy, undefined, "The site lacks it");
    is(keymap.oq, "searchWithInNewTab:q", "The key of a search alias");
    is(keymap[",o"], "searchWithInNewTab:q", "map from that key");
    is(keymap.sq, "searchText:q", "The key for selected text");
    is(keymap.soq, "searchTextOnSite:q", "The key for this site only");
    let { engines, escapeKeys, options, urlbarKeys, vimMap } =
      Surfingkeys.config;
    Assert.deepEqual(
      engines,
      { q: { name: "Example", url: "https://example.com/?q=" } },
      "addSearchAlias"
    );
    is(urlbarKeys["<Ctrl-j>"], "<Tab>", "cmap");
    Assert.deepEqual(vimMap, [["jj", "<Esc>", "insert"]], "aceVimMap");
    ok(escapeKeys.includes("<Ctrl-[>"), "Another key for Escape");
    is(options.hintCharacters, "1234567890", "Hint characters");
    is(options.scrollStepSize, 30, "Scroll step");

    type("P");
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(() => content.document.title == "ran")
    );
    ok(true, "Code of the user runs in the page's content script");

    let first = gBrowser.tabs[0];
    type(",p");
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == first);
    ok(true, "A mapkey can run a native command on a web page");
  });
  await withFocusedTab("about:license", async browser => {
    type("J");
    await waitForScrollTop(
      browser,
      y => y == 30,
      "The key works on about: pages"
    );
    type(",l");
    await waitForScrollTop(
      browser,
      y => y > 100,
      "So does the one for the site"
    );
  });
  await withFocusedTab("about:blank", async () => {
    let next = BrowserTestUtils.addTab(gBrowser, SYNTHETIC_PAGE);
    type(",n");
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == next);
    ok(true, "The keys of the user work in a blank tab");
    BrowserTestUtils.removeTab(next);
  });
});

add_task(async function test_edited_and_missing_file() {
  await IOUtils.writeUTF8(file, `api.map("K", "j");`);
  await withFocusedTab(SYNTHETIC_PAGE, async () => {
    await TestUtils.waitForCondition(() => getKeymap().K);
    is(
      getKeymap().K,
      "scrollDown",
      "The next page load applies an edited file"
    );
    ok(!getKeymap().J, "Its old mappings are gone");
  });
  await IOUtils.remove(file);
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    ok(true, "Pages work without the file");
  });
  await IOUtils.writeUTF8(file, CONFIG);
});

add_task(async function test_no_other_file() {
  let other = PathUtils.toFileURI(PathUtils.join(dir, "other.txt"));
  await IOUtils.writeUTF8(PathUtils.join(dir, "other.txt"), "secret");
  await Assert.rejects(
    Surfingkeys.readConfigFile(other),
    /is not the settings file/,
    "The add-on can't read other files"
  );
});

add_task(async function test_options_page() {
  Services.prefs.clearUserPref(CONFIG_FILE_PREF);
  await setAddonStorage({});
  Surfingkeys.setConfig(null);
  let { extension } = WebExtensionPolicy.getByID(ADDON_ID);
  let options = extension.baseURI.resolve("pages/options.html");
  await BrowserTestUtils.withNewTab(options, async browser => {
    await SpecialPowers.spawn(browser, [file], async path => {
      let input = content.document.getElementById("localPath");
      await ContentTaskUtils.waitForCondition(
        () => content.document.getElementById("save_button").onclick
      );
      input.value = path;
      content.document.getElementById("save_button").click();
    });
    await TestUtils.waitForCondition(() =>
      Services.prefs.prefHasUserValue(CONFIG_FILE_PREF)
    );
    is(
      Services.prefs.getStringPref(CONFIG_FILE_PREF),
      file,
      "Settings page: load settings from a path"
    );
    await SpecialPowers.spawn(browser, [], () =>
      ContentTaskUtils.waitForCondition(() =>
        content.document
          .getElementById("mappings")
          ?.textContent.includes("previousTab")
      )
    );
    ok(true, "The editor shows the file");
  });
  await withFocusedTab(SYNTHETIC_PAGE, async () => {
    await TestUtils.waitForCondition(() => getKeymap().J);
    ok(true, "The mappings reach the native layer");
  });
});
