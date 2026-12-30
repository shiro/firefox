/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const FIND_PAGE = TEST_ROOT + "file_find.html";
const PDF = TEST_ROOT + "file_find.pdf";

// Where the caret is, and what is selected.
function getState(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    let selection = content.document.getSelection();
    let { focusNode: node, focusOffset: offset } = selection;
    if (!node?.data) {
      return {};
    }
    let range = content.document.createRange();
    range.setStart(node, Math.min(offset, node.length - 1));
    range.setEnd(node, node.length);
    let { top } = range.getBoundingClientRect();
    return {
      caret: node.data.slice(offset),
      selected: selection.toString(),
      isInView: top >= 0 && top < content.innerHeight,
    };
  });
}

async function waitForState(browser, caret, selected, message) {
  let state;
  try {
    await TestUtils.waitForCondition(async () => {
      state = await getState(browser);
      return (
        state.isInView &&
        state.caret.startsWith(caret) &&
        state.selected == selected
      );
    }, message);
  } catch {}
  Assert.deepEqual(
    [state.caret?.slice(0, caret.length), state.selected, state.isInView],
    [caret, selected, true],
    message
  );
}

function getPrompt() {
  return document.querySelector(".surfingkeys-find input");
}

const getStatus = () => XULBrowserWindow.defaultStatus;

function waitForStatus(status) {
  return TestUtils.waitForCondition(
    () => getStatus() == status,
    `The status is "${status}"`
  );
}

async function search(query) {
  // The keys after the first one can come before the prompt has the focus.
  type("/");
  EventUtils.sendString(query);
  await TestUtils.waitForCondition(
    () => getPrompt()?.value == query,
    "The prompt has all keys"
  );
  EventUtils.synthesizeKey("KEY_Enter");
}

// The prompt of the add-on is in a frame of its own.
async function searchWithAddon(query, browser) {
  let isInPage = () =>
    Services.focus.focusedContentBrowsingContext == browser.browsingContext;
  type("/");
  await TestUtils.waitForCondition(() => !isInPage());
  let frame = Services.focus.focusedContentBrowsingContext;
  await SpecialPowers.spawn(frame, [], () =>
    ContentTaskUtils.waitForCondition(
      () => content.document.activeElement?.localName == "input"
    )
  );
  EventUtils.sendString(query);
  EventUtils.synthesizeKey("KEY_Enter");
  await TestUtils.waitForCondition(isInPage);
}

// The same steps on every kind of page, with the same results.
async function checkSearch(browser, doSearch) {
  let check = (caret, selected, message) =>
    waitForState(browser, caret, selected, message);

  await doSearch("alpha", browser);
  await check("alpha words", "", "Enter goes to the first match");
  type("n");
  await check("alpha text", "", "n goes to the next one");
  type("n");
  await check("Alpha on page four", "", "n goes to one far below");
  type("n");
  await check("alpha is on page six", "", "n goes to the last one");
  type("n");
  await check("alpha words", "", "n starts again at the first one");
  type("N");
  await check("alpha is on page six", "", "N goes back to the last one");

  type("l");
  await check("lpha is", "", "l moves the caret to the right");
  type("h");
  await check("alpha is", "", "h moves it to the left");
  type("w");
  await check("is on", "", "w moves it to the next word");
  type("b");
  await check("alpha is", "", "b moves it back");
  type("v");
  type("e");
  await check(" is on", "alpha", "v and e select the match");
  type("l");
  await check("is on", "alpha ", "l makes the selection longer");
  type("h");
  await check(" is on", "alpha", "h makes it shorter");
  type("o");
  await check("alpha is", "alpha", "o goes to the other end");
  type("b");
  await check("last alpha", "last alpha", "b makes it longer there");
  await SimpleTest.promiseClipboardChange("last alpha", () => type("y"));
  EventUtils.synthesizeKey("KEY_Escape");
  await check("last alpha", "", "Escape leaves the selection");
  type("0");
  await check("the last", "", "0 goes to the start of the line");
  type("fx");
  await check("x", "", "f goes to a character");
  type("Fp");
  await check("page six", "", "F goes back to one");
  EventUtils.synthesizeKey("KEY_Escape");

  // Moving the caret scrolls once more with the next frame.
  await waitForFrames(browser);
  // A search starts at the visible part.
  type("gg");
  await TestUtils.waitForCondition(
    () =>
      SpecialPowers.spawn(browser, [], () => {
        let { document } = content;
        let scroller =
          document.getElementById("viewerContainer") ??
          document.scrollingElement;
        return !scroller.scrollTop;
      }),
    "gg goes to the top"
  );
  await doSearch("\\bt\\w+t\\b", browser);
  await check("test file", "", "A regular expression finds a word");
  type("n");
  await check("text at", "", "It also finds another one");
  EventUtils.synthesizeKey("KEY_Escape");
  await doSearch("Alpha", browser);
  await check("Alpha on page four", "", "A capital letter makes case matter");
  EventUtils.synthesizeKey("KEY_Escape");
}

add_setup(() =>
  SpecialPowers.pushPrefEnv({ set: [["general.smoothScroll", false]] })
);

add_task(async function test_addon() {
  await withFocusedTab(FIND_PAGE, async browser => {
    await waitForClaim(browser);
    await checkSearch(browser, searchWithAddon);
  });
});

add_task(async function test_native() {
  await disableAddon();
  await withFocusedTab(FIND_PAGE, browser => checkSearch(browser, search));
});

add_task(async function test_about_page() {
  await withFocusedTab("about:license", async browser => {
    let source = await (await fetch(FIND_PAGE)).text();
    await SpecialPowers.spawn(browser, [source], text => {
      let { body } = new content.DOMParser().parseFromString(text, "text/html");
      content.document.body.replaceWith(body);
      for (let paragraph of body.children) {
        paragraph.style.marginBottom = "400px";
      }
    });
    // Until the new body has been laid out, Firefox drops keys.
    await waitForFrames(browser);
    await checkSearch(browser, search);
  });
});

add_task(async function test_pdf() {
  await withFocusedTab(PDF, async browser => {
    await checkSearch(browser, search);
    await search("end of a line");
    await waitForState(browser, "end of a", "", "A match can go over lines");
    type("G");
    await waitForState(browser, "the last alpha", "", "G goes to the last line");
    type("gg");
    await waitForState(browser, "Page one", "", "gg goes to the start");
    EventUtils.synthesizeKey("KEY_Escape");

    // The pages around the visible one are drawn again.
    await search("alpha");
    await waitForStatus("Visual - Caret   1 / 4");
    let getMarks = () =>
      SpecialPowers.spawn(browser, [], () =>
        Array.from(content.CSS.highlights.get("surfingkeys"), String)
      );
    await SpecialPowers.spawn(browser, [], () => {
      content.wrappedJSObject.PDFViewerApplication.zoomIn();
    });
    await TestUtils.waitForCondition(async () => {
      let marks = await getMarks();
      return marks.length >= 2 && marks.every(mark => /^alpha$/i.test(mark));
    });
    ok(true, "The marks are on the matches after zooming");
  });
});

add_task(async function test_prompt() {
  await withFocusedTab(FIND_PAGE, async browser => {
    type("/");
    await TestUtils.waitForCondition(
      () => document.activeElement == getPrompt()
    );
    EventUtils.sendString("al");
    let status = getPrompt().parentNode.lastChild;
    await TestUtils.waitForCondition(() => status.textContent == "1 / 4");
    EventUtils.sendString("phax");
    await TestUtils.waitForCondition(() => status.textContent == "");
    is(getStatus(), "", "The prompt shows the number of matches itself");
    EventUtils.synthesizeKey("KEY_Escape");
    ok(!getPrompt(), "Escape closes the prompt");
    is(document.activeElement, browser, "The page has the focus again");
    await flushKeys(browser);

    await search("one");
    await waitForStatus("Visual - Caret   1 / 1");
    await search("nothing like this");
    await waitForStatus("Pattern not found: nothing like this");
    type("/");
    await TestUtils.waitForCondition(
      () => document.activeElement == getPrompt()
    );
    EventUtils.synthesizeKey("KEY_ArrowUp");
    is(getPrompt().value, "nothing like this", "Up gets the last search");
    EventUtils.synthesizeKey("KEY_ArrowUp");
    is(getPrompt().value, "one", "Up again gets the one before");
    EventUtils.synthesizeKey("KEY_ArrowDown");
    EventUtils.synthesizeKey("KEY_ArrowDown");
    is(getPrompt().value, "", "Down gets back to what was typed");
    let other = BrowserTestUtils.addTab(gBrowser, "about:blank");
    await BrowserTestUtils.switchTab(gBrowser, other);
    ok(!getPrompt(), "Going to another tab closes the prompt");
    is(getStatus(), "", "The status belongs to the tab");
    BrowserTestUtils.removeTab(other);
  });
});

add_task(async function test_slow_pattern() {
  await withFocusedTab(FIND_PAGE, async browser => {
    await SpecialPowers.spawn(browser, [], () => {
      content.document.body.append("a".repeat(40) + "!");
    });
    type("/");
    EventUtils.sendString("(a+)+$");
    EventUtils.synthesizeKey("KEY_Enter");
    let before = ChromeUtils.now();
    await SpecialPowers.spawn(browser, [], () => {});
    Assert.less(ChromeUtils.now() - before, 1000, "The page still answers");
    await waitForStatus("The search takes too long");
    await search("alpha");
    await waitForStatus("Visual - Caret   1 / 4");
  });
});

add_task(async function test_hints_and_remaps() {
  Surfingkeys.setConfig({
    remaps: { "<Ctrl-v>": ":visualMode" },
    visualRemaps: { a: "w", w: null, X: ":scrollBottom" },
    options: { smartCase: false, caseSensitive: true },
  });
  registerCleanupFunction(() => Surfingkeys.setConfig(null));
  await withFocusedTab(FIND_PAGE, async browser => {
    EventUtils.synthesizeKey("v", { ctrlKey: true });
    type(await getHintLabel(browser, 1));
    await waitForStatus("Visual - Caret");
    await waitForState(browser, "test file", "", "A label starts at a word");
    type("a");
    await waitForState(browser, "file", "", "A key can be remapped");
    type("X");
    await waitForScrollTop(browser, top => top > 1000, "It can run a command");
    EventUtils.synthesizeKey("KEY_Escape");
    await waitForStatus("");
    type("gg");
    await waitForScrollTop(browser, top => top == 0, "Back to normal keys");

    type("zv");
    type(await getHintLabel(browser, 0));
    await waitForState(browser, "", "Page one of the test file", "zv selects");
    EventUtils.synthesizeKey("KEY_Escape");
    EventUtils.synthesizeKey("KEY_Escape");
    await waitForStatus("");
    type("yv");
    let label = await getHintLabel(browser, 1);
    await SimpleTest.promiseClipboardChange("test", () => type(label));

    await search("beta");
    await waitForStatus("Pattern not found: beta");
    await SpecialPowers.spawn(browser, [], () => {
      let [, paragraph] = content.document.querySelectorAll("p");
      content.getSelection().setPosition(paragraph.firstChild, 9);
    });
    type("*");
    await waitForStatus("Visual - Caret   1 / 3");
    type("n");
    await waitForState(browser, "alpha text", "", "* finds the word");
  });
});

add_task(async function test_page_cannot_see_it() {
  await withFocusedTab(FIND_PAGE, async browser => {
    await SpecialPowers.spawn(browser, [], () => {
      content.wrappedJSObject.eval(`
        window.changes = 0;
        new MutationObserver(() => window.changes++).observe(document, {
          attributes: true, childList: true, subtree: true,
        });
      `);
    });
    await search("alpha");
    await waitForStatus("Visual - Caret   1 / 3");
    let result = await SpecialPowers.spawn(browser, [], () =>
      content.wrappedJSObject.eval(
        `[window.changes, CSS.highlights.size, typeof surfingkeysRun].join()`
      )
    );
    is(result, "0,0,undefined", "The document stays as it is");
  });
});
