/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { placeLabels } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/SurfingkeysLabels.sys.mjs"
);

const LIMITS = { left: 0, top: 0, right: 300, bottom: 200 };

const overlaps = (a, b) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

function countOverlaps(boxes) {
  return boxes.reduce(
    (count, box, index) =>
      count +
      boxes.slice(index + 1).filter(other => overlaps(box, other)).length,
    0
  );
}

function place(labels) {
  let places = placeLabels(labels);
  return labels.map((label, index) => ({ ...label, ...places[index] }));
}

add_task(function test_placeLabels() {
  let label = { left: 50, top: 50, width: 20, height: 14, limits: LIMITS };

  let [first, second] = place([label, { ...label, left: 55, top: 52 }]);
  Assert.deepEqual([first.left, first.top], [50, 50], "The first one stays");
  is(countOverlaps([first, second]), 0, "A partial overlap is resolved");

  let many = place(Array.from({ length: 12 }, () => ({ ...label })));
  is(countOverlaps(many), 0, "So are many labels at one place");

  let corner = place(
    Array.from({ length: 4 }, () => ({ ...label, left: 295, top: 195 }))
  );
  is(countOverlaps(corner), 0, "So are those in a corner");
  ok(
    corner.every(
      ({ left, top, width, height }) =>
        left + width <= LIMITS.right && top + height <= LIMITS.bottom
    ),
    "They stay within the limits"
  );

  let limits = { left: 50, top: 50, right: 75, bottom: 66 };
  let [, stuck] = place([label, { ...label, limits }]);
  Assert.deepEqual([stuck.left, stuck.top], [50, 50], "It stays without space");
});
