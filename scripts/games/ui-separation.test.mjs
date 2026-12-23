import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { portability, checkGameplay } from "./portability.mjs";

const entry = `import { createUi as createPanel } from "./ui";
import { step } from "./logic/ride.js";
const panel = createPanel({ onChange: (action) => step(action) });
panel.show({ active: true });`;
const view = `import tree from './ui.html?raw';
import style from './ui.css?inline';
export function createUi({ onChange }) {
    document.body.innerHTML = tree;
    return { show(props) { document.title = String(props.active); } };
}`;

function project(t) {
    const folder = mkdtempSync(join(tmpdir(), "game-interface-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const root = join(folder, "host");
    const write = (name, text) => {
        const file = join(root, name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
    };
    const scan = () => portability(root, {});
    write("src/game.js", entry);
    write("src/logic/ride.ts", "export const step = (input: number) => input;");
    write("src/ui.js", view);
    return { root, write, scan };
}

test("game calls the UI, actions flow back and no presentation code runs in the scanner", (t) => {
    const { write, scan } = project(t);
    write("src/ui.js", view + "throw Error('browser only');");
    write(
        "src/game.js",
        entry +
            `
        import "./world.js";
        import "./platform/services";
        import "./renderer.js";
        import "./math.js";
        const text = 'window.innerHeight or a < b';
        const paint = '#include <color_pars_vertex>';
        const wgsl = 'fn read(p: vec3<f32>) -> vec3<f32> { return p; }';
        // document.querySelector, <div>, .hud { color: red }
        function local(window) { return window.value + house.window.styleId; }
    `
    );
    write(
        "src/math.js",
        "import './game.js'; export const add = (x,y) => x+y;"
    );
    write("src/world.js", "document.createElement('canvas').getContext('2d')");
    write("src/platform/services.ts", "window.setTimeout(callback);");
    write("src/renderer.js", "canvas.getContext('webgpu');");
    const result = scan();
    assert.deepEqual(result.findings, []);
    assert.equal(result.uiSeparation, "passed");
    assert.deepEqual(result.reachable, [
        "src/game.js",
        "src/logic/ride.ts",
        "src/math.js",
    ]);
});

test("HTML, styles and browser lookups cannot move to a gameplay helper", (t) => {
    const { write, scan } = project(t);
    write("src/game.js", entry + '\nexport * from "./misc/index";');
    write(
        "src/misc/index.ts",
        'export const open = () => import("@/helper.ts");'
    );
    for (const code of [
        'import "./layout.css";',
        'import sheet from "pkg/app.scss?inline";',
        'import("./page.html?raw");',
        'require("./page.css");',
        'new URL("./panel.css", import.meta.url);',
        "const el = '<button>Play</button>';",
        "const row = `<span>${name}</span>`;",
        "const styles = '.score { color: red }';",
        "const active = el?.textContent;",
        "const size = dialog.getBoundingClientRect();",
        "const chosen = event.currentTarget.value;",
        "const login = globalThis['document'];",
        "const { document: tree } = globalThis;",
        "const text = `lap ${window.location}`;",
        "const alias = document;",
        "const { innerHTML } = card;",
        "node.style.display = 'none';",
        "import(unknownPath);",
    ]) {
        write("src/helper.ts", "// racing HUD\n" + code);
        const result = scan();
        assert.equal(result.uiSeparation, "failed", code);
        assert.match(result.findings[0].message, /src\/helper\.ts:2 /, code);
    }
    write("src/helper.ts", "import './hud.tsx';");
    write("src/hud.tsx", "export const hud = <div />;");
    assert.match(scan().findings[0].message, /hud.tsx:1/);
});

test("presentation handles are write-only, including aliases, destructuring, selectors and returned values", (t) => {
    const { write, scan } = project(t);
    for (const attempt of [
        "if (panel.open) start();",
        "if (panel.read()) start();",
        "const chosen = panel.getChoice();",
        "const read = () => panel.active();",
        "const { selected } = panel;",
        "const next = panel; next.show(true);",
        "const enabled = createPanel().read();",
        "import { selection } from './ui';",
        "export * from './ui';",
        "render(panel);",
    ]) {
        write("src/game.js", entry + "\n" + attempt);
        assert.equal(scan().findings[0]?.code, "UI_SEPARATION", attempt);
    }
    write("src/game.js", entry);
    write("src/logic/ride.ts", "import '../ui.js';");
    assert.match(scan().findings[0].message, /cannot import src\/ui/);
});

test("UI cannot import rules or the game through a barrel, or inline templates", (t) => {
    const { write, scan } = project(t);
    write("src/ui.js", view + "import './ui/barrel';");
    for (const name of ["../game", "../logic/ride"]) {
        write("src/ui/barrel.ts", `export * from "${name}";`);
        assert.match(scan().findings[0].message, /UI imports gameplay/);
    }
    write("src/ui/barrel.ts", "import type { Score } from '../logic/ride';");
    assert.deepEqual(scan().findings, []);
    for (const content of ["'<button>'", "'.hud { display: grid }'"]) {
        write("src/ui.js", view + "const layout = " + content);
        assert.equal(scan().findings[0]?.code, "UI_SEPARATION");
    }
});

test("a shared parent package is scanned, a type import and unrelated files are ignored", (t) => {
    const { write, scan } = project(t);
    write("../package.json", "{}");
    write("src/game.js", entry + '\nimport "../../src/park.ts";');
    write("../src/park.ts", "import type { Badge } from './hud';");
    write("../src/hud.ts", "document.title = 'HUD';");
    assert.deepEqual(scan().findings, []);
    write("../src/park.ts", "export * from './hud';");
    assert.match(
        scan().findings[0].message,
        /\.\.\/src\/hud.ts:1 uses document/
    );
});

test("a test cannot qualify by sharing only a UI helper", (t) => {
    const { write, root } = project(t);
    write("src/ui.js", view + "import './format.js';");
    write("src/format.js", "export const format = n => n.toString();");
    write(
        "test/gameplay.mjs",
        `import {format} from '../src/format.js';
        export const action = 'jump';
        export default (state,input) => ({ label: format(input.jump) });`
    );
    const result = checkGameplay(root, { runtime: { input: { jump: {} } } });
    assert.equal(result.status, "failed");
    assert.match(result.findings[0].message, /share no local module/);
});

test("a nested host can replay a shared rule from the verified import graph", (t) => {
    const { write, root } = project(t);
    write("../package.json", "{}");
    write("src/game.js", 'import "../../src/ride.ts";');
    write("../src/ride.ts", "export const next = (v: number) => v+1;");
    write(
        "test/gameplay.mjs",
        `import {next} from '../../src/ride.ts';
        export const action = 'jump';
        export default (state={y:0},input) => ({ y: input.jump ? next(state.y) : 0 });`
    );
    assert.equal(
        checkGameplay(root, { runtime: { input: { jump: {} } } }).status,
        "passed"
    );
    write("src/game.js", "export {};");
    assert.equal(
        checkGameplay(root, { runtime: { input: { jump: {} } } }).status,
        "failed"
    );
});
