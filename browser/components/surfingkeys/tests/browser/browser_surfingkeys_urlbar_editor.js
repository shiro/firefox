/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

async function openEditor(text, ...editKey) {
  gURLBar.focus();
  gURLBar.value = "";
  EventUtils.sendString(text);
  EventUtils.synthesizeKey(...editKey);
  let panel = await TestUtils.waitForCondition(() => {
    let element = document.querySelector(".browser-extension-panel");
    return element?.state == "open" && element;
  });
  await SpecialPowers.spawn(panel.querySelector("browser"), [text], value =>
    ContentTaskUtils.waitForCondition(
      () =>
        content.document.documentElement.dataset.ready &&
        content.wrappedJSObject.ace.edit("editor").getValue() == value
    )
  );
  return panel;
}

async function typeInEditor(panel, keys) {
  for (let key of keys) {
    EventUtils.synthesizeKey(key);
    // The editor handles some keys in a timeout.
    await SpecialPowers.spawn(
      panel.querySelector("browser"),
      [],
      () => new Promise(resolve => content.setTimeout(resolve, 50))
    );
  }
}

async function closeEditor(panel, lastKey) {
  let hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
  EventUtils.synthesizeKey(lastKey);
  await hidden;
  await TestUtils.waitForCondition(() => gURLBar.focused);
}

registerCleanupFunction(async () => {
  await setAddonStorage({});
  Surfingkeys.setConfig(null);
});

add_task(async function test_edit() {
  await withFocusedTab("about:license", async () => {
    let panel = await openEditor("hello big world", "i", { ctrlKey: true });
    await typeInEditor(panel, ["KEY_Escape", "0", "d", "w"]);
    is(panel.state, "open", "Escape is left to the editor");
    await closeEditor(panel, "KEY_Enter");
    is(gURLBar.value, "big world", "The URL bar has the edited text");
    await TestUtils.waitForCondition(() => gURLBar.view.isOpen);
    ok(true, "It shows results for the text");

    panel = await openEditor("keep this", "i", { ctrlKey: true });
    await typeInEditor(panel, ["KEY_Escape", "d", "d", ":", "q"]);
    await closeEditor(panel, "KEY_Enter");
    is(gURLBar.value, "keep this", ":q keeps the old text");
    gURLBar.view.close();
    gURLBar.handleRevert();
  });
});

add_task(async function test_user_keys() {
  await setAddonStorage({
    showAdvanced: true,
    snippets: `
      api.cmap("<Ctrl-e>", "<Ctrl-i>");
      api.aceVimMap("jj", "<Esc>", "insert");
    `,
  });
  await withFocusedTab(SYNTHETIC_PAGE, () =>
    TestUtils.waitForCondition(() => Surfingkeys.config.vimMap.length)
  );
  await withFocusedTab("about:license", async () => {
    let panel = await openEditor("two words", "e", { ctrlKey: true });
    await typeInEditor(panel, ["KEY_Escape", "0", "i", "j", "j", "x"]);
    await closeEditor(panel, "KEY_Enter");
    is(gURLBar.value, "wo words", "The user's Vim mapping works");
    gURLBar.view.close();
    gURLBar.handleRevert();
  });
});

add_task(async function test_untouched_without_editor() {
  await Assert.rejects(
    SpecialPowers.spawn(gBrowser.selectedBrowser, [], () =>
      content.wrappedJSObject.browser.surfingkeysNative.getEditedText()
    ),
    /undefined/,
    "Pages have no access to the API"
  );
  is(Surfingkeys.getEditedText().text, "", "No text is kept after editing");
});
