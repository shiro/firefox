# Surfingkeys built-in add-on

`extension/` is the Firefox build of
[Surfingkeys](https://github.com/brookhong/Surfingkeys) (MIT, see `LICENSE`).
It is generated: don't edit it. `upstream.json` records the commit it was built
from and the versions of the libraries bundled with it.

The Firefox build packages the directory as it is and needs neither npm nor the
network.

## Updating

Node 22.14 or newer and npm are needed.

```
git clone https://github.com/brookhong/Surfingkeys.git ../Surfingkeys
python3 browser/extensions/surfingkeys/update.py ../Surfingkeys --rev <commit>
```

The script exports that commit, applies `patches/*.patch`, builds it, changes the
manifest (add-on id, permissions, experiment API) and replaces
`extension/`. Surfingkeys has no lockfile, so a rebuild of the same commit can
pick up newer libraries.

If a patch no longer applies, fix it in a checkout and write it back with
`git diff > browser/extensions/surfingkeys/patches/<name>.patch`.

## What the patch changes

`patches/0001-connect-to-the-native-layer.patch`, with the experiment API in
`experiment-apis/`:

- claims the keys of a page and passes the key configuration to
  `browser/components/surfingkeys/`, see the README there
- adds `api.nativeCommand`
- adds `api.dmap`, `api.dunmap` and `api.dmapkey` for the keys of DevTools
- takes the keys in read-only fields, where nothing can be typed
- opens the URL bar in place of the omnibar where it can show the same
- passes the keys of a page to the browser for `?`, which shows them itself
- lets the browser read marks and sessions from the storage of the add-on
- passes on the sites that Surfingkeys is turned off for
- gets container tabs from the experiment API. The permission `contextualIdentities`
  would turn them on for every user
- loads settings from a local file, which Firefox lets no add-on do by itself
- makes the default search engine of Firefox the one of the omnibar
- removes three CSS lines that Firefox's test for style sheets rejects
- doesn't fetch an icon from each search engine when the omnibar is first shown

`patches/0002-keep-the-lines-of-rich-editors.patch` keeps the Vim editor from adding
empty lines in rich inputs such as the one of Slack.

`patches/0003-let-the-browser-show-the-hints.patch` hands the elements of `Hints.create`
to the browser, which draws the labels and takes their keys.

`patches/0004-take-the-motions-of-visual-mode-from-the-browser.patch` gives visual mode
the motions and text objects of `SurfingkeysMotions.sys.mjs`, and keeps the selection when
a search starts from visual mode.

`patches/0005-let-the-browser-show-short-messages.patch` replaces the banner of the add-on,
and says above what was copied that it was.
