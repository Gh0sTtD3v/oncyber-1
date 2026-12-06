import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
    STARTER,
    STARTER_MARKS,
    lookOf,
    menuScreens,
    palette,
    plainReport,
    shapes,
    starterMarks,
    starterReport,
    typeface,
} from "./interface-check.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const el = (tag, props = {}, children = []) => ({
    tag,
    id: "",
    classes: [],
    role: "",
    hidden: false,
    href: false,
    type: "",
    ...props,
    children,
});
const button = (classes = []) => el("button", { classes });

test("a block with two or more controls is a menu screen", () => {
    const body = el("body", {}, [
        el("canvas"),
        el("div", { id: "title" }, [el("nav", {}, [button(), button()])]),
        el("div", { id: "hud" }, [button()]),
    ]);
    assert.deepEqual(menuScreens(body), [
        { name: "#title", controls: 2, plain: false },
    ]);
});

test("a screen built from the kit's plain elements is named", () => {
    const body = el("body", {}, [
        el("div", { id: "setup" }, [
            el("div", { classes: ["oui-panel"] }, [
                button(["oui-button"]),
                button(["oui-button"]),
            ]),
        ]),
        el("div", { id: "pause" }, [button(["pill"]), button(["pill"])]),
    ]);
    const { screens, warnings } = plainReport([body]);
    assert.deepEqual(
        screens.map((s) => [s.name, s.plain]),
        [
            ["#setup", true],
            ["#pause", false],
        ]
    );
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].code, "UI_PLAIN");
    assert.match(warnings[0].message, /1 of 2 .*#setup/);
    assert.match(warnings[0].message, /docs\/games\/interface\.md/);
});

test("a game with screens of its own gets no warning", () => {
    const body = el("body", {}, [
        el("div", { id: "ui" }, [
            el("section", { id: "title" }, [button(["btn"]), button(["btn"])]),
            el("section", { id: "menu" }, [
                // The kit's layout helpers carry no look.
                el("div", { classes: ["oui-stack"] }, [button(), button()]),
            ]),
        ]),
    ]);
    const { screens, warnings } = plainReport([body]);
    assert.deepEqual(
        screens.map((s) => s.name),
        ["#title", "#menu"]
    );
    assert.deepEqual(warnings, []);
});

test("a class that only starts like the kit's does not count", () => {
    const body = el("body", {}, [
        el("div", { id: "menu" }, [
            button(["oui-buttonish"]),
            button(["oui-panels"]),
        ]),
    ]);
    assert.equal(menuScreens(body)[0].plain, false);
});

test("aria-hidden blocks, canvases and hidden inputs are not menus", () => {
    const body = el("body", {}, [
        el("div", { classes: ["touch-pad"], hidden: true }, [
            button(["oui-button"]),
            button(["oui-button"]),
            button(),
        ]),
        el("form", {}, [el("input", { type: "hidden" }), button()]),
    ]);
    assert.deepEqual(menuScreens(body), []);
    assert.deepEqual(plainReport([body]).warnings, []);
});

test("a single wrapper is stepped through to the screens inside", () => {
    const body = el("body", {}, [
        el("div", { id: "app" }, [
            el("section", { id: "lobby" }, [
                button(["oui-button"]),
                el("a", { href: true }),
            ]),
            el("section", { id: "settings" }, [
                el("div", { role: "switch" }),
                el("select"),
            ]),
        ]),
    ]);
    assert.deepEqual(
        menuScreens(body).map((s) => [s.name, s.plain]),
        [
            ["#lobby", true],
            ["#settings", false],
        ]
    );
});

test("a lone screen is not mistaken for a wrapper", () => {
    const body = el("body", {}, [
        el("div", { id: "menu" }, [button(), button()]),
    ]);
    assert.deepEqual(
        menuScreens(body).map((s) => s.name),
        ["#menu"]
    );
});

test("every frame is reported, and no screens means no warning", () => {
    const game = el("body", {}, [el("canvas")]);
    const ui = el("body", {}, [
        el("div", { classes: ["tray"] }, [
            button(["oui-button"]),
            button(["oui-button"]),
        ]),
    ]);
    assert.deepEqual(plainReport([game]).warnings, []);
    assert.match(plainReport([game, ui]).warnings[0].message, /\.tray/);
});

test("the page that explains it is named the way the reader opens it", () => {
    const body = el("body", {}, [
        el("div", { id: "menu" }, [
            button(["oui-button"]),
            button(["oui-button"]),
        ]),
    ]);
    assert.match(
        plainReport([body], "`npx oncyber docs interface`").warnings[0].message,
        /\(`npx oncyber docs interface`\)$/
    );
});

// The starter's look, cut down: a palette, a typeface, an icon.
const STARTER_LOOK = {
    styles: `
/* The night, the paper, the light: #123456 is only a note. */
#ui {
    --night-0: #0a0d24; /* outlines */
    --night-1: #141A45;
    --glow: #ffc04d;
    --paper: #fff2d2;
    --font: "Fredoka", ui-rounded, system-ui, sans-serif;
    color: #fff;
}
.btn {
    border-radius: 18px;
    box-shadow: 0 5px 0 var(--night-0), 0 0 0 2px #000;
}
`,
    markup: `
<symbol id="lamp" viewBox="0 0 40 48">
    <path d="M20 4 37 15H3Z" fill="var(--hat)"/>
    <path fill="none" d="M20 15l13 15-13 15L7 30Z"/>
    <path d='M7 30l13 15V30Z'/>
</symbol>`,
};
// A racing game's own.
const OWN_LOOK = {
    styles: `
#ui {
    --track: #1b1b1f;
    --flag: #e9ff3a;
    --font: "Chakra Petch", sans-serif;
}
.btn {
    border-radius: 4px;
    transform: skewX(-8deg);
    color: #FFF;
}
`,
    markup: `<svg viewBox="0 0 24 24"><path d="M2 4h20v16H2Z"/></svg>`,
};

test("a palette is the colours a look names, but white and black", () => {
    assert.deepEqual([...palette(STARTER_LOOK.styles)].sort(), [
        "#0a0d24",
        "#123456",
        "#141a45",
        "#ffc04d",
        "#fff2d2",
    ]);
    // One colour, however it is written.
    assert.deepEqual(
        [...palette("a { color: #ABC; background: #aabbcc; fill: #abc8 }")],
        ["#aabbcc", "#aabbcc88"]
    );
    assert.deepEqual([...palette("a { color: #fff; fill: #000000 }")], []);
    assert.deepEqual([...palette("")], []);
    assert.deepEqual([...palette(null)], []);
});

test("a typeface is the first family named that is not a system one", () => {
    assert.equal(typeface(STARTER_LOOK.styles), "Fredoka");
    assert.equal(
        typeface("p { font-family: system-ui, 'Baloo 2', sans-serif }"),
        "Baloo 2"
    );
    assert.equal(typeface("p { font-family: var(--font), Bungee }"), "Bungee");
    assert.equal(typeface("p { font-family: system-ui, sans-serif }"), null);
    // A note about a font names nothing.
    assert.equal(typeface('/* --font: "Fredoka" */ p { color: red }'), null);
    assert.equal(typeface(""), null);
});

test("the shapes are the outlines of the paths a look draws", () => {
    assert.deepEqual(
        [...shapes(STARTER_LOOK.markup)],
        ["M20 4 37 15H3Z", "M20 15l13 15-13 15L7 30Z", "M7 30l13 15V30Z"]
    );
    assert.deepEqual([...shapes('<path id="d" data-d="x"/>')], []);
    assert.deepEqual([...shapes("")], []);
});

test("a game that kept the starter's look is told which parts", () => {
    assert.deepEqual(
        starterMarks(STARTER_LOOK, STARTER_LOOK).map(({ mark }) => mark),
        ["palette", "typeface", "icon"]
    );
    // One colour changed and one shape redrawn: still Lantern Tag's.
    const { marks, warnings } = starterReport(
        STARTER_LOOK,
        {
            styles: STARTER_LOOK.styles.replace("#ffc04d", "#00ff00"),
            markup: STARTER_LOOK.markup.replace("M7 30l13 15V30Z", "M0 0h9"),
        },
        "`npx oncyber docs interface`"
    );
    assert.deepEqual(marks, ["palette", "typeface", "icon"]);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].code, "UI_STARTER");
    assert.match(
        warnings[0].message,
        /its palette \(4 of its 5 colours\), typeface \(Fredoka\) and icon \(2 of the 3 shapes it draws\)/
    );
    assert.match(warnings[0].message, /\(`npx oncyber docs interface`\)$/);
});

test("new colours alone are a recolouring, not a look", () => {
    const { marks, warnings } = starterReport(STARTER_LOOK, {
        styles: OWN_LOOK.styles.replace("Chakra Petch", "Fredoka"),
        markup: STARTER_LOOK.markup,
    });
    assert.deepEqual(marks, ["typeface", "icon"]);
    assert.equal(warnings.length, STARTER_MARKS - 1);
    assert.match(warnings[0].message, /its typeface \(Fredoka\) and icon/);
});

test("one thing kept on purpose is not the starter's look", () => {
    // The shelf's Fredoka is a fair choice for another game.
    const kept = starterReport(STARTER_LOOK, {
        ...OWN_LOOK,
        styles: OWN_LOOK.styles.replace("Chakra Petch", "Fredoka"),
    });
    assert.deepEqual(kept, { marks: ["typeface"], warnings: [] });
    // So is a lantern, in a game about lanterns.
    assert.deepEqual(
        starterReport(STARTER_LOOK, {
            ...OWN_LOOK,
            markup: STARTER_LOOK.markup,
        }),
        { marks: ["icon"], warnings: [] }
    );
});

test("a game with a look of its own is told nothing", () => {
    assert.deepEqual(starterReport(STARTER_LOOK, OWN_LOOK), {
        marks: [],
        warnings: [],
    });
});

test("with nothing to read on either side there is nothing to say", () => {
    for (const [starter, game] of [
        [STARTER_LOOK, null],
        [null, STARTER_LOOK],
    ])
        assert.deepEqual(starterReport(starter, game), {
            marks: null,
            warnings: [],
        });
    // A game laid out another way: no stylesheet of its own, no art.
    assert.deepEqual(starterReport(STARTER_LOOK, { styles: "", markup: "" }), {
        marks: [],
        warnings: [],
    });
    assert.equal(lookOf(join(repo, "games", "no-such-game")), null);
});

test("the starter has a look the check can read, and wears no plain one", () => {
    const folder = join(repo, "games", STARTER);
    const look = lookOf(folder);
    assert.ok(palette(look.styles).size >= 8, "a palette of its own");
    assert.ok(typeface(look.styles), "a typeface of its own");
    assert.ok(shapes(look.markup).size >= 3, "an icon of its own");
    // Held against itself, every mark is there: a copy of it is caught.
    assert.equal(starterReport(look, look).warnings[0].code, "UI_STARTER");
    // The starter's screens are its own classes, never the kit's.
    for (const file of ["src/ui.js", "src/ui.css", "index.html"])
        assert.doesNotMatch(
            readFileSync(join(folder, file), "utf8"),
            /\boui-/,
            file
        );
});

test("the repository's other games do not wear the starter's look", () => {
    const starter = lookOf(join(repo, "games", STARTER));
    for (const id of ["ace", "padel", "loop-rally"])
        assert.deepEqual(
            starterReport(starter, lookOf(join(repo, "games", id))).warnings,
            [],
            id
        );
});
