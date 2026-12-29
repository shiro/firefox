/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

/* globals browser */

"use strict";

async function init() {
  let commands = await browser.surfingkeysNative.describeCommands();
  let list = document.getElementById("commands");
  for (let { name, description, keys } of commands) {
    let row = document.createElement("div");
    let term = document.createElement("dt");
    for (let key of keys) {
      let element = document.createElement("kbd");
      element.textContent = key;
      term.append(element, " ");
    }
    let details = document.createElement("dd");
    let code = document.createElement("code");
    code.textContent = name;
    details.append(description, code);
    row.append(term, details);
    list.append(row);
  }
  document.documentElement.dataset.ready = "true";
}

init();
