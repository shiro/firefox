# Surfingkeys

Vim-like keys that work in every tab, built from two layers:

1. **The add-on**, `browser/extensions/surfingkeys/`: a vendored build of
   Surfingkeys, installed as a privileged built-in add-on. It handles web pages
   and runs the user's configuration. The `mozillaAddons` permission lets its
   content script run on restricted sites too.
2. **The native layer**, this directory: a fixed set of commands for documents
   where the add-on can't run or hasn't started yet, such as about: pages, blank
   tabs, error pages, reader mode and the PDF viewer. It never runs user code.

| File | Role |
| --- | --- |
| `SurfingkeysKeys.sys.mjs` | Command names, default keys, key matching |
| `SurfingkeysChild.sys.mjs` | Decides on each key in the focused document |
| `SurfingkeysScroll.sys.mjs` | Scrolls a document, finds and chooses its scrollable areas |
| `SurfingkeysHints.sys.mjs` | Finds, labels and clicks elements in one document |
| `SurfingkeysLabels.sys.mjs` | Keeps the labels of all hints from covering each other, colors the areas to scroll |
| `SurfingkeysWindowHints.sys.mjs` | Hints on the browser window (`;f`), and what those of DevTools share with them |
| `SurfingkeysNotices.sys.mjs` | Short messages over the page, such as that something was copied |
| `SurfingkeysParent.sys.mjs` | Validates messages, runs hints across frames |
| `Surfingkeys.sys.mjs` | Entry point: stored configuration, keys without a page, tab history |
| `SurfingkeysCommands.sys.mjs` | What each command does in the browser window |
| `SurfingkeysUrlbar.sys.mjs` | Opens the URL bar, its result provider, keys in its results |
| `SurfingkeysLists.sys.mjs` | What the URL bar can list: commands, marks, folders, tabs |
| `SurfingkeysDevtools.sys.mjs` | Keys of the DevTools toolbox: its tools and the tree of the Inspector |

The keys that open the add-on's omnibar open the URL bar instead, on web pages too:
the patch in `browser/extensions/surfingkeys/` sends them here. That covers history,
bookmarks and their folders (`;b`, `ab`), closed tabs, open tabs, search aliases, the
commands (`:`), marks (`om`), the pages of a tab (`H`), closing or gathering tabs
(`;x`, `;gt`), moving a tab to a window (`W`) and `Front.openOmnibar` with a text or
with links of the user's own. Set `browser.surfingkeys.urlbar` to false to have the
omnibar back. It is still used for word translation, the chat with a
language model and lists with an `onEnter` function of the user's own.

`?` lists the keys over the page (`SurfingkeysHelp.sys.mjs`), in the same way as in
DevTools. On a page with the add-on the rows come from there, so they include the
user's own keys and those of visual and insert mode. The keys of the omnibar are not
among them. Elsewhere the list has every command of this directory with its name.

`browser.surfingkeys.enabled` turns the native layer off at runtime. The add-on is
not affected.

## Which layer handles a key

`SurfingkeysChild` is an actor whose capturing `keydown` listener runs before any
listener of the page or of a content script. For each trusted key it either
consumes the event, so that nobody else sees it, or leaves it alone.

- When the add-on's content script has loaded the user's settings, it sets the
  variable `surfingkeysHandlesKeys` in its own global, which pages can't reach.
  The actor looks it up for each key, in the same process, and leaves the matching
  of keys to the add-on from then on. A sequence or link hints that the actor has
  already started are finished first, so no key is lost while a page loads.
- While the user has another copy of Surfingkeys, such as the one from
  addons.mozilla.org, `Surfingkeys.sys.mjs` keeps the built-in one disabled. That
  copy then gets the keys of all pages it can run on after a reload.
- If no document can receive keys, because nothing in the window has the focus or
  the tab hasn't shown its first document yet, `WindowKeys` acts in the parent
  process and keeps the event from being sent on.
- The keys that open a mark are also taken by `WindowKeys`, so that a busy page
  can't delay them. It follows the keys that a page gets to know whether one starts
  such a command, and leaves them alone while a field has the focus, in
  pass-through mode, in visual mode and on sites that the add-on is turned off for.
  It can't see the other modes of the add-on, and it learns of a newly focused field
  slightly after the page does.

## Which layer runs a command

Matching a key and running a command are separate. On a page with the add-on, only
the add-on can match, since a key may stand for code of the user's own. But for
most commands it then calls `surfingkeysRun`, a function that the actor has put into
its global, and the command runs here. So scrolling, tabs, history, zoom and
frames have one implementation, which is there from the first moment of a page.

`ADDON_COMMANDS` in `SurfingkeysKeys.sys.mjs` lists what the add-on still does
itself on its pages: find and visual mode, and a few that need a content script or a
setting of its own. A command that the user has mapped with
`api.nativeCommand` always runs here.

## Scrolling

`SurfingkeysScroll.sys.mjs` moves the page as Surfingkeys does: at an even speed,
70 pixels in 100 ms, and on at that speed while the key is down. Unlike there, key
presses during a scroll add to where it will end, so none is lost. Areas with
scroll snapping use the browser's own smooth scrolling, since each step would snap
back. `general.smoothScroll` and the setting for reduced motion count, and so do
`scrollStepSize`, `smoothScroll` and `scrollFriction` from the user's settings.

An area is scrolled if the user has chosen it with `sf`, until they click or
move the focus elsewhere or the area goes away. Otherwise it is the one around the
focus or the last click, then the document, then the largest area.

While `sf` or `;sf` waits for a label, each area has a frame in a color of its own, with
the label in its center. The area that is chosen flashes in the same color. Labels that
would cover each other move apart, those of areas within their frame. `placeLabels` does
this for all hints, but only within one document: a label of the page can still cover one
of a frame in it.

## Hints

All hints are found, labelled and followed here, so that they behave the same on web
pages, about: pages, in the browser window and in DevTools. In documents:

- A letter of the label typed with Shift opens the link in a new tab, in the background
  with `settings.hintShiftNonActive`.
- Space hides the labels while it is down, also in the window and in DevTools.
- Keys that scroll and are in no label still do, and what is there then gets labels.

`api.Hints.create` in the user's settings, and commands that only the add-on has, name
their elements with `surfingkeysHint`, a function in the global of the content script.
The add-on gets back which one was chosen, and does the rest. Such hints are only for the
frame they were started in. It still draws its own for `L` (regional hints), and if there
was no key press within the last second, since the parent wouldn't accept that.

`api.Hints.setCharacters` and `setNumeric` choose the characters of the labels.
`Hints.style`, `settings.hintAlign`, `hintExplicit` and `clickableSelector`, and typing the
text of a link with numeric hints, have no effect on hints that are drawn here.

## Hints on the browser window

`;f` (`hintBrowser`) labels the controls of the window itself, as `f` does for the
page: toolbar buttons, those of add-ons and in the URL bar, tabs, bookmarks, the
sidebar and open panels. The page keeps the focus, unless a field is chosen. `api.map` and `api.unmap`
change the key like any other.

- `WindowKeys` takes all keys of the window while there are labels, so they never
  reach the page. Keys typed before that are sent back by the document, as for the
  prompt of the search, see `PROMPT_COMMANDS`.
- While a panel is open that a click elsewhere would close, such as the menu, only that
  one gets labels. A prompt that stays, such as one for a permission, gets them along
  with the window. The key also works while a panel has the focus, if that is not a field.
- Labels of the window can't cover panels, so those of a panel are elements in it.
- The popup of an add-on is a document in another process. It has the actor
  `SurfingkeysPopup`, which only does hints and scrolling and doesn't listen to keys.
- Menus, which have keys of their own, and sidebars of add-ons get no labels.
- The close buttons of tabs have no label. DevTools has its own hints, on `f`, and
  in its Inspector `;f` is `pseudoClass:focus`.

The list of extensions and the popup of an add-on get the scroll keys as soon as they
open, so `j` and the like need no `;sf` there.

`;sf` (`hintBrowserScrollArea`) chooses an area of the window to scroll, such as a
panel, the sidebar or the tabs, as `sf` does in the page. The keys that scroll are then
for that area, until `sf` or `ss`, a click elsewhere, another tab or the end of the area.
`;ss` (`resetBrowserScrollArea`) chooses the first area of the window, as `ss` does in the
page: the one that `;sf` would label first. The document still matches the keys. It learns
from shared data that it has to pass on the command. Lists that are a XUL `tree`, such as
the bookmarks in the sidebar, can't be chosen.

In Surfingkeys, `;fs` chooses an area, `cs` the next one and `cS` the first one. Here they
are `sf`, no key (`nextScrollArea`) and `ss`, which was a search with the alias `s`.

## Find and visual mode

On pages with the add-on these are its own, since its visual mode can carry code of
the user's. Everywhere else they are here, with the same behavior: a test runs the
same steps on a web page with the add-on, one without it, an about: page and a PDF.

- `SurfingkeysFind.sys.mjs` is the prompt. It is part of the browser window, so no
  page can read or change what is typed. Past searches are those of the add-on.
- `SurfingkeysMotions.sys.mjs` has Vim's motions and text objects for the text of a
  document. Both visual modes use it: the add-on gets it as `surfingkeysMotions` in
  the global of its content script, see `useNativeMotions` in
  `patches/0004-take-the-motions-of-visual-mode-from-the-browser.patch`, and keeps
  the keys and the caret. With `browser.surfingkeys.enabled` turned off it has only
  its own motions.
- `SurfingkeysVisual.sys.mjs` runs in the document: the search, the caret, the keys
  in `VISUAL_KEYS`. The caret is anonymous content and the marks are a kind of
  selection that only the browser can use, so the page's DOM doesn't change.
- `SurfingkeysFind.worker.js` runs the regular expression. It is stopped after
  1.5 seconds, so a slow one can't block the page.
- `SurfingkeysText.sys.mjs` says what the text is. An ordinary document is searched by
  text node, like in Surfingkeys, so a match can't go over the edge of a link or a
  bold word. A PDF is searched by page: the text comes from `pdfDocument` of the
  viewer, including pages that are not drawn, and `textDivs` leads from there to the
  nodes once a page is drawn. In a PDF a space in the pattern also matches the end
  of a line.

The motions follow Vim, with these differences, since a page isn't a file:

- A line is what is drawn as one, for `j`, `k`, `0`, `$`, `V`, `yy` and the like. `f`
  and `t` look through the whole paragraph, which is a line for Vim.
- A paragraph is a block of text, such as a list item or a table cell. In
  preformatted text it is what is between empty lines. `}` goes to its last and `{` to
  its first character, since there is no empty line to go to.
- `h` and `l` go on in the next line, as with `whichwrap`.
- A count above 100 counts as 100.
- In a table `j` and `k` go to the cell below or above, once they are at the edge of
  the one that they are in.
- `i"` and `i'` also know curly quotes, and `iq` is the innermost of all quotes. `it`
  is the text of an element, and so is `at`.
- `p` selects the element around the selection and `K` translates it. `t` did that
  before it became Vim's.
- Outside a selection `i` and `a` keep what they do in the page, unless `y` waits for a
  text object. `viw` typed at once selects at the last place of the caret, while `v` and
  then a label selects there.
- `gj`, `gk`, `g0`, `g^` and `g$` do the same as without `g`. So do the arrow keys, Home, End,
  Page Up and Page Down as `h`, `l`, `j`, `k`, `0`, `$`, `<Ctrl-b>` and `<Ctrl-f>`. With
  Shift they are still those of the browser.
- There is no `<Ctrl-v>`, and nothing that changes text.

The add-on sends changes made with `vmap` and `vunmap` as `visualRemaps`, in the
same form as `remaps`.

## Messages

What is copied, by whatever key here or in DevTools, gets a "Copied to clipboard" right
above it that moves up while it fades away. What is deleted goes without one. What isn't
on the page, such as its address, has it at the top. The text is part of the browser
window, so no page can see it, and has the accent color of the theme (`icons_attention`
in a theme, or that of Firefox).

`Front.showBanner` and all messages that the add-on had in a banner look the same: the
content script sends them with `surfingkeysNotify`, a function in its global, and the
other pages of the add-on with `surfingkeysNative.showNotice`. `Front.showPopup` still
opens the popup of the add-on, which is for what has to stay until it is read, such as
the errors of the settings, or isn't only text.

## The page in Firefox's Settings

`settings.mjs` is the pane `about:preferences#surfingkeys`, with its texts in
`surfingkeys.ftl`. It is registered in `preferences.js` and has a button in
`preferences.xhtml`. It opens the editor and the list of keys, chooses the settings
file, and shows what is wrong with it. So there is a way to the settings even if no key
leads there.

The user's settings may only run in a content script. `Surfingkeys.reloadConfig` lets
that happen without a tab: it loads an empty page in a hidden browser in a content
process and waits for the add-on to pass on the result. This runs after a new file was
chosen, after a save in the editor, and when a window gets the focus and the file has
changed since. If the settings have an error, the configuration from before stays and
`Surfingkeys.configError` has the message.

## Search engines

`SurfingkeysEngines.sys.mjs` finds the engine of the browser for a search alias. The
whole address has to be the same, so two aliases on one site are two engines. When
an alias has no engine yet, one question lists all those of the settings that are
missing, with their addresses, and adds them if the user agrees. It keeps a record
in `browser.surfingkeys.engines`, and an engine goes away again with its alias unless
the user has changed it since or made it the default. Nothing else about the user's
engines changes.

`sg` and the like search for the selected text, or for what is in the clipboard if
nothing is selected. `sog` adds the site and `sG` opens the URL bar with the text. The
document sends the text along with the command, at most 2000 characters of it.

In the URL bar, an alias of the user's and a space select its engine. After a key of
Surfingkeys has opened the bar, this includes the default aliases, as in the omnibar.
A keyword that is set in Firefox comes first. The address for suggestions is passed
on, and Firefox reads it if the answer has the form of OpenSearch. A parser function
in the settings is the add-on's only.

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
the options, search aliases and the keys of `api.cmap`, which work in the results of
the URL bar, and the keys of DevTools as `devtoolsRemaps`. A key that the user has given code of their own is dropped from
the native layer, since that code can't run there. The parent process checks the
data with `sanitizeConfig`, shares it with all processes and keeps it in
`browser.surfingkeys.config` for the next startup. The section on Firefox's Settings
says when a change is read.

`api.nativeCommand(name)` returns a function for `api.mapkey` that runs a command
from `SurfingkeysKeys.sys.mjs`, through `surfingkeysRun`, or through the experiment
API if the browser refuses that.

## DevTools

`;i` labels the elements of the page and inspects the one that is chosen, and `;I`
opens or closes DevTools. Both are remapped with `api.map` and `api.unmap` like any
other key.

Which keys DevTools has depends on where the focus is. Each context is the keys of
the toolbox and those of the layers beside it, all in `SurfingkeysKeys.sys.mjs`:

| Context | The focus is in | Layers |
| --- | --- | --- |
| `tree` | the Inspector, but not in another of its panes | toolbox, Inspector, tree |
| `rules` | the rule view | toolbox, Inspector, rules |
| `sidebar` | another pane of the sidebar of the Inspector | toolbox, Inspector, pane |
| `console` | the Console or the split console | toolbox, pane, console |
| `debugger` | the Debugger | toolbox, pane, debugger |
| `pane` | any other tool | toolbox, pane |

`?` lists the keys of the current context. The keys are remapped with `api.dmap`,
`api.dunmap` and `api.dmapkey`:

```js
api.dmap("L", "R");                // the next tool, as R
api.dmap("t", "j");                // what j does, wherever the focus is
api.dmap("<Ctrl-e>", "3<Ctrl-e>3j"); // several default keys, with counts
api.dunmap("x");
api.dmapkey("<Ctrl-n>", "Next tool", api.nativeCommand("nextTool"));
```

The second argument of `api.dmap` is looked up in the defaults of each context, so
`t` above moves to the next node in the tree and to the next property in the rules.
A context without that key gives `t` no meaning. A command from
`api.nativeCommand` only applies in the contexts that have it.

### Toolbox

| Key | Command |
| --- | --- |
| `E`, `gT` | `previousTool` |
| `R`, `gt` | `nextTool` |
| `g0` | `firstTool` |
| `g$` | `lastTool` |
| `<Ctrl-6>` | `lastUsedTool` |
| `g1` to `g9` | `openTool:1` to `openTool:9` |
| `gi` | `openTool:inspector` |
| `gc` | `openTool:webconsole` |
| `gd` | `openTool:jsdebugger` |
| `gn` | `openTool:netmonitor` |
| `ge` | `openTool:styleeditor` |
| `gs` | `openTool:storage` |
| `gp` | `openTool:performance` |
| `gm` | `openTool:memory` |
| `ga` | `openTool:accessibility` |
| `gA` | `openTool:application` |
| `gD` | `openTool:dom` |
| `g,` | `openTool:options` |
| `gq`, `;I` | `closeToolbox` |
| `` ` `` | `toggleSplitConsole` |
| `r`, `gR` | `reloadPage`, `reloadPageWithoutCache` |
| `?` | `showKeys` |
| `e` | `pickElement` |
| `ww` | `focusNextPane` |
| `wt`, `wr`, `ws` | `focusTree`, `focusRules`, `focusSidebar` |
| `wc`, `wp` | `focusConsole`, `focusPage` |
| `WH`, `WJ`, `WL`, `WO` | `dock:left`, `dock:bottom`, `dock:right`, `dock:window` |
| `WW` | `dockAsBefore` |
| `f` | `hintControls`, hints on everything that can be clicked |
| `:` | `pickCommand`, a list of the commands of this context to search in |
| `<Ctrl-e>`, `<Ctrl-y>` | `scrollLineDown`, `scrollLineUp`, without moving the cursor |
| `;r`, `;m`, `;R` | `toggleRulers`, `toggleMeasuring`, `toggleResponsiveMode` |

### Inspector

| Key | Command |
| --- | --- |
| `[[`, `]]` | `previousSidebarTab`, `nextSidebarTab` |
| `tr`, `tl`, `tc` | `sidebarTab:ruleview`, `sidebarTab:layoutview`, `sidebarTab:computedview` |
| `th`, `to` | `sidebarTab:changesview`, `sidebarTab:compatibilityview` |
| `tf`, `ta` | `sidebarTab:fontinspector`, `sidebarTab:animationinspector` |
| `t3` | `toggleThreePanes` |
| `tt` | `toggleSidebar`, which hides the rules too; keys that lead there show it again |
| `;h`, `;a`, `;f` | `pseudoClass:hover`, `pseudoClass:active`, `pseudoClass:focus` |
| `;v`, `;w` | `pseudoClass:focus-visible`, `pseudoClass:focus-within` |
| `;0`, `;c` | `clearPseudoClasses`, `toggleClassPanel` |
| `;l`, `;d`, `;p` | `simulateLight`, `simulateDark`, `simulatePrint` |
| `;e` | `pickColor` |
| `;g`, `;x` | `toggleGridOverlay`, `toggleFlexboxOverlay` |
| `;bs`, `;ba`, `;br` | `breakOn:subtree`, `breakOn:attribute`, `breakOn:removal` |
| `;u` | `useInConsole` |
| `;D`, `;A` | `showDOMProperties`, `showAccessibilityProperties` |

### Tree

| Key | Command |
| --- | --- |
| `j`, `k` | `nextNode`, `previousNode` |
| `h`, `l` | `collapseOrParent`, `expandOrNext` |
| `J`, `K` | `nextSibling`, `previousSibling` |
| `-` | `parentNode` |
| `0` or `^`, `$` | `firstSibling`, `lastSibling` |
| `gg`, `G` | `firstNode`, `lastNode`, or with a count the node in that row |
| `gh`, `gb` | `headNode`, `bodyNode` |
| `<Ctrl-d>`, `<Ctrl-u>` | `halfPageDown`, `halfPageUp`, or with a count that many rows |
| `<Ctrl-f>`, `<Ctrl-b>` | `pageDown`, `pageUp` |
| `H`, `M`, `L` | `topNode`, `middleNode`, `bottomNode` of what is on the screen |
| `zz`, `zt`, `zb` | `nodeToCenter`, `nodeToTop`, `nodeToBottom` |
| `zs`, `ze` | `nodeToLeft`, `nodeToRight`: its start at the left edge, or its end at the right one |
| `zh`, `zl` | `scrollTreeLeft`, `scrollTreeRight`, by 40 pixels |
| `zH`, `zL` | `halfScreenLeft`, `halfScreenRight` |
| `za`, `zo`, `zc` | `toggleNode`, `expandNode`, `collapseNode` |
| `zO`, `zC` | `expandAll`, `collapseAll` |
| `zR`, `zM` | `expandTree`, `collapseTree` |
| `B` or `<Ctrl-o>`, `F` or `<Ctrl-i>` | `previousSelection`, `nextSelection` |
| `m`, `'` | `markNode`, `jumpToNodeMark`; `''` goes back to where the last jump started |
| `gf`, `gF` | `followNodeLink`, `openElementDefinition` |
| `/`, `n`, `N` | `searchTree`, `nextResult`, `previousResult` |
| `*`, `#` | `nextSimilarNode`, `previousSimilarNode` |
| `s`, `x` | `scrollPageToNode`, `toggleNodeVisibility` |
| `i`, `a`, `A` | `editAttributes`, `addAttribute`, `addChildNode` |
| `cc` or `S`, `ct` | `editHTML`, `editTag` |
| `cii`, `cik`, `cis` | `editAttributeValue:id`, `editAttributeValue:class`, `editAttributeValue:style`, with only the value selected |
| `cai`, `cak` or `ck`, `cas` or `cs` | `editAttribute:id`, `editAttribute:class`, `editAttribute:style`, with the whole attribute selected |
| `cia` or `ciq`, `caa` | `hintEditAttributeValue`, `hintEditAttribute`: choose the attribute by a hint |
| `caq` | `hintEditQuotedValue`, the same with the value and its quotes selected |
| `da` | `hintDeleteAttribute` |
| `o`, `O` | `insertAfter`, `insertBefore` |
| `dd`, `D` | `deleteNode`, `duplicateNode` |
| `p`, `P` | `pasteAfter`, `pasteBefore` |
| `[p`, `]p` | `pasteFirstChild`, `pasteLastChild` |
| `cp`, `cP` | `replaceOuterHTML`, `replaceInnerHTML` |
| `<Alt-j>`, `<Alt-k>` | `moveNodeDown`, `moveNodeUp` |
| `>>`, `<<` | `moveNodeIn`, `moveNodeOut` |
| `u`, `<Ctrl-r>`, `.` | `undo`, `redo`, `repeatEdit` |
| `yy` or `Y`, `yi`, `yt` | `copyOuterHTML`, `copyInnerHTML`, `copyNodeText` |
| `ys`, `yc`, `yx` | `copySelector`, `copyCSSPath`, `copyXPath` |
| `ya`, `yl`, `yI` | `copyAttributeValue`, `copyNodeLink`, `copyImageData` |
| `yg` | `screenshotNode` |

When a key selects or changes a node, the tree also scrolls sideways if the text of the
node would start out of sight, or so far to the right that not much of it fits. Some
of the parents stay in view. Nodes that are picked in the page are shown in the same
way. A click never scrolls sideways, and `n` and `N` scroll to the text that was found.

While the tree is at most 700 pixels wide, its indent is 5 pixels in place of 11, and
words that are too long for a line break, so that deep nodes need less scrolling or none.
To have the tree of DevTools as it is, switch this off in Firefox's Settings, or set
`browser.surfingkeys.compactTree` to false.

In the tree, `x` hides a node in place of DevTools' own `h`, which here collapses or
goes to the parent.

A count is for that many siblings, from the selected node on: `3dd`, `3yy`, `3yi`,
`3cc`, `3cp`, `3>>`, `3x`. Before a key that puts something in, or `<Alt-j>` and
`<Alt-k>`, it is how often, as in `3p`, `3D` and `3o`. `3zo` and `3zc` are for that many
levels.

`d`, `c`, `y`, `>` and `<` also take a motion, with a count before either of them: `dj`,
`d2j`, `yG`, `c$`, `>J`, `d'a`. They are then for all rows from the selected one to the
one where the motion leads, both included. An expanded node takes all in it along, and
one that the selected node is in is left out, so `dk` on a first child deletes only that
one. The motions are `j`, `k`, `J`, `K`, `0`, `^`, `$`, `-`, `gg`, `G`, `H`, `M`, `L`,
`'`, `<Ctrl-d>`, `<Ctrl-u>`, `<Ctrl-f>` and `<Ctrl-b>`. Keys of the table come first, so
`ck` edits the classes and `yg` takes a screenshot.

Each of these changes is one step for `u`, which also selects the node again. It
doesn't undo `x`, and after `cP` the selection stays. `.` takes a count in place of
the old one.

### Rules

| Key | Command |
| --- | --- |
| `j`, `k` | `nextProperty`, `previousProperty` |
| `J`, `K` | `nextRule`, `previousRule` |
| `h`, `l` | `focusPropertyName`, `focusPropertyValue` |
| `gg`, `G` | `firstProperty`, `lastProperty` |
| `<Ctrl-d>`, `<Ctrl-u>` | `halfPageDownInRules`, `halfPageUpInRules` |
| `i`, `a`, `o` | `editProperty`, `addProperty`, `addRule` |
| `x`, `dd` | `toggleProperty`, `deleteProperty` |
| `u`, `<Ctrl-r>` | `undo`, `redo` |
| `+`, `-` | `increaseValue`, `decreaseValue` |
| `yy`, `yr` | `copyDeclaration`, `copyRule` |
| `p`, `P` | `pasteDeclarationAfter`, `pasteDeclarationBefore` |
| `za` | `toggleComputed` |
| `gf` | `openRuleSource` |
| `/` | `filterRules` |

### Panes, console and debugger

The `send:` commands press that key where the focus is.

| Key | Command |
| --- | --- |
| `j`, `k`, `h`, `l` | `send:Down`, `send:Up`, `send:Left`, `send:Right` |
| `gg`, `G` | `send:Home`, `send:End` |
| `<Ctrl-d>`, `<Ctrl-u>` | `send:PageDown`, `send:PageUp` |
| `/` | `filterPane` |

In the console:

| Key | Command |
| --- | --- |
| `i`, `C` | `focusConsole`, `clearConsole` |

In the debugger:

| Key | Command |
| --- | --- |
| `c` | `send:F8` |
| `n`, `s`, `S` | `send:F10`, `send:F11`, `send:Shift-F11` |
| `b` | `send:Ctrl-B` |

`send:Ctrl-B` stands for Cmd+B on macOS. In a text field of DevTools, such as the
console or the search of the tree, these keys are left alone, and Escape leaves the
field.

## Marks and sessions

They stay in the storage of the add-on, so that all pages share them. The parent
process asks its background page for them with `Surfingkeys.askAddon`. A mark is only
opened through `jumpToMark`, which checks the address and the position. It scrolls
as soon as the page is long enough, without waiting for the load to finish.

## Vim editor

`<Ctrl-i>` in the URL bar edits its text with Vim keys, as in the omnibar. Enter,
`:w` and `:wq` put the text back and show results for it, `:q` keeps the old text.
`api.cmap("<Ctrl-e>", "<Ctrl-i>")` adds another key, and mappings from
`api.aceVimMap` apply. The editor is the one bundled with the add-on, in a panel of the
browser with `native-pages/urlbar-editor.html` from `browser/extensions/surfingkeys/`.
It runs without the user's settings code, and web pages can't see it.

## Security

- Messages from content processes can only name a known command, with a count from
  1 to 100. A command also needs a real key press that the parent has seen in the
  selected tab of the active window; each press is good for one message.
- Events from page scripts are ignored through `isTrusted`.
- Hints on the browser window can reach buttons such as those of a permission prompt.
  A key that a document sends back for them only counts if the parent has itself seen
  the user type it within the last second.
- Hint labels are anonymous content, which pages can't observe.
- A command from a content process that needs a text, such as the name of a mark, gets
  one key from it at most, or 2000 characters to search for or to translate.
- The rows of the help are shown as text and are limited in number and length.
- A search alias can't add a search engine without the user's consent.
- Only the add-on's own pages can choose the settings file, and
  `readConfigFile` reads no other file, whatever a content process asks for.
- Patterns for single sites come from the user's settings and are run as regular
  expressions in the process of the page, once per document and on an address cut to
  2000 characters. The parent only compiles them.
- A content process that has been taken over can send another configuration. It can
  then give keys other meanings, but only those of the fixed commands, and each needs
  a key press of the user.

## Hooks in existing files

- `browser/components/moz.build`, `browser/extensions/moz.build`: the directories
- `browser/components/DesktopActorRegistry.sys.mjs`: the actor
- `browser/components/BrowserComponents.manifest`: startup and window lifecycle
- `browser/app/profile/firefox.js`: the pref
- `tools/rewriting/ThirdPartyPaths.txt`, `.prettierignore`: keep linters off the vendored code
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
`insertAnonymousContent`, dynamic results of the URL bar, and `BrowserCommands`.
