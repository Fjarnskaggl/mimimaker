# vendor

Third-party files the app serves itself, so it runs offline and from any
static host with no CDN. Copy this folder next to the page when you publish
(the Pages workflow does).

- `three/three.min.js`: three.js r128, byte-identical to npm `three@0.128.0`
  `build/three.min.js` (MIT, `three/LICENSE`). `src/render/three-loader.js`
  pins its sha512 hash; recompute it if you replace the file.
- `fonts/`: Bricolage Grotesque, Figtree and IBM Plex Mono as woff2, with
  `fonts.css` (SIL OFL 1.1, `fonts/OFL.txt`).
