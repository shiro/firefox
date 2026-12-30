/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const VISUAL_PAGE = TEST_ROOT + "file_visual.html";

// Where to start, the keys, what comes after the focus of the selection, what is
// selected.
const MOTIONS = [
  ["#text", 3, "w", "sentence, with", ""],
  ["#text", 3, "2e", "e, with", ""],
  ["#text", 3, "2W", "with a", ""],
  ["#text", 10, "gE", "t sentence", ""],
  ["#text", 3, "fs", "sentence, with", ""],
  ["#text", 3, "tw", " with a", ""],
  ["#text", 3, "tw;", " world", ""],
  ["#text", 3, "%", ")", ""],
  ["#text", 3, ")", 'It says "hello', ""],
  ["#text", 3, "}", "?", ""],
  ["#text", 3, "ve", " sentence", "st"],
  ["#text", 10, "vb", "sentence", "sente"],
  ["#text", 10, "veO", "ence, with", "ence"],
  ["#text", 10, "v", "nce, with", "e"],
  ["#code", 3, "jj$", "}", ""],
  ["#code", 3, "$jh", ");", ""],
  ["#code", 3, "Vj", "\n}", "if (a) {\n  call([1, 2]);"],
  ["#code", 3, "gjgj$", "}", ""],
  ["#code", 3, "+", "call(", ""],
  ["#code", 3, "+-", "if (a)", ""],
  ["#code", 3, "2_", "call(", ""],
  ["#code", 0, "4|", "(a) {", ""],
  ["#code", 0, "v}", "\n\nnext", "if (a) {\n  call([1, 2]);\n}"],
  ["#last", 0, "w", "のテ", ""],
  ["#text", 3, "9999999w", "3", ""],
  ["#head", 0, "j", "one", ""],
  ["#head", 0, "jj", "two", ""],
  ["#end", 0, "2k", "Path", ""],
  ["#caption", 0, "j", "in bytes", ""],
];
const OBJECTS = [
  ["#text", 10, "iw", "sentence"],
  ["#text", 10, "aw", " sentence"],
  ["#text", 3, "2aw", "First sentence"],
  ["#text", 10, "aW", "sentence, "],
  ["#text", 3, "is", "First sentence, with a link (in brackets)."],
  ["#text", 3, 'i"', "hello big world"],
  ["#text", 3, "aq", '"hello big world" '],
  ["#text a", 8, "i(", "in brackets"],
  ["#text a", 8, "ab", "(in brackets)"],
  ["#text a", 8, "it", "link (in brackets)"],
  ["#quotes", 0, "iq", "curly one"],
  ["#quotes", 0, "i'", "it isn't so"],
  ["#quotes", 0, "i`", "code"],
  ["#code", 17, "i[", "1, 2"],
  ["#code", 14, "i{", "  call([1, 2]);"],
  ["#code", 0, "ip", "if (a) {\n  call([1, 2]);\n}"],
  ["#last", 5, "iw", "テキスト"],
  // There is nothing between the two.
  ["#empty", 0, "i{", "{"],
  ["#empty", 0, "a{", "{\n\n}"],
];

function start(browser, selector, offset) {
  return SpecialPowers.spawn(browser, [selector, offset], (query, index) => {
    let element = content.document.querySelector(query);
    let node = element.firstChild;
    let start = node.data.length - node.data.trimStart().length;
    content.getSelection().setPosition(node, start + index);
  });
}

// The window has to know that this is visual mode, where "'" doesn't open a mark.
async function typeInVisualMode(browser, keys) {
  type("V");
  await TestUtils.waitForCondition(
    () =>
      browser.browsingContext.currentWindowGlobal.getActor("Surfingkeys")
        .isVisual
  );
  type(keys);
}

async function check(browser, message, after, selected) {
  let focus, selection;
  await TestUtils.waitForCondition(async () => {
    [focus, selection] = await SpecialPowers.spawn(browser, [], () => {
      let { focusNode, focusOffset } = content.getSelection();
      return [
        focusNode?.data?.slice(focusOffset) ?? "",
        content.getSelection().toString(),
      ];
    });
    return focus?.startsWith(after) && selection == selected;
  }, message).catch(() => {});
  Assert.deepEqual(
    [focus?.slice(0, after.length), selection],
    [after, selected],
    message
  );
}

function leave() {
  for (let i = 0; i < 3; i++) {
    EventUtils.synthesizeKey("KEY_Escape");
  }
}

async function checkKeys(browser) {
  for (let [selector, offset, keys, after, selected] of MOTIONS) {
    await start(browser, selector, offset);
    await typeInVisualMode(browser, keys);
    await check(browser, `${keys} in ${selector}`, after, selected);
    leave();
  }
  for (let [selector, offset, keys, selected] of OBJECTS) {
    await start(browser, selector, offset);
    await typeInVisualMode(browser, "v" + keys);
    await check(browser, `v${keys} in ${selector}`, "", selected);
    leave();
  }
  for (let [keys, copied] of [
    ["yiw", "sentence"],
    ["y2W", "ntence, with "],
    ["vey", "ntence"],
    ["v9999999y", "n"],
  ]) {
    await start(browser, "#text", 8);
    await SimpleTest.promiseClipboardChange(copied, () =>
      typeInVisualMode(browser, keys)
    );
    leave();
  }
  await start(browser, "#text", 8);
  await typeInVisualMode(browser, "viw");
  EventUtils.synthesizeKey("KEY_Escape");
  await check(browser, "Escape keeps the caret", "e, with", "");
  type("gv");
  await check(browser, "gv selects it again", ", with", "sentence");
  leave();
}

// "v" shows labels, but "i" is in none of them.
async function checkStartInside(browser) {
  await start(browser, "#text", 10);
  type("viW");
  await check(browser, "viW selects at the caret", "", "sentence,");
  leave();
  let tabs = gBrowser.tabs.length;
  await SpecialPowers.spawn(browser, [], () =>
    content.getSelection().removeAllRanges()
  );
  type("viW");
  await check(browser, "viW does nothing without a caret", "", "");
  Assert.equal(gBrowser.tabs.length, tabs, "W has not moved the tab");
  leave();
}

async function checkObjectsWithoutUse(browser) {
  let tabs = gBrowser.tabs.length;
  for (let keys of ["ciW", "caw", "cit", "ci'", "c2iW", "c12W"]) {
    type(keys);
  }
  await start(browser, "#text", 3);
  await typeInVisualMode(browser, "ciWw");
  await check(browser, "ciW leaves the caret alone", "sentence", "");
  leave();
  Assert.equal(gBrowser.tabs.length, tabs, "No tab has moved or opened");
  Assert.ok(!gURLBar.view.isOpen, "The URL bar has not opened");
}

add_task(async function test_addon() {
  await withFocusedTab(VISUAL_PAGE, async browser => {
    await waitForClaim(browser);
    await checkKeys(browser);
    await checkObjectsWithoutUse(browser);
    await checkStartInside(browser);
  });
});

add_task(async function test_native() {
  await disableAddon();
  await withFocusedTab(VISUAL_PAGE, async browser => {
    await checkKeys(browser);
    await checkObjectsWithoutUse(browser);
    await checkStartInside(browser);
  });
});
