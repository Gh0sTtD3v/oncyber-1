// The models kit's KTX2 transcoder runs in a game's frame, whose
// Content-Security-Policy allows WebAssembly but not code built from
// strings ('wasm-unsafe-eval', no 'unsafe-eval'). Node's vm stands in for
// that policy: a context with string code generation off and wasm on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { encodeToKTX2 } from "ktx2-encoder";

const folder = new URL("../../kits/models/transcoder/", import.meta.url);
const script = readFileSync(new URL("basis_transcoder.js", folder), "utf8");
const wasm = readFileSync(new URL("basis_transcoder.wasm", folder));

/** basis_transcoder's format number for plain RGBA bytes. */
const RGBA32 = 13;

test("the vendored transcoder builds no code at runtime", () => {
    assert.doesNotMatch(script, /new Function/);
    assert.doesNotMatch(script, /\beval\(/);
});

test("the vendored transcoder decodes a KTX2 texture under the frame's policy", async () => {
    const context = vm.createContext(
        { WebAssembly, console, TextDecoder, setTimeout },
        { codeGeneration: { strings: false, wasm: true } }
    );
    // The stand-in policy holds: building code from a string is refused.
    assert.throws(() => vm.runInContext("new Function('return 1')()", context));
    vm.runInContext(`${script}\n;globalThis.BASIS = BASIS;`, context);
    const basis = await context.BASIS({ wasmBinary: wasm });
    basis.initializeBasis();

    const width = 8;
    const height = 8;
    const pixels = new Uint8Array(width * height * 4).fill(200);
    const log = console.log;
    console.log = () => {};
    let ktx2;
    try {
        ktx2 = await encodeToKTX2(new Uint8Array(1), {
            isUASTC: false,
            isKTX2File: true,
            generateMipmap: true,
            enableDebug: false,
            imageDecoder: async () => ({ data: pixels, width, height }),
        });
    } finally {
        console.log = log;
    }

    const file = new basis.KTX2File(new Uint8Array(ktx2));
    try {
        assert.ok(file.isValid());
        assert.equal(file.getWidth(), width);
        assert.ok(file.startTranscoding());
        const out = new Uint8Array(
            file.getImageTranscodedSizeInBytes(0, 0, 0, RGBA32)
        );
        assert.ok(file.transcodeImage(out, 0, 0, 0, RGBA32, 0, -1, -1));
        assert.equal(out.length, width * height * 4);
        // ETC1S is lossy: close to the grey it was given.
        for (const value of out) assert.ok(Math.abs(value - 200) <= 8);
    } finally {
        file.close();
        file.delete();
    }
});
