/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

requestLongerTimeout(4);
clearToolboxPrefsAfter();

const LIST = `[...document.querySelectorAll("#list > *")].map(e => e.id)`;
const IDS = ["first", "second", "third"];

const markupOf = toolbox => toolbox.getPanel("inspector").markup;

const focused = toolbox => markupOf(toolbox).doc.activeElement;

const isEditingText = toolbox =>
  ["input", "textarea"].includes(focused(toolbox)?.localName);

// Replaces what the open inline editor holds.
async function fill(toolbox, value) {
  await waitFor(() => isEditingText(toolbox), "An editor is open");
  focused(toolbox).select();
  typeInToolbox(value);
  typeInToolbox(["KEY_Enter"]);
}

async function leaveEditor(toolbox) {
  await waitForFocus(toolbox);
  for (let i = 0; i < 3 && isEditingText(toolbox); i++) {
    typeInToolbox(["KEY_Escape"]);
  }
  await waitFor(() => !isEditingText(toolbox), "The editor is closed");
}

async function leaveHTMLEditor(toolbox) {
  let markup = markupOf(toolbox);
  await waitFor(() => markup.htmlEditor?.isVisible, "The HTML editor is open");
  await waitFor(
    () => focused(toolbox).classList.contains("cm-content"),
    "The HTML editor has the focus"
  );
  typeInToolbox(["KEY_Escape"]);
  await waitFor(() => !markup.htmlEditor.isVisible, "Escape closes it");
}

async function keysWork(toolbox) {
  await selectNode(toolbox, "#title");
  await press(toolbox, ["j"], "list");
}

add_task(async function test_attributes() {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#first");
    typeInToolbox("i");
    await waitFor(
      () => focused(toolbox)?.closest(".editor"),
      "i focuses the attributes"
    );
    typeInToolbox(["KEY_Escape"]);
    await keysWork(toolbox);

    await selectNode(toolbox, "#first");
    typeInToolbox("a");
    await fill(toolbox, `data-x="1"`);
    await waitForPage(browser, `first.dataset.x`, "1", "a adds an attribute");
    await leaveEditor(toolbox);
    await keysWork(toolbox);

    await selectNode(toolbox, "#first");
    typeInToolbox("ck");
    await fill(toolbox, `class="other"`);
    await waitForPage(browser, `first.className`, "other", "ck edits class");
    await leaveEditor(toolbox);

    await selectNode(toolbox, "#first");
    typeInToolbox("cs");
    await waitFor(() => isEditingText(toolbox), "cs opens an editor");
    is(focused(toolbox).value, `style=""`, "With a new style");
    typeInToolbox("order: 2");
    typeInToolbox(["KEY_Enter"]);
    await waitForPage(
      browser,
      `first.getAttribute("style")`,
      "order: 2",
      "cs adds a style"
    );
    await leaveEditor(toolbox);

    await selectNode(toolbox, "#first");
    typeInToolbox("ci");
    await fill(toolbox, `id="renamed"`);
    await waitForPage(
      browser,
      `!!document.getElementById("renamed")`,
      true,
      "ci edits the id"
    );
    await leaveEditor(toolbox);
    await keysWork(toolbox);
  });
});

add_task(async function test_add_and_edit() {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#third");
    typeInToolbox("A");
    await waitForPage(
      browser,
      `third.lastElementChild?.localName`,
      "div",
      "A adds a child"
    );

    await selectNode(toolbox, "#third");
    typeInToolbox("cc");
    await leaveHTMLEditor(toolbox);
    await keysWork(toolbox);

    await selectNode(toolbox, "#label");
    typeInToolbox("ct");
    await fill(toolbox, "em");
    await waitForPage(
      browser,
      `document.getElementById("label").localName`,
      "em",
      "ct edits the tag"
    );
    await leaveEditor(toolbox);
    await keysWork(toolbox);

    await selectNode(toolbox, "#second");
    typeInToolbox("o");
    await waitForPage(
      browser,
      `second.nextElementSibling.localName`,
      "div",
      "o inserts after"
    );
    await leaveHTMLEditor(toolbox);
    await keysWork(toolbox);

    await selectNode(toolbox, "#second");
    typeInToolbox("O");
    await waitForPage(
      browser,
      `second.previousElementSibling.localName`,
      "div",
      "O inserts before"
    );
    await leaveHTMLEditor(toolbox);
    await keysWork(toolbox);
  });
});

add_task(async function test_delete_and_duplicate() {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#first");
    await SimpleTest.promiseClipboardChange(
      text => text.includes(`id="first"`),
      () => typeInToolbox("dd")
    );
    await waitForPage(browser, LIST, ["second", "third"], "dd deletes");
    await waitForNode(toolbox, "second");
    typeInToolbox("u");
    await waitForPage(browser, LIST, IDS, "u restores the order");
    typeInToolbox(["<Ctrl-r>"]);
    await waitForPage(browser, LIST, ["second", "third"], "<Ctrl-r> redoes");
    typeInToolbox("u");
    await waitForPage(browser, LIST, IDS, "u again");

    await selectNode(toolbox, "#first");
    typeInToolbox("D");
    await waitForPage(
      browser,
      LIST,
      ["first", "first", "second", "third"],
      "D duplicates"
    );

    await selectNode(toolbox, "#second");
    typeInToolbox(".");
    await waitForPage(
      browser,
      LIST,
      ["first", "first", "second", "second", "third"],
      ". repeats it"
    );
  });
});

add_task(async function test_paste() {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    const copy = text => SpecialPowers.clipboardCopyString(text);

    await selectNode(toolbox, "#second");
    copy(`<li id="after"></li>`);
    typeInToolbox("p");
    await waitForPage(
      browser,
      `second.nextElementSibling.id`,
      "after",
      "p pastes after"
    );

    await selectNode(toolbox, "#second");
    copy(`<li id="before"></li>`);
    typeInToolbox("P");
    await waitForPage(
      browser,
      `second.previousElementSibling.id`,
      "before",
      "P pastes before"
    );

    await selectNode(toolbox, "#third");
    copy(`<b id="start"></b>`);
    typeInToolbox("[p");
    await waitForPage(
      browser,
      `third.firstChild.id`,
      "start",
      "[p pastes as the first child"
    );

    await selectNode(toolbox, "#third");
    copy(`<b id="end"></b>`);
    typeInToolbox("]p");
    await waitForPage(
      browser,
      `third.lastChild.id`,
      "end",
      "]p pastes as the last child"
    );

    await selectNode(toolbox, "#third");
    copy(`<i id="inside">in</i>`);
    typeInToolbox("cP");
    await waitForPage(
      browser,
      `third.innerHTML`,
      `<i id="inside">in</i>`,
      "cP replaces the inner HTML"
    );

    await selectNode(toolbox, "#third");
    copy(`<li id="replaced">R</li>`);
    typeInToolbox("cp");
    await waitForPage(
      browser,
      `[!!document.getElementById("third"), !!document.getElementById("replaced")]`,
      [false, true],
      "cp replaces the outer HTML"
    );
  });
});

add_task(async function test_move() {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#first");
    typeInToolbox(["<Alt-j>"]);
    await waitForPage(
      browser,
      LIST,
      ["second", "first", "third"],
      "<Alt-j> moves down"
    );
    await waitForNode(toolbox, "first");
    typeInToolbox("u");
    await waitForPage(browser, LIST, IDS, "u restores the order");
    typeInToolbox(["<Ctrl-r>"]);
    await waitForPage(browser, LIST, ["second", "first", "third"], "redo");
    await waitForNode(toolbox, "first");
    typeInToolbox(["<Alt-k>"]);
    await waitForPage(browser, LIST, IDS, "<Alt-k> moves up");

    await selectNode(toolbox, "#third");
    typeInToolbox(">>");
    await waitForPage(
      browser,
      `third.parentNode.id`,
      "second",
      ">> moves into the previous element"
    );
    await waitForNode(toolbox, "third");
    typeInToolbox("<<");
    await waitForPage(browser, LIST, IDS, "<< moves out again");
  });
});

add_task(async function test_copy() {
  await withToolbox(DEVTOOLS_PAGE, async (toolbox, browser) => {
    await SpecialPowers.spawn(browser, [], () => {
      let canvas = content.document.createElement("canvas");
      canvas.id = "canvas";
      canvas.width = canvas.height = 4;
      content.document.body.append(canvas);
    });
    async function copies(selector, keys, check) {
      await selectNode(toolbox, selector);
      await SimpleTest.promiseClipboardChange(
        typeof check == "string" ? check : text => check(text),
        () => typeInToolbox(keys)
      );
      ok(true, `${keys} copies`);
    }
    await waitFor(
      async () =>
        !!(await toolbox
          .getPanel("inspector")
          .walker.querySelector(
            toolbox.getPanel("inspector").walker.rootNode,
            "#canvas"
          )),
      "The canvas is there"
    );
    await copies("#first", "yy", `<li id="first" class="item">First</li>`);
    await copies("#first", "yi", "First");
    await copies("#paragraph", "yt", "Link");
    await copies("#label", "ys", "#label");
    await copies("#label", "yc", t => t.includes("span#label"));
    await copies("#label", "yx", t => t.includes("label"));
    await copies("#first", "ya", "first");
    await copies("#link", "yl", TEST_ROOT + "file_devtools.html?linked");
    await copies("#canvas", "yI", t => t.startsWith("data:image/png"));

    let inspector = toolbox.getPanel("inspector");
    let original = inspector.screenshotNode;
    let shot = null;
    inspector.screenshotNode = () => {
      shot = nameOf(inspector.selection.nodeFront);
    };
    await selectNode(toolbox, "#title");
    typeInToolbox("yg");
    await waitFor(() => shot == "title", "yg takes a screenshot of the node");
    inspector.screenshotNode = original;
  });
});
