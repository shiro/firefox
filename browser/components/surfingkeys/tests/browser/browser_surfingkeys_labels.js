/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { BrowserHints } = ChromeUtils.importESModule(
  "moz-src:///browser/components/surfingkeys/SurfingkeysWindowHints.sys.mjs"
);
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

add_task(async function test_frames_of_areas() {
  let panel = document.createXULElement("panel");
  panel.setAttribute("noautofocus", "true");
  document.getElementById("mainPopupSet").append(panel);
  let addArea = (parent, width, height) => {
    let area = document.createElement("div");
    area.style = `width: ${width}px; height: ${height}px; overflow: auto`;
    let filler = document.createElement("div");
    filler.style.height = "2000px";
    area.append(filler);
    parent.prepend(area);
    return area;
  };
  // The inner one has the same center.
  let outer = addArea(panel, 300, 200);
  outer.style.position = "relative";
  let inner = addArea(outer, 200, 100);
  inner.style.cssText += "; position: absolute; left: 50px; top: 50px";
  let last = addArea(panel, 300, 80);

  await withFocusedTab(TEST_ROOT + "file_areas.html", async browser => {
    await waitForClaim(browser);
    let shown = BrowserTestUtils.waitForEvent(panel, "popupshown");
    panel.openPopup(gURLBar);
    await shown;
    await flushKeys(browser);
    type(";sf");
    await TestUtils.waitForCondition(() =>
      BrowserHints.get(window)?.getLabel(outer)
    );
    let { shadowRoot } = panel.querySelector(".surfingkeys-hints");
    let frames = [...shadowRoot.querySelectorAll(".area")];
    let labels = [...shadowRoot.querySelectorAll(".label")];
    is(frames.length, 3, "Each area has a frame");
    is(
      new Set(frames.map(node => getComputedStyle(node).borderTopColor)).size,
      3,
      "Each frame has its own color"
    );

    let near = (a, b) => Math.abs(a - b) <= 1;
    let find = area => {
      let text = BrowserHints.get(window).getLabel(area);
      let index = labels.findIndex(node => node.textContent == text);
      return { label: labels[index], frame: frames[index] };
    };
    let isCentered = area => {
      let box = area.getBoundingClientRect();
      let rect = find(area).label.getBoundingClientRect();
      return (
        near(rect.left + rect.width / 2, box.left + box.width / 2) &&
        near(rect.top + rect.height / 2, box.top + box.height / 2)
      );
    };
    for (let area of [outer, inner, last]) {
      let { label, frame } = find(area);
      let box = area.getBoundingClientRect();
      let rect = frame.getBoundingClientRect();
      ok(
        near(rect.left, box.left) &&
          near(rect.top, box.top) &&
          near(rect.width, box.width) &&
          near(rect.height, box.height),
        "The frame is around its area"
      );
      is(
        getComputedStyle(label).backgroundColor,
        getComputedStyle(frame).borderTopColor,
        "The label has the color of its frame"
      );
    }
    ok(isCentered(last), "A label is in the center");
    ok(isCentered(inner), "The smaller area keeps its center");
    ok(!isCentered(outer), "The label of the area around it moves");
    is(
      countOverlaps(labels.map(node => node.getBoundingClientRect())),
      0,
      "No label covers another"
    );

    let getVisibility = () => getComputedStyle(labels[0]).visibility;
    EventUtils.synthesizeKey(" ", { type: "keydown" });
    is(getVisibility(), "hidden", "Space hides the labels");
    EventUtils.synthesizeKey(" ", { type: "keyup" });
    is(getVisibility(), "visible", "Until it is up again");
    ok(BrowserHints.get(window).isOpen, "The hints go on");

    type(["KEY_Escape"]);
    let hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await hidden;
  });
  panel.remove();
});
