/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { UrlbarTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/UrlbarTestUtils.sys.mjs"
);

UrlbarTestUtils.init(this);

add_setup(async function () {
  registerCleanupFunction(async () => {
    await setAddonStorage({});
    await PlacesUtils.bookmarks.eraseEverything();
    Surfingkeys.setConfig(null);
  });
});

async function waitForKeys(browser) {
  if (browser.currentURI.schemeIs("https")) {
    await waitForClaim(browser);
  }
}

// What the URL bar lists, once it is open for the text.
async function getItems() {
  await TestUtils.waitForCondition(
    () => gURLBar.focused && gURLBar.searchMode && gURLBar.view.isOpen
  );
  await UrlbarTestUtils.promiseSearchComplete(window);
  let items = [];
  for (let i = 0; i < UrlbarTestUtils.getResultCount(window); i++) {
    let { result } = await UrlbarTestUtils.getDetailsOfResultAt(window, i);
    items.push(result.payload);
  }
  return items;
}

async function search(text) {
  EventUtils.sendString(text);
  return getItems();
}

async function cancel(browser) {
  EventUtils.synthesizeKey("KEY_Escape");
  await TestUtils.waitForCondition(() => document.activeElement == browser);
  ok(!gURLBar.view.isOpen, "Escape closes the list");
}

for (let url of [SYNTHETIC_PAGE, "about:license"]) {
  add_task(async function test_commands() {
    await withFocusedTab(url, async browser => {
      await waitForKeys(browser);
      let tab = gBrowser.selectedTab;
      type(":");
      await getItems();
      let [item] = await search("duplicateTab");
      is(item.title, "Duplicate the tab", "The name of a command finds it");
      is(item.detail, "yt", "Its key is listed");
      EventUtils.synthesizeKey("KEY_Enter");
      await TestUtils.waitForCondition(() => gBrowser.selectedTab != tab);
      ok(true, `Enter runs the first command from ${url}`);
      closeTabsAfter(tab);
    });
  });

  add_task(async function test_cancel_closes_new_tab() {
    await withFocusedTab(url, async browser => {
      await waitForKeys(browser);
      let tab = gBrowser.selectedTab;
      let count = gBrowser.tabs.length;
      for (let keys of ["b", "ox", "og", "t"]) {
        type(keys);
        await TestUtils.waitForCondition(
          () => gURLBar.focused && gBrowser.selectedTab != tab
        );
        EventUtils.synthesizeKey("KEY_Escape");
        await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab);
        is(gBrowser.tabs.length, count, `Nothing is left of ${keys}`);
        await SimpleTest.promiseFocus(browser);
      }
    });
  });
}

add_task(async function test_marks() {
  await SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] });
  await setAddonStorage({
    marks: { w: { url: SYNTHETIC_PAGE, scrollLeft: 0, scrollTop: 0 } },
  });
  await withFocusedTab("about:license", async browser => {
    type("G");
    await waitForScrollTop(browser, y => y > 0, "The page is scrolled");
    let position = await getScrollTop(browser);
    type("ma");
    await TestUtils.waitForCondition(
      async () => (await Surfingkeys.askAddon("getMarks"))?.a
    );
    type("gg");
    await waitForScrollTop(browser, y => y == 0, "The page is scrolled back");
    type("'a");
    await waitForScrollTop(browser, y => y == position, "'a goes to the mark");

    let tab = gBrowser.selectedTab;
    type("om");
    let items = await getItems();
    Assert.deepEqual(
      items.map(({ title }) => title).sort(),
      ["a", "w"],
      "om lists this mark and one that the add-on had"
    );
    await cancel(browser);

    type("'w");
    await TestUtils.waitForCondition(() => gBrowser.selectedTab != tab);
    let web = gBrowser.selectedTab;
    await TestUtils.waitForCondition(
      () =>
        web.linkedBrowser.currentURI.spec == SYNTHETIC_PAGE &&
        !web.hasAttribute("busy"),
      "'w opens the page of the mark"
    );
    await waitForClaim(web.linkedBrowser);
    await SimpleTest.promiseFocus(web.linkedBrowser);
    type("'a");
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab);
    ok(true, "A web page can go to a mark on an about: page");
    BrowserTestUtils.removeTab(web);
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_matching_tabs() {
  let win = await BrowserTestUtils.openNewBrowserWindow();
  let others = ["about:mozilla", "about:logo"].map(url =>
    BrowserTestUtils.addTab(win.gBrowser, url)
  );
  await Promise.all(
    others.map(tab =>
      TestUtils.waitForCondition(() => !tab.hasAttribute("busy"))
    )
  );
  await SimpleTest.promiseFocus(window);
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    let tab = gBrowser.selectedTab;
    let count = gBrowser.tabs.length;
    type(";gt");
    await getItems();
    let items = await search("about:mozilla");
    is(items.length, 1, ";gt searches the tabs of other windows");
    EventUtils.synthesizeKey("KEY_Enter");
    await TestUtils.waitForCondition(() => gBrowser.tabs.length == count + 1);
    is(gBrowser.selectedTab, tab, "The current tab stays selected");
    BrowserTestUtils.addTab(gBrowser, "about:mozilla");
    await TestUtils.waitForCondition(
      () =>
        gBrowser.tabs.at(-1).linkedBrowser.currentURI.spec == "about:mozilla"
    );
    await SimpleTest.promiseFocus(browser);
    type(";x");
    await getItems();
    items = await search("about:mozilla");
    is(items.length, 3, "Two tabs and an entry for both");
    EventUtils.synthesizeKey("KEY_Enter");
    await TestUtils.waitForCondition(() => gBrowser.tabs.length == count);
    ok(true, ";x closes all matching tabs");
  });
  await BrowserTestUtils.closeWindow(win);
});

add_task(async function test_bookmark_folders() {
  let { bookmarks } = PlacesUtils;
  let folder = await bookmarks.insert({
    parentGuid: bookmarks.toolbarGuid,
    type: bookmarks.TYPE_FOLDER,
    title: "Surfing folder",
  });
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    type("ab");
    await getItems();
    await search("surfing");
    EventUtils.synthesizeKey("KEY_Enter");
    let bookmark = await TestUtils.waitForCondition(() =>
      bookmarks.fetch({ url: SYNTHETIC_PAGE })
    );
    is(bookmark.parentGuid, folder.guid, "ab adds to the chosen folder");
  });
  await withFocusedTab("about:license", async browser => {
    type(";b");
    await getItems();
    await search("surfing");
    EventUtils.synthesizeKey("KEY_Enter");
    await TestUtils.waitForCondition(async () => {
      let items = await getItems();
      return items[0]?.title == ".." && items.length == 2;
    });
    let items = await getItems();
    is(items[1].url, SYNTHETIC_PAGE, "A folder lists what is in it");
    await cancel(browser);
  });
});

add_task(async function test_tab_history() {
  await withFocusedTab("about:license", async browser => {
    let loaded = BrowserTestUtils.browserLoaded(
      browser,
      false,
      "about:mozilla"
    );
    BrowserTestUtils.startLoadingURIString(browser, "about:mozilla");
    await loaded;
    await SimpleTest.promiseFocus(browser);
    type("H");
    let items = await getItems();
    is(items.length, 1, "H lists the other page of this tab");
    EventUtils.synthesizeKey("KEY_Enter");
    await TestUtils.waitForCondition(
      () => browser.currentURI.spec == "about:license"
    );
    ok(gBrowser.canGoForward, "Enter goes back to it");
  });
});

add_task(async function test_sessions() {
  await withFocusedTab("about:license", async () => {
    type(":");
    await getItems();
    await search("createSession work");
    EventUtils.synthesizeKey("KEY_Enter");
    await TestUtils.waitForCondition(async () => {
      let sessions = await Surfingkeys.askAddon("getSessions");
      return sessions.some(({ name }) => name == "work");
    });
    ok(true, "A command can take a name");
  });
});

add_task(async function test_text_and_links_from_settings() {
  await setAddonStorage({
    showAdvanced: true,
    snippets: `
      api.mapkey(",e", "Search", () => {
        api.Front.openOmnibar({ type: "SearchEngine", extra: "g", pref: "a text" });
      });
      api.mapkey(",l", "Links", () => {
        api.Front.openOmnibar({ type: "UserURLs", extra: [
          { title: "One", url: "https://example.com/one" },
          { title: "Bad", url: "javascript:alert(1)" },
        ] });
      });
    `,
  });
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    let tab = gBrowser.selectedTab;
    type(",e");
    await TestUtils.waitForCondition(
      () => gURLBar.searchMode?.engineName,
      "The URL bar is in the mode of the engine"
    );
    is(gURLBar.value, "a text", "The URL bar opens with the text");
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab);
    await SimpleTest.promiseFocus(browser);
    type(",l");
    let items = await getItems();
    Assert.deepEqual(
      items.map(({ url }) => url),
      ["https://example.com/one"],
      "It lists the user's own links, except for scripts"
    );
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab);
  });
});

add_task(async function test_help() {
  const getHelp = () => document.querySelector(".surfingkeys-help");
  await withFocusedTab("about:license", async browser => {
    type("?");
    await TestUtils.waitForCondition(getHelp);
    let help = getHelp();
    is(document.activeElement, help, "The help has the focus");
    ok(help.textContent.includes("duplicateTab"), "It lists the commands");
    type("j");
    is(help.scrollTop, 70, "j scrolls it");
    type("x");
    ok(browser.isConnected, "Other keys do nothing");
    EventUtils.synthesizeKey("KEY_Escape");
    ok(!getHelp(), "Escape closes it");
    is(document.activeElement, browser, "The page has the focus again");
    type("?");
    await TestUtils.waitForCondition(getHelp);
    gURLBar.focus();
    ok(!getHelp(), "It closes when the focus goes elsewhere");
  });
});

add_task(async function test_help_of_addon() {
  const getHelp = () => document.querySelector(".surfingkeys-help");
  await setAddonStorage({
    showAdvanced: true,
    snippets: `
      api.map("K", "yt");
      api.mapkey(",z", "Say <b>hello</b>", () => {});
    `,
  });
  registerCleanupFunction(async () => {
    await setAddonStorage({});
    Surfingkeys.setConfig(null);
  });
  await withFocusedTab(SYNTHETIC_PAGE, async browser => {
    await waitForClaim(browser);
    type("?");
    await TestUtils.waitForCondition(getHelp);
    let help = getHelp();
    is(document.activeElement, help, "The help has the focus");
    is(
      browser.browsingContext.children.length,
      0,
      "The add-on shows none of its own"
    );
    let titles = Array.from(help.querySelectorAll("h2"), h2 => h2.textContent);
    for (let title of ["Tabs", "Visual Mode", "Insert Mode"]) {
      ok(titles.includes(title), `It has the group ${title}`);
    }
    let rows = Array.from(help.querySelectorAll("dl > div"), row => ({
      keys: Array.from(row.querySelectorAll("kbd"), kbd => kbd.textContent),
      name: row.querySelector("code")?.textContent,
      text: row.querySelector("dd").textContent,
    }));
    let own = rows.find(({ keys }) => keys.includes(",z"));
    is(own.text, "Say <b>hello</b>", "A key of the user's own, as plain text");
    ok(!own.name, "It has no command");
    let duplicate = rows.find(({ name }) => name == "duplicateTab");
    Assert.deepEqual(
      duplicate.keys.toSorted(),
      ["K", "yt"],
      "A row has all keys of a command"
    );
    type("?");
    ok(!getHelp(), "The same key closes it");
    is(document.activeElement, browser, "The page has the focus again");
  });
});
