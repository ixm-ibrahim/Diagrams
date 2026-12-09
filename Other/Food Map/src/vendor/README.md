# Vendored libraries

Third-party code that ships with the app, so the page never has to fetch
anything from another host.

## three.js 0.170.0 (MIT licence, `LICENSE-three.txt`)

| File here | Path in the npm package `three@0.170.0` | SHA-256 |
|---|---|---|
| `three.module.js` | `build/three.module.js` | `ce1fa418de16a19495a9f72495580e3015d7745c296d3ce0485897f902ddedfb` |
| `addons/controls/OrbitControls.js` | `examples/jsm/controls/OrbitControls.js` | `80efaadea4f8a636a65fb0bd08bfef62f3d93a0bb94e2e7500f23176c5c07f4e` |
| `LICENSE-three.txt` | `LICENSE` | `4c40a1ef62450b857c3b2aaf294936304cd552d965fbcd9d32d4c5bcf4ba4454` |

The files were downloaded from `https://unpkg.com/three@0.170.0/` and are
byte-identical to the same paths on `https://cdn.jsdelivr.net/npm/three@0.170.0/`.
They are not modified. The import map in `index.html` points `three` at
`three.module.js` and `three/addons/` at `addons/`, so the app's imports read
the same as they would against the package.

`tests/unit/boot-page.test.js` checks the hashes, and
`tests/e2e/boot-vendored-three.test.js` checks that the running app loads
these files and nothing from another host.

### Updating

1. Download the three paths above for the new version from both hosts and
   confirm the two copies of each file are identical.
2. Replace the files here, keeping the names.
3. Update the hashes in this file and in `tests/unit/boot-page.test.js`,
   and the version in the comment above the import map in `index.html`.

Only `OrbitControls.js` is used from the add-ons. Another add-on needs its
file added under `addons/` at the path it has under `examples/jsm/`.
