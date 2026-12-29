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
manifest (add-on id, `mozillaAddons` permission) and replaces
`extension/`. Surfingkeys has no lockfile, so a rebuild of the same commit can
pick up newer libraries.

If a patch no longer applies, fix it in a checkout and write it back with
`git diff > browser/extensions/surfingkeys/patches/<name>.patch`.
