# Surfingkeys

Vim-like keys that work in every tab, built from two layers:

1. **The add-on**, `browser/extensions/surfingkeys/`: a vendored build of
   Surfingkeys, installed as a privileged built-in add-on. It handles web pages
   and runs the user's configuration. The `mozillaAddons` permission lets its
   content script run on restricted sites too.
2. **The native layer**, this directory: a fixed set of commands for documents
   where the add-on can't run or hasn't started yet, such as about: pages, error
   pages, reader mode and the PDF viewer. It never runs user code.

| File | Role |
| --- | --- |
| `SurfingkeysKeys.sys.mjs` | Command names, default keys, key matching |
| `SurfingkeysChild.sys.mjs` | Decides on each key in the focused document, scrolls |
| `SurfingkeysHints.sys.mjs` | Finds, labels and clicks elements in one document |
| `SurfingkeysParent.sys.mjs` | Validates messages, runs hints across frames |
| `SurfingkeysUrlbar.sys.mjs` | Opens the URL bar for searches, lists closed tabs |
| `Surfingkeys.sys.mjs` | Window commands, stored configuration, keys without a page |

`t`, `go`, `b`, `oh`, `ox`, `T` and the keys of search aliases such as `og` open the
URL bar, on web pages too: the patch in `browser/extensions/surfingkeys/` sends them
here in place of opening the add-on's omnibar. Set `browser.surfingkeys.urlbar` to
false to have the omnibar back. It is still used for what the URL bar can't do:
Surfingkeys commands (`:`), marks (`om`), word translation, bookmark folders, closing
or gathering tabs, and `Front.openOmnibar` with a list or text of the user's own.

`browser.surfingkeys.enabled` turns the native layer off at runtime. The add-on is
not affected.

## Which layer handles a key

`SurfingkeysChild` is an actor whose capturing `keydown` listener runs before any
listener of the page or of a content script. For each trusted key it either
consumes the event, so that nobody else sees it, or leaves it alone.

- When the add-on's content script has loaded the user's settings, it sets the
  variable `surfingkeysHandlesKeys` in its own global, which pages can't reach.
  The actor looks it up for each key, in the same process, and leaves keys alone
  from then on. Link hints that the actor already started are finished first.
- While the user has another copy of Surfingkeys, such as the one from
  addons.mozilla.org, `Surfingkeys.sys.mjs` keeps the built-in one disabled. That
  copy then gets the keys of all pages it can run on after a reload.
- If no document can receive keys, because nothing in the window has the focus or
  the tab hasn't shown its first document yet, `WindowKeys` acts in the parent
  process and keeps the event from being sent on.

## Focus

The parent process learns about focus changes in a page late, so it never decides
whether a page's key is text. The actor does, in the process that has the focus
and while the event is being dispatched: it looks at the composed event target,
the state of the input method, `designMode` and composition. For the browser's own
fields the question doesn't come up, since their keys never reach a page's actor
and `WindowKeys` ignores them.

## Configuration

Everything is configured in the user's Surfingkeys settings. They can be in a file:
enter its path under "Load settings from" on the settings page (`;e`), or set
`browser.surfingkeys.configFile` to it in about:config or user.js. The path can
start with `~/`. The file is read again on every page load.

```js
api.map("J", "R");                 // the next tab, also on about: pages
api.map(",r", "r");                // several keys
api.unmap("x");
api.map("<Ctrl-]>", "<Esc>");
api.unmapAllExcept(["E", "R"], /mail\.example\.com/);
api.mapkey(",p", "Previous tab", api.nativeCommand("previousTab"));
api.Hints.setCharacters("asdfjkl;");
settings.scrollStepSize = 120;
```

The settings are code, so they only ever run in the add-on's content scripts. After
they have run, the content script describes the result as plain data: which default
key each changed key now stands for, rules for single sites, the keys for Escape,
four options, search aliases and the keys of `api.cmap`, which work in the results of
the URL bar. A key that the user has given code of their own is dropped from
the native layer, since that code can't run there. The parent process checks the
data with `sanitizeConfig`, shares it with all processes and keeps it in
`browser.surfingkeys.config` for the next startup. So a change to the file reaches
about: pages after the next load of a web page.

`api.nativeCommand(name)` returns a function for `api.mapkey` that runs a command
from `SurfingkeysKeys.sys.mjs`. On pages of the add-on it goes through the
experiment API.

## Search aliases

A search alias opens the engine of the browser with the same name or site. If there is
none, `SurfingkeysUrlbar.sys.mjs` adds one to the user's own engines the first time the
key is used. It can be removed again in the settings for search. Functions that parse
search suggestions only work in the omnibar.

## Vim editor

`<Ctrl-i>` in the URL bar edits its text with Vim keys, as in the omnibar. Enter,
`:w` and `:wq` put the text back and show results for it, `:q` keeps the old text.
`api.cmap("<Ctrl-e>", "<Ctrl-i>")` adds another key, and mappings from
`api.aceVimMap` apply. The editor is the one bundled with the add-on, in a panel of the
browser with `native-pages/urlbar-editor.html` from `browser/extensions/surfingkeys/`.
It runs without the user's settings code, and web pages can't see it.

## Security

- Messages from content processes can only name a known command, with a count from
  1 to 99. A command also needs a real key press that the parent has seen in the
  selected tab of the active window; each press is good for one message.
- Events from page scripts are ignored through `isTrusted`.
- Hint labels are anonymous content, which pages can't observe.
- Only the add-on's own pages can choose the settings file, and
  `readConfigFile` reads no other file, whatever a content process asks for.
- Patterns for single sites come from the user's settings and are run as regular
  expressions in the process of the page. The parent only compiles them.

## Hooks in existing files

- `browser/components/moz.build`, `browser/extensions/moz.build`: the directories
- `browser/components/DesktopActorRegistry.sys.mjs`: the actor
- `browser/components/BrowserComponents.manifest`: startup and window lifecycle
- `browser/app/profile/firefox.js`: the pref
- `tools/rewriting/ThirdPartyPaths.txt`: keeps linters off the vendored code
- `browser/base/content/test/browser-static/browser_all_files_referenced.js`:
  allows files that are only referenced from the add-on

## Rebasing

Every hook is an added line or block in a list, so conflicts are limited to
neighbouring entries and can be resolved by keeping both sides. After a rebase,
run:

```
./mach build
./mach test --headless browser/components/surfingkeys
```

The code relies on these internals, in the order in which they are likely to
change: the experiment API format, `gURLBar.search`, `SessionWindowUI.undoCloseTab`,
`insertAnonymousContent`, and `BrowserCommands`.
