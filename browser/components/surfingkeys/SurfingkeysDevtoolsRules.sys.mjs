/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The cursor of these commands is the keyboard focus in the Rules view.

import { isAttached } from "moz-src:///browser/components/surfingkeys/SurfingkeysDevtoolsTree.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  showCopied:
    "moz-src:///browser/components/surfingkeys/SurfingkeysNotices.sys.mjs",
});

ChromeUtils.defineLazyGetter(lazy, "devtools", () => {
  let { require } = ChromeUtils.importESModule(
    "resource://devtools/shared/loader/Loader.sys.mjs"
  );
  return {
    ...require("resource://devtools/shared/css/lexer.js"),
    ...require("resource://devtools/shared/css/parsing-utils.js"),
    ...require("resource://devtools/shared/platform/clipboard.js"),
  };
});

function getFocused(view) {
  let focused = view.styleDocument.activeElement;
  return view.element.contains(focused) ? focused : null;
}

function getVisible(view, selector, expando) {
  return Array.from(
    view.element.querySelectorAll(selector),
    element => element[expando]
  ).filter(editor => editor?.element.checkVisibility());
}

const getProperties = view =>
  getVisible(view, ".ruleview-property", "_textPropertyEditor");

const getRules = view => getVisible(view, ".ruleview-rule", "_ruleEditor");

const getProperty = view =>
  getFocused(view)?.closest(".ruleview-property")?._textPropertyEditor;

const getRule = view =>
  getFocused(view)?.closest(".ruleview-rule")?._ruleEditor ??
  getProperties(view)[0]?.ruleEditor ??
  getRules(view)[0];

function getPart(view) {
  return getFocused(view)?.closest(".ruleview-propertyvaluecontainer")
    ? "valueSpan"
    : "nameSpan";
}

function focus(element) {
  if (element) {
    element.documentGlobal.focus();
    element.focus({ focusVisible: true, preventScroll: true });
    element.scrollIntoView({ block: "nearest" });
  }
}

function focusProperty(editor, part) {
  focus(editor?.[part]);
}

// The declarations that the cursor stops at: with a filter, those that match.
function getStops(view) {
  let editors = getProperties(view);
  if (view.searchField.value) {
    let matches = editors.filter(editor =>
      editor.element.querySelector(".ruleview-highlight")
    );
    editors = matches.length ? matches : editors;
  }
  return editors;
}

function moveProperty(view, offset) {
  let editors = getStops(view);
  let focused = getFocused(view);
  let index = editors.findIndex(editor => editor.element.contains(focused));
  if (index == -1) {
    let following = focused
      ? editors.findIndex(
          editor =>
            focused.compareDocumentPosition(editor.element) &
            focused.DOCUMENT_POSITION_FOLLOWING
        )
      : -1;
    if (following == -1) {
      following = focused ? editors.length : null;
    }
    if (offset > 0) {
      index = (following ?? 0) - 1;
    } else {
      index = following ?? editors.length;
    }
  }
  if (!editors.length) {
    focus(getRules(view)[0]?.selectorText ?? view.element);
    return;
  }
  index = Math.min(Math.max(index + offset, 0), editors.length - 1);
  focusProperty(editors[index], getPart(view));
}

function moveHalfPage(view, direction, count) {
  let focused = getFocused(view);
  if (!focused) {
    moveProperty(view, direction);
    return;
  }
  let getTop = element => element.getBoundingClientRect().top;
  let height = Math.min(
    view.element.closest("#ruleview-container").clientHeight,
    view.styleWindow.innerHeight
  );
  let start = getTop(focused);
  let steps = getStops(view).filter(({ element }) => {
    let distance = (getTop(element) - start) * direction;
    return distance > 0 && distance <= (height / 2) * count;
  }).length;
  moveProperty(view, direction * Math.max(steps, 1));
}

function moveRule(view, offset) {
  let rules = getRules(view);
  let focused = getFocused(view);
  let current = rules.findIndex(rule => rule.element.contains(focused));
  let index = current;
  if (current == -1 && offset < 0) {
    index = rules.length;
  }
  index = Math.min(Math.max(index + offset, 0), rules.length - 1);
  if (index == current || !rules[index]) {
    return;
  }
  let first = getProperties(view).find(
    editor => editor.ruleEditor == rules[index]
  );
  focus(first ? first.nameSpan : rules[index].selectorText);
}

// Without a focused declaration only the first gets focused, so that nothing is
// changed that was not shown as the cursor.
function getTarget(view) {
  let editor = getProperty(view);
  if (!editor) {
    focusProperty(getProperties(view)[0], "nameSpan");
  }
  return editor?.ruleEditor.isEditable ? editor : null;
}

function toggleProperty(view) {
  let editor = getTarget(view);
  if (!editor) {
    return undefined;
  }
  let part = getPart(view);
  editor.enable.click();
  return Promise.resolve(editor.rule.applyingModifications).then(() => {
    if (editor.element.isConnected) {
      focusProperty(editor, part);
    }
  });
}

function deleteProperty(view) {
  let editor = getTarget(view);
  if (!editor) {
    return undefined;
  }
  let part = getPart(view);
  let { rule, ruleEditor } = editor;
  let siblings = getProperties(view).filter(
    other => other.ruleEditor == ruleEditor
  );
  let index = siblings.indexOf(editor);
  let neighbour = siblings[index + 1] ?? siblings[index - 1];
  copy(editor);
  editor.remove();
  focus(neighbour ? neighbour[part] : ruleEditor.selectorText);
  return rule.applyingModifications;
}

function copyDeclaration(view) {
  let editor = getProperty(view) ?? getProperties(view)[0];
  if (editor) {
    copy(editor);
    lazy.showCopied(editor.nameSpan);
  }
}

function copy({ prop: { name, value, priority } }) {
  let important = priority ? ` !${priority}` : "";
  lazy.devtools.copyString(`${name}: ${value}${important};`);
}

function paste(view, after) {
  let focused = getFocused(view);
  let current = getProperty(view);
  let ruleEditor =
    current?.ruleEditor ??
    getRules(view).find(rule => rule.selectorText.contains(focused));
  if (!ruleEditor) {
    focusProperty(getProperties(view)[0], "nameSpan");
    return undefined;
  }
  if (!ruleEditor.isEditable) {
    return undefined;
  }
  let { rule } = ruleEditor;
  let declarations = lazy.devtools
    .parseNamedDeclarations(
      rule.cssProperties.isKnown,
      lazy.devtools.getText() ?? "",
      true
    )
    .filter(({ name, value }) => value.trim() || name.startsWith("--"));
  if (!declarations.length) {
    return undefined;
  }
  // Any object that is not a declaration of the rule inserts at the start.
  let previous = {};
  if (current) {
    previous = after
      ? current.prop
      : (rule.textProps[rule.textProps.indexOf(current.prop) - 1] ?? previous);
  } else if (!after) {
    previous = rule.textProps.at(-1) ?? previous;
  }
  for (let { name, value, priority, commentOffsets } of declarations) {
    previous = ruleEditor.addProperty(
      name,
      value,
      priority,
      !commentOffsets,
      previous
    );
  }
  ruleEditor.populate();
  focus(previous.editor.nameSpan);
  return rule.applyingModifications;
}

// Strings, URLs, colors and identifiers are matched to skip the digits in them.
const VALUE_TOKENS =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\)|#[\w-]+|(?:--|-?[a-z_\u0080-\uffff])[\w\u0080-\uffff-]*)|([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)/gi;

// Unitless properties for which a value up to 1 changes by tenths.
const FRACTIONS = new Set([
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "flood-opacity",
  "stop-opacity",
  "line-height",
  "flex-grow",
  "flex-shrink",
  "zoom",
  "scale",
  "font-size-adjust",
]);

/**
 * Adds to the first number of a declaration's value.
 *
 * @param {string} property
 * @param {string} value
 * @param {number} steps
 * @returns {?string} The new value, or null without a number.
 */
function changeNumber(property, value, steps) {
  for (let match of value.matchAll(VALUE_TOKENS)) {
    let [, , text] = match;
    if (!text) {
      continue;
    }
    let number = Number(text);
    let decimals = /\.(\d+)/.exec(text)?.[1].length ?? 0;
    let isFraction =
      FRACTIONS.has(property) &&
      number >= 0 &&
      number <= 1 &&
      !/^[a-z%]/i.test(value.slice(match.index + text.length));
    let step = decimals || isFraction ? 0.1 : 1;
    let result = Number(
      (number + step * steps).toFixed(Math.max(decimals, step < 1 ? 1 : 0))
    );
    let sign = text.startsWith("+") && result >= 0 ? "+" : "";
    return (
      value.slice(0, match.index) +
      sign +
      result +
      value.slice(match.index + text.length)
    );
  }
  return null;
}

function changeValue(view, history, steps) {
  let editor = getTarget(view);
  if (!editor) {
    return undefined;
  }
  let { prop } = editor;
  let value = changeNumber(prop.name, prop.value, steps);
  if (value === null) {
    return undefined;
  }
  history.step(prop, () => {
    prop.setValue(value, prop.priority);
    if (!prop.enabled) {
      prop.setEnabled(true);
    }
  });
  editor.committed.value = value;
  return editor.rule.applyingModifications;
}

function copyRule(view) {
  let rule = getRule(view);
  if (rule) {
    lazy.devtools.copyString(rule.rule.stringifyRule());
    lazy.showCopied(rule.selectorText);
  }
}

// Removes the block of the rule that starts there from the text of a sheet.
function removeRuleText(text, line, column) {
  let lines = new RegExp(`^(?:[^\r\n\f]*(?:\r\n|[\r\n\f])){${line - 1}}`);
  let start = lines.exec(text)[0].length + column - 1;
  let lexer = new lazy.devtools.InspectorCSSParserWrapper(text.slice(start));
  let depth = 0;
  for (let token; (token = lexer.nextToken()); ) {
    if (token.tokenType == "CurlyBracketBlock") {
      depth++;
    } else if (token.tokenType == "CloseCurlyBracket" && !--depth) {
      return (
        text.slice(0, start).trimEnd() + text.slice(start + token.endOffset)
      );
    }
  }
  return null;
}

async function reveal(inspector, view) {
  let isStale =
    view.selectedNodeFront != inspector.selection.nodeFront &&
    inspector.selection.isElementNode();
  let refreshed = isStale && inspector.once("rule-view-refreshed");
  await inspector.sidebar.select("ruleview");
  await refreshed;
}

const MAX_HISTORY = 50;
// Only reached if the node of an entry cannot be shown anymore.
const SELECT_TIMEOUT = 3000;

const histories = new WeakMap();

// The view draws its rules anew when a style of the page changes or another node
// is selected, and the focus gets lost with them.
function keepCursor(inspector, view) {
  let { element, styleDocument, styleWindow } = view;
  let isInRules = element.contains(styleDocument.activeElement);
  let index = 0;
  let part = "nameSpan";
  styleDocument.addEventListener("focusin", ({ target }) => {
    isInRules = element.contains(target);
    let property = target.closest(".ruleview-property");
    if (isInRules && property) {
      part = getPart(view);
      index = getProperties(view).indexOf(property._textPropertyEditor);
    }
  });
  inspector.on("rule-view-refreshed", () => {
    if (
      isInRules &&
      [styleDocument.body, element].includes(styleDocument.activeElement) &&
      Services.focus.focusedWindow == styleWindow &&
      !view.isEditing
    ) {
      let editors = getProperties(view);
      focusProperty(editors[Math.max(index, 0)] ?? editors.at(-1), part);
    }
  });
}

const isDeclared = prop =>
  !prop.invisible && (!!prop.value.trim() || prop.name.startsWith("--"));

const snapshot = rule =>
  rule.textProps
    .filter(isDeclared)
    .map(({ name, value, priority, enabled }) => ({
      name,
      value,
      priority,
      enabled,
    }));

const isSame = (a, b) =>
  a.name == b.name &&
  a.value == b.value &&
  a.priority == b.priority &&
  a.enabled == b.enabled;

const isSameList = (a, b) =>
  a.length == b.length && a.every((state, i) => isSame(state, b[i]));

// Pairs the declarations of the same name in both lists, keeping their order and
// preferring identical ones. Maps each wanted declaration to the current one.
function pair(props, wanted) {
  let score = (i, j) => {
    if (props[i].name != wanted[j].name) {
      return -Infinity;
    }
    return isSame(props[i], wanted[j]) ? 3 : 2;
  };
  let best = Array.from({ length: props.length + 1 }, () =>
    new Array(wanted.length + 1).fill(0)
  );
  for (let i = props.length - 1; i >= 0; i--) {
    for (let j = wanted.length - 1; j >= 0; j--) {
      best[i][j] = Math.max(
        best[i + 1][j],
        best[i][j + 1],
        best[i + 1][j + 1] + score(i, j)
      );
    }
  }
  let pairs = new Map();
  for (let i = 0, j = 0; i < props.length && j < wanted.length; ) {
    if (best[i][j] == best[i + 1][j + 1] + score(i, j)) {
      pairs.set(wanted[j++], props[i++]);
    } else if (best[i][j] == best[i + 1][j]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

async function applyState(view, rule, wanted) {
  let props = rule.textProps.filter(isDeclared);
  let pairs = pair(props, wanted);
  let kept = new Set(pairs.values());
  let changed = null;
  let removedAt = 0;
  for (let [index, prop] of props.entries()) {
    if (!kept.has(prop)) {
      removedAt = index;
      if (prop.editor) {
        prop.editor.remove();
      } else {
        prop.remove();
      }
    }
  }
  // Any object that is not a declaration of the rule inserts at the start.
  let previous = {};
  for (let state of wanted) {
    let prop = pairs.get(state);
    let { name, value, priority, enabled } = state;
    if (!prop) {
      prop = rule.editor.addProperty(name, value, priority, enabled, previous);
      changed ??= prop;
    } else if (!isSame(prop, state)) {
      if (prop.value != value || prop.priority != priority) {
        prop.setValue(value, priority);
      }
      if (prop.enabled != enabled) {
        prop.setEnabled(enabled);
      }
      changed ??= prop;
    }
    previous = prop;
  }
  await rule.applyingModifications;
  // Puts the editors in the order of the declarations.
  rule.editor.populate();
  changed ??= rule.textProps.filter(isDeclared)[removedAt];
  changed ??= rule.textProps.filter(isDeclared).at(-1);
  focus(changed?.editor?.nameSpan ?? rule.editor.selectorText);
}

/**
 * The changes to rules and declarations made in the Rules view of one
 * Inspector.
 */
class EditHistory {
  #inspector;
  #view;
  #busy = false;
  // Whether a rule was asked for that is not shown yet.
  #isAdding = false;
  // What entries refer to rules by, since the StyleRuleFront of a rule changes
  // with its selector and when its sheet is parsed again.
  #refs = [];
  #refsByFront = new WeakMap();
  // The last step of a value, to which the next ones are added.
  #run = null;
  #done = [];
  #undone = [];

  constructor(inspector, view) {
    this.#inspector = inspector;
    this.#view = view;
    this.sync();
    // Later, so that the next editor is open when moving from one to another.
    let schedule = () => view.styleWindow?.setTimeout(() => this.sync());
    view.on("ruleview-changed", () => {
      this.#index();
      schedule();
    });
    view.element.addEventListener("focusin", schedule);
    view.element.addEventListener("focusout", schedule);
    view.addRuleButton.addEventListener("click", () => {
      this.#isAdding = true;
    });
    inspector.on("rule-view-refreshed", () => this.#baseline());
  }

  #push(entry) {
    this.#done.push({ node: this.#view.selectedNodeFront, ...entry });
    this.#done.splice(0, this.#done.length - MAX_HISTORY);
    this.#undone = [];
  }

  #assign(ref, rule) {
    ref.domRule = rule.domRule;
    this.#refsByFront.set(rule.domRule, ref);
  }

  // Finds the refs of the shown rules, and records new selectors and rules.
  #index() {
    if (this.#busy || this.#view.isDestroyed) {
      return;
    }
    let { rules } = this.#view;
    let shown = new Set(rules.map(rule => rule.domRule));
    let unknown = rules.filter(rule => !this.#refsByFront.has(rule.domRule));
    let isAt = (ref, rule) =>
      ref.line == rule.ruleLine && ref.column == rule.ruleColumn;
    let hasSelector = (ref, rule) => ref.selector == rule.selectorText;
    for (let matches of [isAt, hasSelector]) {
      unknown = unknown.filter(rule => {
        let sheetId = rule.sheet?.resourceId;
        let isNew = this.#isAdding && rule.domRule.userAdded;
        let ref =
          sheetId &&
          !(isNew && matches == hasSelector) &&
          this.#refs.find(
            other =>
              other.domRule &&
              !shown.has(other.domRule) &&
              other.sheetId == sheetId &&
              matches(other, rule)
          );
        if (ref) {
          this.#assign(ref, rule);
        }
        return !ref;
      });
    }
    for (let rule of unknown) {
      let ref = { selector: rule.selectorText, known: null };
      this.#assign(ref, rule);
      this.#refs.push(ref);
      if (this.#isAdding && rule.domRule.userAdded) {
        this.#isAdding = false;
        ref.known = [];
        this.#push({ type: "rule", ref });
      }
    }
    for (let rule of rules) {
      let ref = this.#refsByFront.get(rule.domRule);
      if (ref.selector != rule.selectorText && rule.sheet) {
        this.#push({
          type: "selector",
          ref,
          before: ref.selector,
          after: rule.selectorText,
        });
      }
      ref.selector = rule.selectorText;
      ref.sheetId = rule.sheet?.resourceId ?? ref.sheetId;
      ref.line = rule.ruleLine;
      ref.column = rule.ruleColumn;
    }
  }

  get #isUnsettled() {
    return this.#busy || this.#view.isDestroyed || this.#view.isEditing;
  }

  // Changes that come with a refresh are not made in the view.
  #baseline() {
    this.#index();
    if (!this.#isUnsettled) {
      for (let rule of this.#view.rules) {
        this.#refsByFront.get(rule.domRule).known = snapshot(rule);
      }
    }
  }

  sync() {
    this.#index();
    // Also keeps previews out.
    if (this.#isUnsettled) {
      return;
    }
    for (let rule of this.#view.rules) {
      let ref = this.#refsByFront.get(rule.domRule);
      let after = snapshot(rule);
      let before = ref.known ?? after;
      ref.known = after;
      if (!isSameList(before, after)) {
        this.#push({ type: "declarations", ref, before, after });
      }
    }
  }

  endRun() {
    this.#run = null;
  }

  // Makes a change to a value that is one entry with the steps right before.
  step(prop, change) {
    let { domRule } = prop.rule;
    let index = prop.rule.textProps.indexOf(prop);
    let top = this.#done.at(-1);
    change();
    this.sync();
    let added = this.#done.at(-1);
    if (added == top) {
      return;
    }
    let run = this.#run;
    if (run?.domRule == domRule && run.index == index && run.entry == top) {
      top.after = added.after;
      this.#done.pop();
      if (isSameList(top.before, top.after)) {
        this.#done.pop();
        this.#run = null;
        return;
      }
    }
    this.#run = { domRule, index, entry: this.#done.at(-1) };
  }

  #find(ref) {
    return this.#view.rules.find(
      rule => this.#refsByFront.get(rule.domRule) == ref && rule.editor
    );
  }

  async #waitFor(predicate) {
    for (let waited = 0; !predicate() && waited < SELECT_TIMEOUT; ) {
      await new Promise(resolve =>
        this.#view.styleWindow.setTimeout(resolve, 20)
      );
      waited += 20;
    }
  }

  async #show(node) {
    if (this.#view.selectedNodeFront != node && isAttached(node)) {
      let refreshed = false;
      this.#inspector.once("rule-view-refreshed", () => (refreshed = true));
      this.#inspector.selection.setNodeFront(node);
      await this.#waitFor(() => refreshed);
    }
    return this.#view.selectedNodeFront == node;
  }

  async #refresh(isDone) {
    await this.#view.refreshPanel();
    await this.#waitFor(isDone);
  }

  // Each returns whether the entry still applies.
  async #applyDeclarations({ ref, node }, wanted) {
    if (!this.#find(ref) && !(await this.#show(node))) {
      return false;
    }
    let rule = this.#find(ref);
    if (!rule) {
      return false;
    }
    await applyState(this.#view, rule, wanted);
    ref.known = snapshot(rule);
    return true;
  }

  async #applySelector({ ref, node }, selector) {
    if (!(await this.#show(node)) || !ref.domRule) {
      return false;
    }
    let { ruleProps } = await ref.domRule.modifySelector(node, selector);
    if (!ruleProps) {
      return false;
    }
    ref.domRule = ruleProps.rule;
    ref.selector = selector;
    this.#refsByFront.set(ref.domRule, ref);
    // A selector that does not match the node leaves the view.
    await this.#view.refreshPanel();
    focus(this.#find(ref)?.editor.selectorText ?? this.#view.element);
    return true;
  }

  async #addRule({ ref, node }) {
    if (!(await this.#show(node))) {
      return false;
    }
    let { rule } = await this.#view.pageStyle.addNewRule(
      node,
      node.pseudoClassLocks
    );
    ref.domRule = rule;
    ref.known = [];
    this.#refsByFront.set(rule, ref);
    await this.#refresh(() => this.#find(ref));
    focus(this.#find(ref)?.editor.selectorText);
    return true;
  }

  async #removeRule({ ref, node }) {
    if (!(await this.#show(node))) {
      return false;
    }
    let rule = this.#find(ref);
    let resourceId = rule?.sheet?.resourceId;
    if (!resourceId) {
      return false;
    }
    let sheets = await rule.domRule.targetFront.getFront("stylesheets");
    let content = await sheets.getText(resourceId);
    let text = removeRuleText(
      await content.string(),
      rule.ruleLine,
      rule.ruleColumn
    );
    if (text === null) {
      return false;
    }
    await sheets.update(resourceId, text, false);
    ref.domRule = null;
    await this.#refresh(
      () => !this.#view.rules.some(other => other.domRule == rule.domRule)
    );
    focus(getProperties(this.#view)[0]?.nameSpan ?? this.#view.element);
    return true;
  }

  async undo(count) {
    await this.#move(count, this.#done, this.#undone, true);
  }

  async redo(count) {
    await this.#move(count, this.#undone, this.#done, false);
  }

  async #move(count, from, to, isUndo) {
    for (; count > 0 && from.length; count--) {
      let entry = from.pop();
      let value = isUndo ? entry.before : entry.after;
      this.#busy = true;
      let applied;
      try {
        if (entry.type == "declarations") {
          applied = await this.#applyDeclarations(entry, value);
        } else if (entry.type == "selector") {
          applied = await this.#applySelector(entry, value);
        } else if (isUndo) {
          applied = await this.#removeRule(entry);
        } else {
          applied = await this.#addRule(entry);
        }
      } finally {
        this.#busy = false;
      }
      if (applied) {
        to.push(entry);
      }
      this.#index();
    }
  }
}

const STEPS = new Set(["increaseValue", "decreaseValue"]);

function inView(name, command) {
  return (inspector, count) => {
    let { view } = inspector.getPanel("ruleview");
    let run = () => {
      let history = histories.get(inspector);
      if (!history) {
        history = new EditHistory(inspector, view);
        histories.set(inspector, history);
        keepCursor(inspector, view);
      }
      history.sync();
      if (!STEPS.has(name)) {
        history.endRun();
      }
      let result = command(view, count, history);
      history.sync();
      return result;
    };
    return view.isPanelVisible() ? run() : reveal(inspector, view).then(run);
  };
}

const COMMANDS = {
  nextProperty: (view, count) => moveProperty(view, count),
  previousProperty: (view, count) => moveProperty(view, -count),
  halfPageDownInRules: (view, count) => moveHalfPage(view, 1, count),
  halfPageUpInRules: (view, count) => moveHalfPage(view, -1, count),
  nextRule: (view, count) => moveRule(view, count),
  previousRule: (view, count) => moveRule(view, -count),
  focusPropertyName: view =>
    focusProperty(getProperty(view) ?? getProperties(view)[0], "nameSpan"),
  focusPropertyValue: view =>
    focusProperty(getProperty(view) ?? getProperties(view)[0], "valueSpan"),
  firstProperty: view => focusProperty(getProperties(view)[0], getPart(view)),
  lastProperty: view =>
    focusProperty(getProperties(view).at(-1), getPart(view)),
  editProperty(view) {
    let target = getFocused(view)?.closest("[editable]");
    if (!target) {
      target = (getProperty(view) ?? getProperties(view)[0])?.nameSpan;
      focus(target);
    }
    target?.click();
  },
  addProperty(view) {
    let rule = getRule(view);
    if (rule?.isEditable) {
      rule.newProperty();
    }
  },
  addRule(view) {
    // The view gives the focus back to a declaration that had it, which would
    // close the editor of the new selector.
    view.addRuleButton.focus();
    view.addRuleButton.click();
  },
  toggleProperty,
  deleteProperty,
  undo: (view, count, history) => history.undo(count),
  redo: (view, count, history) => history.redo(count),
  pasteDeclarationAfter: view => paste(view, true),
  pasteDeclarationBefore: view => paste(view, false),
  copyDeclaration,
  copyRule,
  increaseValue: (view, count, history) => changeValue(view, history, count),
  decreaseValue: (view, count, history) => changeValue(view, history, -count),
  toggleComputed(view) {
    let editor = getProperty(view) ?? getProperties(view)[0];
    if (editor?.expander && !editor.expander.hidden) {
      editor.expander.click();
    }
  },
  openRuleSource(view) {
    getRule(view)?.source?.querySelector(".ruleview-rule-source-label").click();
  },
  filterRules(view) {
    view.searchField.focus();
    view.searchField.select();
  },
};

export const RULES_COMMANDS = Object.fromEntries(
  Object.entries(COMMANDS).map(([name, command]) => [
    name,
    inView(name, command),
  ])
);
