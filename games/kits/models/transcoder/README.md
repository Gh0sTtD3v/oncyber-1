# The KTX2 transcoder, built for a locked-down frame

`basis_transcoder.js` and `basis_transcoder.wasm` decode KTX2 (Basis
Universal) textures in a game's frame. They replace the copy three.js ships
because that copy builds its JavaScript bindings at runtime with
`new Function`, and a game's frame forbids that: its Content-Security-Policy
has `'wasm-unsafe-eval'` but not `'unsafe-eval'`
(`frontend/features/games/publish/networkPolicy.js`). With three's copy, no
KTX2 texture loads in a game.

These two files are inputs, not a cache: rebuild them only to take a newer
Basis Universal.

## How they were built (2026-12-10)

-   Basis Universal `c9891ef68870d5e9e46b4ba73a9d7be960e2a019`
    (github.com/BinomialLLC/basis_universal, Apache-2.0: `LICENSE`, `NOTICE`)
-   Emscripten 7.0.4 (emsdk `latest`)
-   `build.patch` applied: `#include <mutex>` that newer compilers need,
    and `INCOMING_MODULE_JS_API` so the glue still takes the
    `wasmBinary` three's KTX2Loader hands it.

```sh
git clone https://github.com/BinomialLLC/basis_universal && cd basis_universal
git checkout c9891ef68870d5e9e46b4ba73a9d7be960e2a019
git apply <this folder>/build.patch
source <emsdk>/emsdk_env.sh
webgl/build.sh transcoder -DNO_DYNAMIC_EXECUTION=ON
cp webgl/transcoder/build/basis_transcoder.{js,wasm} <this folder>/
```

Check the result: `grep -c "new Function" basis_transcoder.js` prints 0,
and `pnpm games:cli:test` (`games/cli/test/transcoder.test.mjs`) finds no
`new Function` or `eval(` in it, then decodes a KTX2 texture with it in a
Node `vm` context where code from strings is refused and WebAssembly is
allowed, the stand-in for the frame's policy. It is not a browser: the
frame itself is not loaded.
