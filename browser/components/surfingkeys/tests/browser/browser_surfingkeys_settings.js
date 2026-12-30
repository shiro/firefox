/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { MockFilePicker } = SpecialPowers;
const PATH_PREF = "browser.surfingkeys.configFile";
const PANE = "about:preferences#surfingkeys";

let dir;

add_setup(async function () {
  dir = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "surfingkeys");
  registerCleanupFunction(async () => {
    Services.prefs.clearUserPref(PATH_PREF);
    await setAddonStorage({});
    Surfingkeys.setConfig(null);
    await IOUtils.remove(dir, { recursive: true });
  });
});

async function writeSettings(name, text) {
  let path = PathUtils.join(dir, name);
  await IOUtils.writeUTF8(path, text);
  return path;
}

const waitForKey = (key, command) =>
  TestUtils.waitForCondition(
    () => buildKeymap(Surfingkeys.config)[key] == command,
    `${key} stands for ${command}`
  );

async function withPane(task) {
  await BrowserTestUtils.withNewTab(PANE, async browser => {
    let find = async id => {
      let element;
      await TestUtils.waitForCondition(
        () => (element = browser.contentDocument.getElementById(id))
      );
      await element.updateComplete;
      return element;
    };
    await find("surfingkeysURLBar");
    await task(find, browser.contentWindow);
  });
}

// No web page is open, and the user has no key for it.
add_task(async function test_file() {
  let path = await writeSettings("one.js", `api.map("K", "E");`);
  await withPane(async (find, win) => {
    let input = await find("surfingkeysPath");
    ok(
      (await find("surfingkeysReload")).disabled,
      "There is no file to reload"
    );
    ok(BrowserTestUtils.isHidden(await find("surfingkeysError")), "No error");
    input.focus();
    EventUtils.sendString(path, win);
    EventUtils.synthesizeKey("KEY_Tab", {}, win);
    await waitForKey("K", "previousTab");
    is(Services.prefs.getStringPref(PATH_PREF), path, "The path is kept");

    await writeSettings("one.js", `api.map("L", "E");\nthis is wrong(`);
    let error = await find("surfingkeysError");
    (await find("surfingkeysReload")).click();
    await BrowserTestUtils.waitForMutationCondition(
      win.document.body,
      { attributes: true, childList: true, subtree: true },
      () => BrowserTestUtils.isVisible(error)
    );
    ok(error.message.includes("SyntaxError"), "It says what is wrong");
    ok(error.message.includes("(line 2)"), "It says where");
    await waitForKey("K", "previousTab");
    ok(true, "The last good keys still work");

    MockFilePicker.init(window.browsingContext);
    let other = await writeSettings("two.js", `api.map("M", "E");`);
    let file = await IOUtils.getFile(other);
    MockFilePicker.setFiles([file]);
    MockFilePicker.returnValue = MockFilePicker.returnOK;
    (await find("surfingkeysChoose")).click();
    await waitForKey("M", "previousTab");
    MockFilePicker.cleanup();
    is(input.value, other, "The chosen file is shown");
    ok(BrowserTestUtils.isHidden(error), "The error is gone");
  });
});

add_task(async function test_edited_file() {
  let path = await writeSettings("three.js", `api.map("K", "E");`);
  await Surfingkeys.useConfigFile(path);
  await waitForKey("K", "previousTab");
  await writeSettings("three.js", `api.map("O", "E");`);
  await IOUtils.setModificationTime(path, Date.now() + 5000);
  let win = await BrowserTestUtils.openNewBrowserWindow({ url: PANE });
  await SimpleTest.promiseFocus(win);
  await waitForKey("O", "previousTab");
  ok(true, "An edit counts when a window gets the focus");
  await BrowserTestUtils.closeWindow(win);

  await IOUtils.remove(path);
  await Surfingkeys.reloadConfig();
  ok(Surfingkeys.configError.includes("three.js"), "A missing file is named");
  await Surfingkeys.useConfigFile("no path");
  is(Surfingkeys.configError, "no path is not a full path", "A wrong path");
  await Surfingkeys.useConfigFile("");
  is(Surfingkeys.configError, "", "Going without a file is no error");
  await waitForKey("O", undefined);
});

add_task(async function test_buttons_and_switches() {
  await withPane(async find => {
    let opened = BrowserTestUtils.waitForNewTab(gBrowser);
    (await find("surfingkeysEdit")).click();
    let tab = await opened;
    let { spec } = tab.linkedBrowser.currentURI;
    ok(spec.endsWith("pages/options.html"), "A button opens the editor");
    await BrowserTestUtils.switchTab(gBrowser, () =>
      BrowserTestUtils.removeTab(tab)
    );
    (await find("surfingkeysList")).click();
    ok(document.querySelector(".surfingkeys-help"), "Another shows the keys");
    EventUtils.synthesizeKey("KEY_Escape");
    for (let [id, pref] of [
      ["surfingkeysNative", "browser.surfingkeys.enabled"],
      ["surfingkeysURLBar", "browser.surfingkeys.urlbar"],
      ["surfingkeysCompactTree", "browser.surfingkeys.compactTree"],
    ]) {
      (await find(id)).click();
      ok(!Services.prefs.getBoolPref(pref), `${id} switches ${pref} off`);
      (await find(id)).click();
      ok(Services.prefs.getBoolPref(pref), `${id} switches it on`);
    }
  });
});

add_task(async function test_editor_of_the_addon() {
  await withFocusedTab("about:license", async () => {
    let opened = BrowserTestUtils.waitForNewTab(gBrowser, null, true);
    type(";e");
    let tab = await opened;
    await SpecialPowers.spawn(tab.linkedBrowser, [], async () => {
      let { document } = content;
      let get = id => document.getElementById(id);
      await ContentTaskUtils.waitForCondition(() =>
        document.querySelector("#basicMappings kbd")
      );
      get("advancedToggler").click();
      await ContentTaskUtils.waitForCondition(
        () => get("advancedSetting").style.display != "none"
      );
      content.wrappedJSObject.ace
        .edit("mappings")
        .setValue(`api.map("J", "R"); api.unmap(";e");`);
      get("save_button").click();
    });
    await waitForKey("J", "nextTab");
    await waitForKey(";e", undefined);
    ok(true, "What is saved there reaches the other pages at once");
    await BrowserTestUtils.switchTab(gBrowser, () =>
      BrowserTestUtils.removeTab(tab)
    );
  });
});
