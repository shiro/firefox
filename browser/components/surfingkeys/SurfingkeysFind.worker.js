/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// Runs the user's regular expressions, so that a slow one can be stopped. It
// answers with the index of the text, the offset and the length of each match.
self.onmessage = ({ data: { id, source, flags, texts, limit } }) => {
  let regexp = new RegExp(source, flags);
  let matches = [];
  texts.forEach((text, index) => {
    for (let match of text.matchAll(regexp)) {
      if (matches.length >= limit) {
        return;
      }
      if (match[0]) {
        matches.push([index, match.index, match[0].length]);
      }
    }
  });
  self.postMessage({ id, matches });
};
