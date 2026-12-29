/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

requestLongerTimeout(4);
clearToolboxPrefsAfter();

const RULES_PAGE = TEST_ROOT + "file_devtools_rules.html";

const getView = toolbox =>
  toolbox.getPanel("inspector").getPanel("ruleview").view;

const active = toolbox => getView(toolbox).styleDocument.activeElement;

const isTyping = toolbox =>
  ["input", "textarea"].includes(active(toolbox)?.localName);

// The name of the declaration that has the focus, and which part of it.
function cursor(toolbox) {
  let element = active(toolbox);
  let editor = element?.closest(".ruleview-property")?._textPropertyEditor;
  if (!editor) {
    return "";
  }
  let part = element.closest(".ruleview-propertyvaluecontainer")
    ? "value"
    : "name";
  return `${editor.prop.name} ${part}`;
}

async function move(toolbox, keys, expected) {
  typeInToolbox(keys);
  await waitFor(
    () => cursor(toolbox) == expected,
    `${keys} goes to ${expected}`
  );
}

const style = property => `getComputedStyle(target).${property}`;
const RED = "rgb(255, 0, 0)";
const BLACK = "rgb(0, 0, 0)";

async function escape(toolbox) {
  // The next editor can open a moment after the last one has closed.
  await waitFor(() => {
    if (!isTyping(toolbox)) {
      return true;
    }
    typeInToolbox(["KEY_Escape"]);
    return false;
  }, "Escape leaves the editor");
}

add_task(async function test_three_panes() {
  await withToolbox(RULES_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#target");
    ok(toolbox.getPanel("inspector").isThreePaneModeEnabled, "Three panes");

    typeInToolbox("wr");
    await waitFor(() => cursor(toolbox) == "color name", "wr goes to rules");
    await move(toolbox, "j", "margin name");
    await move(toolbox, "j", "width name");
    await move(toolbox, "k", "margin name");
    await move(toolbox, "l", "margin value");
    await move(toolbox, "h", "margin name");
    await move(toolbox, "G", "caret-color name");
    await move(toolbox, "gg", "color name");
    await move(toolbox, "J", "height name");
    await move(toolbox, "K", "color name");

    typeInToolbox("x");
    await waitForPage(browser, style("color"), BLACK, "x turns it off");
    await waitFor(() => cursor(toolbox) == "color name", "The cursor stays");
    typeInToolbox("x");
    await waitForPage(browser, style("color"), RED, "x turns it on");

    await SimpleTest.promiseClipboardChange("color: red;", () =>
      typeInToolbox("yy")
    );

    await move(toolbox, "j", "margin name");
    let editor = () =>
      active(toolbox).closest(".ruleview-property")._textPropertyEditor;
    let computed = () =>
      editor().element.querySelector(".ruleview-computedlist");
    typeInToolbox("za");
    await waitFor(
      () => computed()?.checkVisibility() && computed().children.length,
      "za shows the longhands"
    );
    typeInToolbox("za");
    await waitFor(() => !computed().checkVisibility(), "za hides them");

    typeInToolbox("i");
    await waitFor(() => isTyping(toolbox), "i edits");
    is(active(toolbox).value, "margin", "The name");
    await escape(toolbox);
    await move(toolbox, "j", "width name");
    await move(toolbox, "l", "width value");
    typeInToolbox("i");
    await waitFor(() => isTyping(toolbox), "i edits the value");
    typeInToolbox("55px");
    typeInToolbox(["KEY_Enter"]);
    await waitForPage(browser, style("width"), "55px", "The value changes");
    await escape(toolbox);

    await move(toolbox, "gg", "color name");
    typeInToolbox("a");
    await waitFor(() => isTyping(toolbox), "a adds a declaration");
    typeInToolbox("opacity");
    typeInToolbox(["KEY_Enter"]);
    typeInToolbox("0.5");
    typeInToolbox(["KEY_Enter"]);
    await waitForPage(browser, style("opacity"), "0.5", "It applies");
    await escape(toolbox);

    await move(toolbox, "gg", "color name");
    typeInToolbox("dd");
    await waitForPage(browser, style("color"), BLACK, "dd deletes");
    await waitFor(() => cursor(toolbox) == "margin name", "On the next one");

    let count = () =>
      getView(toolbox).element.querySelectorAll(".ruleview-rule").length;
    let before = count();
    typeInToolbox("o");
    await waitFor(() => count() == before + 1, "o adds a rule");
    await waitFor(() => isTyping(toolbox), "Its selector is edited");
    await escape(toolbox);

    typeInToolbox("/");
    let { searchField } = getView(toolbox);
    await waitFor(() => active(toolbox) == searchField, "/ focuses filter");
    typeInToolbox("width");
    is(searchField.value, "width", "The letters are typed");
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => active(toolbox) != searchField, "Escape leaves it");
    is(searchField.value, "width", "The text stays");

    typeInToolbox("wt");
    let inspector = toolbox.getPanel("inspector");
    await selectNode(toolbox, "#target");
    let updated = inspector.once("inspector-updated");
    await press(toolbox, "j", "other");
    await updated;
    updated = inspector.once("inspector-updated");
    typeInToolbox("k");
    await waitForNode(toolbox, "target");
    await updated;

    typeInToolbox("wr");
    await waitFor(() => cursor(toolbox), "Back in the rules");
    await move(toolbox, "G", "caret-color name");
    let opened = toolbox.once("styleeditor-selected");
    typeInToolbox("gf");
    await opened;
    ok(true, "gf opens the source of the rule");
  });
});

add_task(async function test_no_declarations() {
  await withToolbox(RULES_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "body");
    typeInToolbox("wr");
    await waitFor(
      () => active(toolbox)?.matches(".ruleview-selectors-container"),
      "wr goes to the element rule"
    );
    typeInToolbox("a");
    await waitFor(() => isTyping(toolbox), "a adds a declaration");
    typeInToolbox("opacity");
    typeInToolbox(["KEY_Enter"]);
    typeInToolbox("0.5");
    typeInToolbox(["KEY_Enter"]);
    await waitForPage(
      browser,
      `document.body.style.opacity`,
      "0.5",
      "It applies"
    );
    await escape(toolbox);
  });
});

// The declarations of #target in the view, in its order.
function declarations(toolbox) {
  let rules = getView(toolbox).element.querySelectorAll(".ruleview-rule");
  let rule = Array.from(rules).find(
    element =>
      element.querySelector(".ruleview-selectors-container").textContent ==
      "#target"
  );
  return Array.from(
    rule?.querySelectorAll(".ruleview-property") ?? [],
    element => element._textPropertyEditor.prop
  )
    .filter(prop => !prop.invisible)
    .map(
      ({ name, value, priority, enabled }) =>
        `${name}: ${value}${priority ? " !" + priority : ""}${enabled ? "" : " off"}`
    );
}

const COLOR = "color: red";
const MARGIN = "margin: 1px !important";
const WIDTH = "width: 100px";
const INITIAL = [COLOR, MARGIN, WIDTH];
const CSS_TEXT = "color: red; margin: 1px !important; width: 100px;";

const sheet = index =>
  `document.styleSheets[0].cssRules[${index}].style.cssText`;

async function waitForRule(toolbox, browser, expected, cssText, message) {
  await waitFor(
    () => JSON.stringify(declarations(toolbox)) == JSON.stringify(expected),
    `${message}: the view`
  );
  await waitForPage(browser, sheet(0), cssText, `${message}: the page`);
}

const isInRules = toolbox => getView(toolbox).element.contains(active(toolbox));

async function inRules(task) {
  await withToolbox(RULES_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#target");
    typeInToolbox("wr");
    await waitFor(() => cursor(toolbox) == "color name", "In the rules");
    await task(toolbox, browser);
  });
}

add_task(async function test_undo() {
  await inRules(async (toolbox, browser) => {
    let check = (expected, cssText, message) =>
      waitForRule(toolbox, browser, expected, cssText, message);
    let back = message => check(INITIAL, CSS_TEXT, message);
    let without = index => INITIAL.filter((_, i) => i != index);

    for (let [index, name] of ["color", "margin", "width"].entries()) {
      typeInToolbox("gg");
      typeInToolbox("j".repeat(index));
      await waitFor(() => cursor(toolbox) == `${name} name`, `On ${name}`);
      typeInToolbox("dd");
      await waitFor(
        () => declarations(toolbox).length == 2,
        `dd deletes ${name}`
      );
      Assert.deepEqual(
        declarations(toolbox),
        without(index),
        "The others stay"
      );
      typeInToolbox("u");
      await back(`u brings ${name} back`);
      await waitFor(() => isInRules(toolbox), "The focus is in the rules");
      typeInToolbox(["<Ctrl-r>"]);
      await waitFor(
        () => declarations(toolbox).length == 2,
        "<Ctrl-r> deletes it again"
      );
      await waitFor(() => isInRules(toolbox), "The focus stays there");
      typeInToolbox("u");
      await back("u again");
    }

    typeInToolbox("gg");
    await waitFor(() => cursor(toolbox) == "color name", "On color");
    typeInToolbox("x");
    await check(
      ["color: red off", MARGIN, WIDTH],
      "margin: 1px !important; width: 100px;",
      "x turns color off"
    );
    typeInToolbox("dd");
    await waitFor(() => declarations(toolbox).length == 2, "dd");
    typeInToolbox("u");
    await check(
      ["color: red off", MARGIN, WIDTH],
      "margin: 1px !important; width: 100px;",
      "u brings it back turned off"
    );
    typeInToolbox("u");
    await back("u undoes x");

    typeInToolbox("ggl");
    await waitFor(() => cursor(toolbox) == "color value", "On the value");
    typeInToolbox("i");
    await waitFor(() => isTyping(toolbox), "i edits it");
    typeInToolbox("blue");
    typeInToolbox(["KEY_Enter"]);
    await check(
      ["color: blue", MARGIN, WIDTH],
      "color: blue; margin: 1px !important; width: 100px;",
      "Enter sets the value"
    );
    await escape(toolbox);
    typeInToolbox("u");
    await back("u undoes the edit");

    typeInToolbox("ggdddd");
    await check([WIDTH], "width: 100px;", "dd twice");
    typeInToolbox("uu");
    await back("u twice");

    typeInToolbox("ggdd");
    await check([MARGIN, WIDTH], "margin: 1px !important; width: 100px;", "dd");
    typeInToolbox("wt");
    await selectNode(toolbox, "#other");
    typeInToolbox("wr");
    await waitFor(() => isInRules(toolbox), "In the rules of another node");
    typeInToolbox("u");
    await waitForPage(browser, sheet(0), CSS_TEXT, "u undoes it from there");
    await waitForNode(toolbox, "target");
    await back("The node is shown again");

    typeInToolbox("ggdd");
    await waitFor(() => declarations(toolbox).length == 2, "dd");
    typeInToolbox("wt");
    await selectNode(toolbox, "#other");
    typeInToolbox("dd");
    await waitForPage(browser, `!!window.other`, false, "dd in the tree");
    typeInToolbox("u");
    await waitForPage(browser, `!!window.other`, true, "u restores the node");
    await waitForPage(
      browser,
      sheet(0),
      "margin: 1px !important; width: 100px;",
      "The declaration stays deleted"
    );
  });
});

add_task(async function test_change_value() {
  await inRules(async (toolbox, browser) => {
    let check = (expected, cssText, message) =>
      waitForRule(toolbox, browser, expected, cssText, message);
    const on = name =>
      waitFor(() => cursor(toolbox) == `${name} name`, `On ${name}`);

    typeInToolbox("jj");
    await on("width");
    typeInToolbox("+");
    await check(
      [COLOR, MARGIN, "width: 101px"],
      "color: red; margin: 1px !important; width: 101px;",
      "+ adds one"
    );
    typeInToolbox("u");
    await check(INITIAL, CSS_TEXT, "u undoes it");
    typeInToolbox("gg");
    typeInToolbox("jj5+");
    await check(
      [COLOR, MARGIN, "width: 105px"],
      "color: red; margin: 1px !important; width: 105px;",
      "With a count"
    );
    is(cursor(toolbox), "width name", "The focus stays");
    typeInToolbox("u");
    await check(INITIAL, CSS_TEXT, "u undoes it");

    typeInToolbox("ggj");
    await on("margin");
    typeInToolbox("---");
    await check(
      [COLOR, "margin: -2px !important", WIDTH],
      "color: red; margin: -2px !important; width: 100px;",
      "- goes through zero"
    );
    typeInToolbox("u");
    await check(INITIAL, CSS_TEXT, "One u undoes the three presses");

    typeInToolbox("gg+");
    SpecialPowers.clipboardCopyString("opacity: 0.5");
    typeInToolbox("p");
    await check(
      [COLOR, "opacity: 0.5", MARGIN, WIDTH],
      "color: red; opacity: 0.5; margin: 1px !important; width: 100px;",
      "+ on a value without a number does nothing"
    );
    typeInToolbox("+++");
    await check(
      [COLOR, "opacity: 0.8", MARGIN, WIDTH],
      "color: red; opacity: 0.8; margin: 1px !important; width: 100px;",
      "Tenths, without noise"
    );
    typeInToolbox("u");
    await check(
      [COLOR, "opacity: 0.5", MARGIN, WIDTH],
      "color: red; opacity: 0.5; margin: 1px !important; width: 100px;",
      "Back in one step"
    );
    typeInToolbox("u");
    await check(INITIAL, CSS_TEXT, "Then the paste");

    typeInToolbox("ggx");
    const off = ["color: red off", MARGIN];
    const offText = "margin: 1px !important; width: ";
    await check([...off, WIDTH], `${offText}100px;`, "x turns color off");
    typeInToolbox("jj");
    await on("width");
    for (let [key, value] of [
      ["+", "101px"],
      ["-", "100px"],
      ["+", "101px"],
    ]) {
      typeInToolbox(key);
      await check([...off, `width: ${value}`], `${offText}${value};`, key);
    }
    typeInToolbox("u");
    await check([...off, WIDTH], `${offText}100px;`, "u undoes only the last");
    typeInToolbox("u");
    await check(INITIAL, CSS_TEXT, "Then x");

    await SimpleTest.promiseClipboardChange(
      "#target {\n\tcolor: red;\n\tmargin: 1px !important;\n\twidth: 100px;\n}",
      () => typeInToolbox("yr")
    );
  });
});

add_task(async function test_other_escape_key() {
  await inRules(async (toolbox, browser) => {
    Surfingkeys.setConfig({ escapeKeys: ["<Esc>", "<Ctrl-[>"] });
    typeInToolbox("jjl");
    await waitFor(() => cursor(toolbox) == "width value", "On the value");
    typeInToolbox("i");
    await waitFor(() => isTyping(toolbox), "i edits it");
    typeInToolbox("55px");
    typeInToolbox(["<Ctrl-[>"]);
    await waitFor(() => !isTyping(toolbox), "The key leaves the field");
    await waitForRule(toolbox, browser, INITIAL, CSS_TEXT, "As Escape does");

    typeInToolbox("a");
    await waitFor(() => isTyping(toolbox), "a adds a declaration");
    typeInToolbox(["<Ctrl-[>"]);
    await waitFor(() => !isTyping(toolbox), "The key takes it back");
    await waitFor(() => isInRules(toolbox), "The focus stays in the rules");
  });
  Surfingkeys.setConfig(null);
});

add_task(async function test_undo_for_a_deleted_node() {
  await withToolbox(RULES_PAGE, async (toolbox, browser) => {
    const text = `document.getElementById("other")?.style.cssText`;
    await selectNode(toolbox, "#other");
    typeInToolbox("wr");
    await waitFor(() => isInRules(toolbox), "In the rules");
    getView(toolbox)
      .element.querySelector(".ruleview-selectors-container")
      .focus();
    typeInToolbox("a");
    await waitFor(() => isTyping(toolbox), "a adds a declaration");
    typeInToolbox("color");
    typeInToolbox(["KEY_Enter"]);
    typeInToolbox("blue");
    typeInToolbox(["KEY_Enter"]);
    await waitForPage(browser, text, "color: blue;", "To the node itself");
    await escape(toolbox);
    typeInToolbox("wt");
    await waitForNode(toolbox, "other");
    typeInToolbox("dd");
    await waitForPage(browser, `!!window.other`, false, "dd in the tree");
    await waitForNode(toolbox, "target");
    typeInToolbox("wr");
    await waitFor(() => isInRules(toolbox), "In the rules of the next node");
    typeInToolbox("u");
    typeInToolbox("wt");
    await waitFor(() => !isInRules(toolbox), "Back in the tree");
    await press(toolbox, "h", "body");
  });
});

add_task(async function test_undo_rules() {
  await inRules(async (toolbox, browser) => {
    const selectorOf = () => `document.styleSheets[0].cssRules[0].selectorText`;
    const selectorElement = text =>
      Array.from(
        getView(toolbox).element.querySelectorAll(
          ".ruleview-selectors-container"
        )
      ).find(element => element.textContent == text);

    typeInToolbox("x");
    await waitForPage(browser, style("color"), BLACK, "x turns color off");
    selectorElement("#target").focus();
    typeInToolbox("i");
    await waitFor(() => isTyping(toolbox), "i edits the selector");
    typeInToolbox("div#target");
    typeInToolbox(["KEY_Enter"]);
    await waitForPage(browser, selectorOf(), "div#target", "It is changed");
    await escape(toolbox);
    typeInToolbox("u");
    await waitForPage(browser, selectorOf(), "#target", "u restores it");
    typeInToolbox(["<Ctrl-r>"]);
    await waitForPage(browser, selectorOf(), "div#target", "Redone");
    typeInToolbox("uu");
    await waitForPage(browser, selectorOf(), "#target", "u u");
    await waitForPage(browser, style("color"), RED, "x is undone too");

    const added = `document.styleSheets[document.styleSheets.length - 1]`;
    let sheets = await SpecialPowers.spawn(
      browser,
      [],
      () => content.document.styleSheets.length
    );
    typeInToolbox("o");
    await waitFor(() => isTyping(toolbox), "o adds a rule");
    await escape(toolbox);
    await waitForPage(browser, `${added}.cssRules.length`, 1, "In the page");
    await waitForPage(
      browser,
      `document.styleSheets.length`,
      sheets + 1,
      "In a sheet of its own"
    );
    let rules = getView(toolbox).element.querySelectorAll(
      ".ruleview-selectors-container"
    );
    Array.from(rules)
      .filter(element => element.textContent == "#target")[0]
      .focus();
    typeInToolbox("a");
    await waitFor(() => isTyping(toolbox), "a adds a declaration");
    typeInToolbox("height");
    typeInToolbox(["KEY_Enter"]);
    typeInToolbox("7px");
    typeInToolbox(["KEY_Enter"]);
    const added0 = `${added}.cssRules[0]?.style.cssText`;
    await waitForPage(browser, added0, "height: 7px;", "It applies");
    await escape(toolbox);

    typeInToolbox("u");
    await waitForPage(browser, added0, "", "u removes the declaration");
    typeInToolbox("u");
    await waitForPage(browser, `${added}.cssRules.length`, 0, "u the rule");
    typeInToolbox(["<Ctrl-r>"]);
    await waitForPage(browser, `${added}.cssRules.length`, 1, "Redone");
    typeInToolbox(["<Ctrl-r>"]);
    await waitForPage(browser, added0, "height: 7px;", "With the declaration");
  });
});

add_task(async function test_paste() {
  await inRules(async (toolbox, browser) => {
    let check = (expected, cssText, message) =>
      waitForRule(toolbox, browser, expected, cssText, message);
    const on = name =>
      waitFor(() => cursor(toolbox) == `${name} name`, `On ${name}`);
    const copy = text => SpecialPowers.clipboardCopyString(text);
    const moved = [COLOR, WIDTH, MARGIN];
    const movedText = "color: red; width: 100px; margin: 1px !important;";

    typeInToolbox("j");
    await on("margin");
    await SimpleTest.promiseClipboardChange(`${MARGIN.trim()};`, () =>
      typeInToolbox("dd")
    );
    await on("width");
    typeInToolbox("p");
    await check(moved, movedText, "p pastes below");
    await on("margin");
    typeInToolbox("dd");
    await waitFor(() => declarations(toolbox).length == 2, "dd");
    typeInToolbox("gg");
    await on("color");
    typeInToolbox("P");
    await check(
      [MARGIN, COLOR, WIDTH],
      "margin: 1px !important; color: red; width: 100px;",
      "P pastes above"
    );

    typeInToolbox("yy");
    await on("margin");
    typeInToolbox("p");
    await check(
      [MARGIN, MARGIN, COLOR, WIDTH],
      "margin: 1px !important; color: red; width: 100px;",
      "yy p duplicates"
    );
    typeInToolbox("u");
    await check(
      [MARGIN, COLOR, WIDTH],
      "margin: 1px !important; color: red; width: 100px;",
      "u undoes it"
    );

    copy("height: 7px; opacity: 0.5 !important;");
    typeInToolbox("G");
    typeInToolbox("gg");
    typeInToolbox("p");
    await check(
      [MARGIN, "height: 7px", "opacity: 0.5 !important", COLOR, WIDTH],
      "margin: 1px !important; height: 7px; opacity: 0.5 !important; color: red; width: 100px;",
      "p pastes two"
    );
    typeInToolbox("u");
    await check(
      [MARGIN, COLOR, WIDTH],
      "margin: 1px !important; color: red; width: 100px;",
      "One u undoes both"
    );

    copy("not CSS at all");
    typeInToolbox("ggp");
    copy("height: 7px");
    typeInToolbox("p");
    await check(
      [MARGIN, "height: 7px", COLOR, WIDTH],
      "margin: 1px !important; height: 7px; color: red; width: 100px;",
      "Text that is no CSS changes nothing"
    );
    typeInToolbox("u");
    await waitFor(() => declarations(toolbox).length == 3, "u");

    // The last declaration of the div rule is in another rule.
    copy("height: 7px");
    await waitFor(() => isInRules(toolbox), "In the rules");
    await move(toolbox, "G", "caret-color name");
    typeInToolbox("p");
    await waitForPage(
      browser,
      `${sheet(2)}.includes("caret-color: red; height: 7px")`,
      true,
      "p pastes into another rule"
    );
    typeInToolbox("u");
    await waitForPage(
      browser,
      `${sheet(2)}.includes("height: 7px")`,
      false,
      "u undoes it"
    );

    typeInToolbox("gg");
    typeInToolbox("K");
    await waitFor(
      () => active(toolbox).textContent == "div#target",
      "On the selector of the empty rule"
    );
    typeInToolbox("p");
    await waitForPage(browser, sheet(1), "height: 7px;", "p fills it");
    typeInToolbox("u");
    await waitForPage(browser, sheet(1), "", "u empties it");

    typeInToolbox("wt");
    await selectNode(toolbox, "#other");
    copy(`<p id="pasted"></p>`);
    typeInToolbox("p");
    await waitForPage(browser, `!!window.pasted`, true, "p in the tree");
    await waitForNode(toolbox, "pasted");
    copy(`<p id="pasted2"></p>`);
    typeInToolbox("P");
    await waitForPage(
      browser,
      `pasted.previousElementSibling.id`,
      "pasted2",
      "P in the tree"
    );
  });
});

add_task(async function test_filter() {
  await inRules(async toolbox => {
    let { searchField } = getView(toolbox);
    const search = async (text, label) => {
      typeInToolbox("/");
      await waitFor(() => active(toolbox) == searchField, "/ focuses filter");
      is(
        searchField.selectionEnd - searchField.selectionStart,
        searchField.value.length,
        "Its text is selected"
      );
      typeInToolbox(text);
      is(searchField.value, text, label);
      // The filter applies a little after the typing.
      await waitFor(() => {
        let found = getView(toolbox).element.querySelector(
          ".ruleview-highlight"
        );
        return text == "zzz" ? !found : found?.textContent.includes(text);
      }, "The filter applies");
      typeInToolbox(["KEY_Escape"]);
      await waitFor(() => active(toolbox) != searchField, "Escape leaves it");
      is(searchField.value, text, "The text stays");
      ok(!toolbox.splitConsole, "The split console stays closed");
    };

    await search("width", "Typed");
    await waitFor(() => cursor(toolbox) == "width name", "On the match");
    await search("color", "Typed over the old text");
    await waitFor(() => cursor(toolbox) == "color name", "On the first match");
    await move(toolbox, "j", "caret-color name");
    await move(toolbox, "k", "color name");

    await search("zzz", "Nothing matches");
    typeInToolbox("wt");
    await waitFor(() => !isInRules(toolbox), "wt works");
    await press(toolbox, "j", "other");
  });
});

// Few in each rule, since DevTools hides unused variables if there are many.
function addManyDeclarations(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    let extra = content.document.createElement("style");
    extra.textContent = Array.from({ length: 10 }, (_, rule) => {
      let custom = Array.from({ length: 8 }, (__, i) =>
        i % 4 ? `--p${rule}-${i}: 1;` : `--match-${rule}-${i}: 1;`
      );
      return `#many${".a".repeat(rule)} { ${custom.join(" ")} }`;
    }).join("\n");
    let div = content.document.createElement("div");
    div.id = "many";
    div.className = "a";
    for (let i = 0; i < 80; i++) {
      let child = content.document.createElement("p");
      child.id = `p${i}`;
      div.append(child);
    }
    content.document.head.append(extra);
    content.document.body.append(div);
  });
}

add_task(async function test_half_pages() {
  await withToolbox(RULES_PAGE, async (toolbox, browser) => {
    await addManyDeclarations(browser);
    await waitFor(async () => {
      let { walker } = toolbox.getPanel("inspector");
      return walker.querySelector(walker.rootNode, "#many");
    }, "The element is there");
    await selectNode(toolbox, "#many");
    typeInToolbox("wr");
    await waitFor(() => cursor(toolbox), "In the rules");
    typeInToolbox("gg");
    let tabs = gBrowser.tabs.length;

    typeInToolbox("jj");
    let place = active(toolbox).textContent;
    let refreshed = toolbox.getPanel("inspector").once("rule-view-refreshed");
    getView(toolbox).refreshPanel();
    await refreshed;
    await waitFor(
      () => active(toolbox).textContent == place,
      "The cursor stays when the rules are drawn again"
    );
    typeInToolbox("gg");

    const view = getView(toolbox);
    const properties = () =>
      Array.from(view.element.querySelectorAll(".ruleview-property")).filter(
        element => element.checkVisibility()
      );
    const index = () =>
      properties().indexOf(active(toolbox).closest(".ruleview-property"));
    const isVisible = () => {
      let box = view.element.closest("#ruleview-container");
      let outer = box.getBoundingClientRect();
      let { top, bottom } = active(toolbox).getBoundingClientRect();
      return (
        top >= outer.top - 1 &&
        bottom <= Math.min(outer.bottom, view.styleWindow.innerHeight) + 1
      );
    };
    await waitFor(() => index() == 0, "On the first property");
    Assert.greaterOrEqual(properties().length, 40, "Many properties");
    let height = view.element.closest("#ruleview-container").clientHeight;

    let top = active(toolbox).getBoundingClientRect().top;
    typeInToolbox(["<Ctrl-d>"]);
    await waitFor(() => index() > 1, "<Ctrl-d> moves further than j");
    ok(isVisible(), "The property is in sight");
    let steps = index();
    let row = properties()[1].getBoundingClientRect().height;
    info(`Moved ${steps} rows of ${row}px in a pane of ${height}px`);
    Assert.less(
      Math.abs(steps * row - height / 2),
      height / 4,
      "About half the height of the pane"
    );
    Assert.notStrictEqual(top, undefined, "Measured");
    typeInToolbox(["<Ctrl-u>"]);
    await waitFor(() => index() == 0, "<Ctrl-u> goes back");

    for (let i = 0; i < 80 && index() != properties().length - 1; i++) {
      typeInToolbox(["<Ctrl-d>"]);
    }
    await waitFor(() => index() == properties().length - 1, "Stops at the end");
    typeInToolbox(["<Ctrl-d>"]);
    is(index(), properties().length - 1, "Stays there");
    ok(isVisible(), "In sight");
    for (let i = 0; i < 80 && index() != 0; i++) {
      typeInToolbox(["<Ctrl-u>"]);
    }
    await waitFor(() => index() == 0, "Stops at the start");
    typeInToolbox(["<Ctrl-u>"]);
    is(index(), 0, "Stays there");

    typeInToolbox("/");
    await waitFor(() => isTyping(toolbox), "/");
    typeInToolbox("match");
    await waitFor(
      () => view.element.querySelector(".ruleview-highlight"),
      "Filtered"
    );
    typeInToolbox(["KEY_Escape"]);
    await waitFor(() => !isTyping(toolbox), "Left");
    const name = () =>
      active(toolbox).closest(".ruleview-property")?._textPropertyEditor.prop
        .name;
    for (let i = 0; i < 20; i++) {
      typeInToolbox(["<Ctrl-d>"]);
      ok(name().startsWith("--match"), `On a match: ${name()}`);
    }
    is(name(), "--match-0-4", "Stops at the last match");
    for (let i = 0; i < 20; i++) {
      typeInToolbox(["<Ctrl-u>"]);
      ok(name().startsWith("--match"), `On a match: ${name()}`);
    }
    is(name(), "--match-9-0", "Stops at the first match");

    is(gBrowser.tabs.length, tabs, "No source of the page is opened");
    ok(
      !["open", "showing"].includes(
        document.getElementById("editBookmarkPanel")?.state
      ),
      "No bookmark is added"
    );
  });
});

add_task(async function test_two_panes() {
  await SpecialPowers.pushPrefEnv({
    set: [["devtools.inspector.three-pane-enabled", false]],
  });
  await withToolbox(RULES_PAGE, async (toolbox, browser) => {
    await selectNode(toolbox, "#target");
    ok(!toolbox.getPanel("inspector").isThreePaneModeEnabled, "Two panes");
    typeInToolbox("wr");
    await waitFor(() => cursor(toolbox) == "color name", "wr goes to rules");
    await move(toolbox, "j", "margin name");
    await move(toolbox, "k", "color name");
    typeInToolbox("x");
    await waitForPage(browser, style("color"), BLACK, "x turns it off");
    typeInToolbox("x");
    await waitForPage(browser, style("color"), RED, "x turns it on");
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_remap() {
  await withToolbox(RULES_PAGE, async toolbox => {
    Surfingkeys.setConfig({ devtoolsRemaps: { t9: "j" } });
    await selectNode(toolbox, "#target");
    await press(toolbox, "t9", "other");
    await selectNode(toolbox, "#target");
    typeInToolbox("wr");
    await waitFor(() => cursor(toolbox) == "color name", "In the rules");
    await move(toolbox, "t9", "margin name");
    Surfingkeys.setConfig(null);
  });
});

// Several default keys for one, as for scrolling like in Vim.
add_task(async function test_scroll_remaps() {
  await withToolbox(RULES_PAGE, async (toolbox, browser) => {
    await addManyDeclarations(browser);
    let inspector = toolbox.getPanel("inspector");
    let { markup } = inspector;
    await waitFor(
      () => inspector.walker.querySelector(inspector.walker.rootNode, "#p79"),
      "The elements are there"
    );
    await selectNode(toolbox, "#p40");
    const getTop = () =>
      markup._selectedContainer.tagLine.getBoundingClientRect().top;
    typeInToolbox("zz");
    let top = getTop();
    typeInToolbox(["<Ctrl-e>"]);
    let line = top - getTop();
    Assert.greater(line, 0, "<Ctrl-e> scrolls");
    is(nameOf(toolbox.selection.nodeFront), "p40", "But not the cursor");
    typeInToolbox(["5", "<Ctrl-e>"]);
    Assert.less(Math.abs(top - getTop() - 6 * line), 2, "With a count");
    typeInToolbox(["6", "<Ctrl-y>"]);
    Assert.less(Math.abs(top - getTop()), 2, "<Ctrl-y> scrolls back");

    Surfingkeys.setConfig({
      devtoolsRemaps: {
        "<Ctrl-e>": "3<Ctrl-e>3j",
        "<Ctrl-y>": "3<Ctrl-y>3k",
        "<Ctrl-d>": "18j",
        "<Ctrl-u>": "18k",
        q: "zq",
      },
    });
    await press(toolbox, ["<Ctrl-e>"], "p43");
    Assert.less(Math.abs(top - getTop()), 2 * line, "The view goes along");
    await press(toolbox, ["<Ctrl-y>"], "p40");
    await press(toolbox, ["2", "<Ctrl-e>"], "p46");
    await press(toolbox, ["<Ctrl-d>"], "p64");
    await press(toolbox, ["<Ctrl-u>"], "p46");
    typeInToolbox("q");
    is(nameOf(toolbox.selection.nodeFront), "p46", "Unknown keys do nothing");

    await selectNode(toolbox, "#many");
    typeInToolbox("wr");
    await waitFor(() => cursor(toolbox), "In the rules");
    typeInToolbox("gg");
    const index = () =>
      Array.from(
        getView(toolbox).element.querySelectorAll(".ruleview-property")
      )
        .filter(element => element.checkVisibility())
        .indexOf(active(toolbox).closest(".ruleview-property"));
    await waitFor(() => index() == 0, "At the start");
    for (let [keys, expected] of [
      [["<Ctrl-d>"], 18],
      [["<Ctrl-e>"], 21],
      [["2", "<Ctrl-e>"], 27],
      [["<Ctrl-y>"], 24],
      [["<Ctrl-u>"], 6],
      [["<Ctrl-u>"], 0],
    ]) {
      typeInToolbox(keys);
      is(index(), expected, `${keys.join("")} in the rules`);
    }
    Surfingkeys.setConfig(null);
  });
});
