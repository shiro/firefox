/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

var timers = [];

// A page that never finishes loading in time: an image that takes long, and,
// with "?script", a script that keeps the page from doing anything else.
function handleRequest(request, response) {
  response.processAsync();
  if (request.queryString == "image") {
    let timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
    timers.push(timer);
    timer.initWithCallback(
      () => response.finish(),
      8000,
      Ci.nsITimer.TYPE_ONE_SHOT
    );
    return;
  }
  response.setHeader("Content-Type", "text/html", false);
  response.write(
    "<!DOCTYPE html><title>Busy</title><input><img src='file_busy.sjs?image'>"
  );
  if (request.queryString == "script") {
    response.write(`<script>setTimeout(() => {
      let end = Date.now() + 5000;
      while (Date.now() < end) {}
    }, 1000);</script>`);
  }
  response.finish();
}
