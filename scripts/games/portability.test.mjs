import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkGameplay } from "./portability.mjs";

const manifest = {
    runtime: {
        entries: { game: "src/play.ts" },
        input: { jump: {}, duck: {} },
    },
};
const step = `import { move } from "../src/move.js";
export const action = "jump";
export default function step(state = { y: 0 }, input, seconds) {
    state.y += move(input.jump - input.duck) * seconds;
    return state;
}`;
const move = "export const move = (velocity: number) => velocity * 3;";

function game(t) {
    const root = mkdtempSync(join(tmpdir(), "gameplay-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "test"));
    const write = (name, contents) => writeFileSync(join(root, name), contents);
    write("src/play.ts", 'import "./controls"; import "./ui.js";');
    write("src/ui.js", "document.getElementById('clock');");
    write("src/controls.js", 'export { move } from "./move.ts";');
    write("src/move.ts", move);
    return {
        write,
        run: () => checkGameplay(root, manifest),
        fails(message) {
            const result = checkGameplay(root, manifest);
            assert.equal(result.status, "failed");
            assert.match(result.findings[0].message, message);
        },
    };
}

test("a real nested TS rule replays in isolation without importing the UI", (t) => {
    const { write, run, fails } = game(t);
    fails(/Add test\/gameplay/);
    write("test/gameplay.mjs", step);
    assert.deepEqual(run(), { status: "passed", findings: [] });
    write("src/play.ts", 'import "./ui.js";');
    fails(/share no local module/);
});

test("missing actions, ignored input and a test with no shared rule fail", (t) => {
    const { write, fails } = game(t);
    write("test/gameplay.mjs", step.replace('"jump"', '"start"'));
    fails(/declared action/);
    write("test/gameplay.mjs", step.replace("input.jump", "0"));
    fails(/no effect/);
    write(
        "test/gameplay.mjs",
        step.replace(/^import .+;/, "const move = () => 1;")
    );
    fails(/share no local module/);
});

test("the rules cannot rely on browser globals, Node services or a browser-only import", (t) => {
    const { write, fails } = game(t);
    write("test/gameplay.mjs", step);
    for (const api of [
        "document",
        "fetch",
        "process",
        "localStorage",
        "requestAnimationFrame",
    ]) {
        write("src/move.ts", move.replace("velocity * 3", api + ".value"));
        fails(
            api === "process"
                ? /process is not defined/
                : new RegExp("uses " + api)
        );
    }
    write("src/move.ts", 'import "./ui.js";' + move);
    fails(/Gameplay helpers cannot import src\/ui/);
    write("src/move.ts", 'import "node:fs";' + move);
    fails(/node:fs/);
});

test("the next step cannot depend on module state lost during restoration", (t) => {
    const { write, fails } = game(t);
    write("test/gameplay.mjs", step);
    write(
        "src/move.ts",
        "let n = 0; export const move = (v: number) => v + n++;"
    );
    fails(/after JSON restore differs/);
    write("src/move.ts", move);
    write("test/gameplay.mjs", step.replace("y: 0", "y: Math.random()"));
    fails(/not repeatable/);
    for (const value of ["NaN", "undefined", "Infinity", "new Map()"]) {
        write(
            "test/gameplay.mjs",
            step.replace("y: 0", "y: 0, lost: " + value)
        );
        fails(/loses data/);
    }
});
