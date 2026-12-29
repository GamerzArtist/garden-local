# Garden — local-first workspace

An independently implemented design study inspired by Eden by MONSTER13LIAR; not affiliated with Eden. This is a browser-local workflow for manually collected opportunities, drafts, research, strategy, and derived counts. No live AI, automated outreach, accounts, payments or tracking integrations are connected. Sample records are fictional. No account information from the reference site is included.

## Run locally
Requirements: Node.js 18+ (no npm installation or internet is required once files are downloaded).

- `npm start` serves only your loopback interface at `http://127.0.0.1:4185/app/`. Landing page: `http://127.0.0.1:4185/`.
- `npm test` runs the 14 local state regression tests.
- Optional `PORT=4186` (Windows PowerShell: `$env:PORT=4186`) if the port is occupied.
- Three.js renders animated original seed mascots where the device supports WebGL2; reduced motion, GPU failure or `?mascots=static` use a rendered fallback.
- Your data is stored in the browser for this exact local origin. Export your workspace via Settings. No server-side sync.

## Source
`dist/` is buildless editable source, `tests/` contains state tests, and `art-source/` contains editable Blender source and procedural renderer.

## Credits
Skins UI (MIT) Depth button, Depth progress and Clay card adapted from the pinned source d1afb4f87641621e1b1942d6fe10e389b27f542d: https://github.com/ksparth12/skins-ui/tree/d1afb4f87641621e1b1942d6fe10e389b27f542d/registry. The native CSS port is not the React component itself.
Three.js r180 (MIT) locally vendored: https://github.com/mrdoob/three.js.
Geist and Newsreader provided under their OFL notices in dist/assets. Landscape artwork: Thomas Cole, The Garden of Eden (1828), public-domain painting. Mascots are original, rendered from geometry, not from Eden's assets.
The original Garden code is prepared under the MIT license in LICENSE; the third-party notices and separate terms are retained. This repository provides the MIT-licensed implementation for local use, not a hosted marketing service.
