/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const DEPTH = 40;
const WIDTH = 400;

requestLongerTimeout(2);
clearToolboxPrefsAfter();

const setCompact = isCompact =>
  SpecialPowers.pushPrefEnv({
    set: [["browser.surfingkeys.compactTree", isCompact]],
  });

const getStart = ({ _selectedContainer }) =>
  _selectedContainer.editor.elt.getClientRects()[0].left;

async function setWidth({ _frame, win }, width) {
  _frame.style.cssText = `flex: none !important; width: ${width}px !important`;
  await TestUtils.waitForCondition(() => win.innerWidth == width);
}

// With a deep node selected, beside one that makes the tree wide.
async function withDeepNode(task) {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    let { markup } = toolbox.getPanel("inspector");
    await setWidth(markup, WIDTH);
    await selectNode(toolbox, "#list");
    let nodes = `<b id="x"></b><b id="y"></b><b id="${"z".repeat(90)}"></b>`;
    SpecialPowers.clipboardCopyString(
      `<li>${"<div>".repeat(DEPTH)}${nodes}${"</div>".repeat(DEPTH)}</li>`
    );
    typeInToolbox("]p");
    await waitForPage(browser, `!!window.y`, true, "]p adds the nodes");
    await waitForNode(toolbox, "list");
    await selectNode(toolbox, "#y");
    await task(toolbox, markup);
  });
}

add_task(async function test_sideways() {
  await setCompact(false);
  await withDeepNode(async (toolbox, markup) => {
    let { win } = markup;
    let waitForStart = message =>
      waitFor(() => {
        let start = getStart(markup);
        return start >= 0 && start < (WIDTH * 2) / 3;
      }, `${message}: the text starts in view`);
    await waitForStart("A deep node");
    let { scrollX } = win;
    Assert.greater(scrollX, 0, "The tree is scrolled to the right");

    for (let [keys, name] of [
      ["k", "x"],
      ["dd", "y"],
      ["u", "x"],
      ["j", "y"],
    ]) {
      await press(toolbox, keys, name);
    }
    typeInToolbox("zz");
    is(win.scrollX, scrollX, "Nothing scrolls sideways without need");

    await press(toolbox, "gb", "body");
    await waitForStart("A shallow node");
    is(win.scrollX, 0, "The tree is scrolled back");
    win.scrollTo({ left: win.scrollMaxX });
    await press(toolbox, "j", "title");
    await waitForStart("After a scroll to the right");
    await press(toolbox, "2B", "y");
    await waitForStart("Back at the deep node");
  });
});

add_task(async function test_sideways_keys() {
  await setCompact(false);
  await withDeepNode(async (toolbox, markup) => {
    let { win } = markup;
    let check = (keys, expected, message) => {
      let before = win.scrollX;
      typeInToolbox(keys);
      is(Math.round(win.scrollX - before), expected, `${keys} ${message}`);
    };
    await waitFor(() => win.scrollX > 0, "The tree is scrolled");
    let { clientWidth } = markup.doc.documentElement;
    check("zh", -40, "scrolls to the left");
    check("2zl", 80, "scrolls to the right");
    check("zH", -clientWidth / 2, "scrolls half a screen to the left");
    check("zL", clientWidth / 2, "scrolls half a screen to the right");
    typeInToolbox("zs");
    let start = getStart(markup);
    typeInToolbox("ze");
    Assert.greater(getStart(markup), start, "ze moves the node to the right");
    typeInToolbox("zs");
    is(getStart(markup), start, "zs moves it to the left");
  });
});

add_task(async function test_compact() {
  await setCompact(true);
  await withDeepNode(async (toolbox, markup) => {
    let { win } = markup;
    let getWidth = () => markup.doc.documentElement.scrollWidth;
    let compact = getWidth();
    await setCompact(false);
    await waitFor(
      () => getWidth() > 2 * compact,
      "The tree is wide without it"
    );
    await setCompact(true);
    await waitFor(() => getWidth() == compact, "The tree is narrow with it");
    let { width } = markup._selectedContainer.tagLine.getBoundingClientRect();
    Assert.greater(width, 199, "Text keeps some width");

    let getIndent = () => {
      let { elt } = markup._selectedContainer;
      return win.getComputedStyle(elt).paddingLeft;
    };
    is(getIndent(), "10005px", "The indent is small");
    await setWidth(markup, 701);
    is(getIndent(), "10011px", "A wide view keeps that of DevTools");
  });
});
