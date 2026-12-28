/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Sends a long page in pieces, the first one at once.
function handleRequest(request, response) {
  response.processAsync();
  response.setHeader("Content-Type", "text/html", false);
  let pieces = 10;
  let send = () => {
    response.write("<p style='height: 2000px'>Text</p>".padEnd(5000));
    if (--pieces) {
      timer.initWithCallback(send, 150, Ci.nsITimer.TYPE_ONE_SHOT);
    } else {
      response.finish();
    }
  };
  let timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  response.write("<!DOCTYPE html><title>Slow</title>");
  send();
}
