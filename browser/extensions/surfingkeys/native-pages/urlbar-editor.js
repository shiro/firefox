/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

/* globals browser */

"use strict";

/* globals ace */

const { surfingkeysNative } = browser;

const editor = ace.edit("editor");
editor.setTheme("ace/theme/chrome");
editor.setFontSize(16);
editor.setOptions({ showGutter: false, showPrintMargin: false });
editor.session.setUseWrapMode(true);

function save() {
  let text = editor.getValue().replace(/\s*\n\s*/g, " ");
  surfingkeysNative.finishEditing(text);
}

function setUpVim(vimMap) {
  let vim = editor.state.cm.constructor.Vim;
  for (let [name, short] of [
    ["write", "w"],
    ["wq", "wq"],
    ["x", "x"],
  ]) {
    vim.defineEx(name, short, save);
  }
  vim.defineEx("quit", "q", () => surfingkeysNative.finishEditing());
  vim.map("<CR>", ":wq<CR>", "normal");
  vim.map("<CR>", "<Esc>:wq<CR>", "insert");
  for (let mapping of vimMap) {
    vim.map(...mapping);
  }
}

async function init() {
  let { text, vimMap } = await surfingkeysNative.getEditedText();
  editor.setKeyboardHandler("ace/keyboard/vim", () => {
    setUpVim(vimMap);
    editor.setValue(text, 1);
    editor.focus();
    document.documentElement.dataset.ready = "true";
  });
}

init();
