// Lantern Tag's interface: what it is made of and how it behaves. How it
// looks is ui.css. The game never reaches into the page: it says what is
// true (the screen, the count, the time left, how the round went) and the
// interface draws it, with the motion that makes it this game's own. A
// caught lantern's light flies to the count, the clock burns down like a
// wick, the round's total counts itself up.
//
// Both files belong to the game's live entry (src/game.js imports this
// one), so a live draft (`oncyber live`) restyles the interface in place.
import {
    bindNumber,
    burst,
    enter,
    fly,
    installSprings,
    leave,
    meter,
    pop,
    roll,
    setState,
    stagger,
} from "@oncyber/game-ui/juice";
import css from "./ui.css?inline";

// The lantern on its post: a hat over an eight-sided lamp, as world.js
// builds it. The one icon of the game, drawn once and used everywhere.
const ART = `
<svg class="art" aria-hidden="true">
    <symbol id="lt-lamp" viewBox="0 0 40 48">
        <path d="M20 4 37 15H3Z" fill="var(--lamp-hat)" stroke="var(--night-0)" stroke-width="3" stroke-linejoin="round"/>
        <path d="M20 15 7 30h13Z" fill="var(--lamp-a)"/>
        <path d="M20 15l13 15H20Z" fill="var(--lamp-b)"/>
        <path d="M7 30l13 15V30Z" fill="var(--lamp-b)"/>
        <path d="M33 30 20 45V30Z" fill="var(--lamp-c)"/>
        <path d="M20 15l13 15-13 15L7 30Z" fill="none" stroke="var(--night-0)" stroke-width="3" stroke-linejoin="round"/>
    </symbol>
</svg>`;
const lamp = (lit) =>
    `<svg class="lamp${
        lit ? " lit" : ""
    }" viewBox="0 0 40 48" aria-hidden="true"><use href="#lt-lamp"/></svg>`;

// Every piece the page measures against its safe areas is marked
// `data-hud` (docs/games/safe-area.md). Those boxes rest where they are;
// what moves is inside them.
const MARKUP = `${ART}
<section class="screen" id="title">
    <div class="title" data-hud="title-card">
        <div class="title__lamp">${lamp(true)}</div>
        <p class="eyebrow">A night-time courtyard</p>
        <h1 class="logo"></h1>
        <p class="title__text">
            Lanterns light up around the courtyard. Walk to one to catch it
            before it fades. A round lasts 90 seconds.
        </p>
        <div class="actions">
            <button class="btn" id="title-lobby" hidden>Lobby</button>
            <button class="btn btn--go" id="title-go">
                <kbd class="key" data-key="interact"></kbd>Step into the
                courtyard
            </button>
        </div>
    </div>
</section>

<div class="hud" id="hud">
    <div id="score" data-hud="score">
        <div class="plaque tally">
            ${lamp(true)}
            <b class="tally__count" id="score-value">0</b>
        </div>
        <div class="plaque clock" id="time" data-state="calm">
            <svg class="clock__ring" viewBox="0 0 44 44" aria-hidden="true">
                <circle class="clock__track" cx="22" cy="22" r="18"/>
                <circle class="clock__left" cx="22" cy="22" r="18" pathLength="100"/>
                <g class="clock__head"><circle cx="22" cy="4" r="3"/></g>
            </svg>
            <b class="clock__text" id="time-value">1:30</b>
        </div>
    </div>
    <div id="board" data-hud="board"></div>
    <p id="notice" data-hud="notice" role="status"></p>
    <div class="buttons" id="arrival-row" data-hud="arrival-row">
        <button class="btn btn--small" id="lobby">Lobby</button>
        <button class="btn btn--small" id="avatar" hidden>Avatar</button>
        <button class="btn btn--small btn--go" id="start">
            <kbd class="key" data-key="interact"></kbd>Start a round
        </button>
    </div>
    <div class="buttons" id="match-row" data-hud="match-row">
        <button class="btn btn--small" id="leave-round">Leave round</button>
    </div>
    <p id="hint" data-hud="hint"></p>
</div>

<section class="screen" id="menu">
    <div class="card" data-hud="menu-card">
        <div class="card__body">
            <h2 class="card__title">Start a round</h2>
            <p class="card__text" id="menu-text"></p>
            <div class="options" id="options"></div>
            <div class="actions">
                <button class="btn" id="menu-back">Back</button>
                <button class="btn btn--go" id="menu-go">
                    <kbd class="key" data-key="interact"></kbd>Start
                </button>
            </div>
        </div>
    </div>
</section>

<section class="screen" id="results">
    <div class="card card--results" data-hud="results-card">
        <span class="ribbon">Round over</span>
        <div class="card__body">
            <div class="total">${lamp(true)}<b id="results-count">0</b></div>
            <h2 class="card__title" id="results-title"></h2>
            <p class="best" id="results-best"></p>
            <div class="rows" id="results-board"></div>
            <div class="actions">
                <button class="btn" id="results-lobby">Lobby</button>
                <button class="btn btn--go" id="results-done">
                    <kbd class="key" data-key="interact"></kbd>Back to the
                    courtyard
                </button>
            </div>
        </div>
    </div>
</section>`;

// What sparks are made of: the palette's light (ui.css).
const LIGHT = ["var(--glow-hi)", "var(--glow)", "var(--paper)"];

/** How a key is written on a key cap: "KeyE" is E, "ShiftLeft" is Shift. */
const keyName = (code) =>
    String(code ?? "")
        .replace(/^Key|^Digit/, "")
        .replace(/^(Shift|Control|Alt|Meta)(Left|Right)$/, "$1")
        .replace(/^Arrow(\w+)$/, "$1");

/**
 * Make the interface. `name` is the game's, drawn as the title's logo.
 * `actions` is what its buttons do (the game's own functions, by name)
 * and `sound(name, step)`, called where its motion wants a sound. `keys`
 * is the first key bound to each action, as game.json declares them.
 * `signal` ends its listeners with the game.
 */
export function createUi({ signal, name = "", actions = {}, keys = {} }) {
    const style = document.createElement("style");
    style.dataset.ui = "";
    style.textContent = css;
    const root = document.createElement("div");
    root.id = "ui";
    root.innerHTML = MARKUP;
    // A live draft makes the game again in the same page: what the version
    // before left goes, this one's takes its place.
    for (const old of document.querySelectorAll("#ui, style[data-ui]"))
        old.remove();
    document.head.append(style);
    document.body.append(root);
    // The kit's springs, for the transitions ui.css draws.
    installSprings(root);

    const $ = (selector) => root.querySelector(selector);
    // The game's name as its logo, a word at a time: each is outlined on
    // its own, and the last one is lit.
    const logo = $("#title .logo");
    logo.setAttribute("aria-label", name);
    logo.replaceChildren(
        ...name
            .trim()
            .split(/\s+/)
            .map((word) => {
                const span = document.createElement("span");
                span.dataset.text = span.textContent = word;
                return span;
            })
    );
    // Keys are named where there is a keyboard; a touch screen has the
    // runtime's stick and buttons.
    const keyboard = !matchMedia("(pointer: coarse)").matches;
    const timers = new Set();
    const later = (ms, run) => {
        const id = setTimeout(() => {
            timers.delete(id);
            if (!signal?.aborted) run();
        }, ms);
        timers.add(id);
        return id;
    };
    const sound = (name, step) => actions.sound?.(name, step);

    for (const [selector, action] of [
        ["#title-go", "enter"],
        ["#title-lobby", "lobby"],
        ["#lobby", "lobby"],
        ["#results-lobby", "lobby"],
        ["#avatar", "avatar"],
        ["#start", "menu"],
        ["#menu-back", "back"],
        ["#menu-go", "start"],
        ["#leave-round", "leave"],
        ["#results-done", "done"],
    ])
        $(selector).addEventListener("click", () => actions[action]?.(), {
            signal,
        });
    // Every button answers the finger with a sound, before it does anything.
    root.addEventListener(
        "pointerdown",
        (event) => event.target.closest?.("button") && sound("press"),
        { signal }
    );
    // A key cap names the key game.json binds; with none bound it goes.
    for (const cap of root.querySelectorAll("kbd[data-key]")) {
        const name = keyName(keys[cap.dataset.key]);
        if (name) cap.textContent = name;
        else cap.remove();
    }

    // ------------------------------------------------------------- screens

    let current = "";
    let round = null; // what the round-over card counts up to
    let stopRoll = () => {};

    /**
     * Show a screen: title, arrival, menu, match or results. `boot` shows
     * none: while the game loads, the page shows the progress it reports.
     */
    function screen(next, { party = false } = {}) {
        const before = current;
        current = next;
        document.body.dataset.screen = next;
        document.body.classList.toggle("party", next === "match" && party);
        for (const id of ["title", "menu", "results"])
            $(`#${id}`).classList.toggle("show", id === next);
        $("#hud").classList.toggle(
            "show",
            next === "arrival" || next === "match"
        );
        if (next === before) return;
        stopRoll();
        root.querySelector(".sky")?.remove();
        arrive(next);
    }

    /** How each screen comes in. */
    function arrive(next) {
        if (next === "title") {
            enter($(".title__lamp"), {
                from: "above",
                distance: 60,
                spring: "bounce",
            });
            stagger($("#title .logo").children, { each: 110, delay: 120 });
            stagger([$(".eyebrow"), $(".title__text"), $("#title .actions")], {
                each: 80,
                delay: 320,
            });
            sky($("#title"), 5);
        } else if (next === "arrival") {
            hint(
                keyboard
                    ? [
                          [["up", "left", "down", "right"], "Walk"],
                          [["run"], "Run"],
                          [["jump"], "Jump"],
                          [["interact"], "Start a round"],
                      ]
                    : "Walk around, then start a round"
            );
            stagger($("#arrival-row").children, {
                from: "above",
                distance: 10,
                each: 60,
            });
            enter($("#hint"), { distance: 10 });
        } else if (next === "menu") {
            enter($("#menu .card"), { distance: 12 });
            stagger($("#options").children, { each: 70, delay: 90 });
        } else if (next === "match") {
            pending = 0;
            hint("Walk up to a lit lantern to catch it", 7000);
            stagger($("#score").children, {
                from: "left",
                distance: 10,
                each: 80,
            });
            enter($("#leave-round"), { from: "above", distance: 10 });
            enter($("#hint"), { distance: 10 });
        } else if (next === "results") {
            celebrate();
        }
    }

    // ---------------------------------------------------------------- HUD

    /**
     * What to do, at the bottom: a sentence, or keys with what they do
     * (`[[actions], words]`). With `ms` it leaves after that long.
     */
    let hintTimer = 0;
    function hint(content, ms = 0) {
        const line = $("#hint");
        clearTimeout(hintTimer);
        timers.delete(hintTimer);
        if (typeof content === "string") line.textContent = content;
        else
            line.replaceChildren(
                ...content.map(([names, words]) => {
                    const part = document.createElement("span");
                    for (const name of names) {
                        const cap = document.createElement("kbd");
                        cap.className = "key";
                        cap.textContent = keyName(keys[name]);
                        part.append(cap);
                    }
                    part.append(words);
                    return part;
                })
            );
        line.classList.add("show");
        if (ms)
            hintTimer = later(ms, () =>
                leave(line).then(() => line.classList.remove("show"))
            );
    }

    /** Something happened: said at the top for a few seconds. */
    let noticeTimer = 0;
    function notice(text) {
        const slip = $("#notice");
        clearTimeout(noticeTimer);
        timers.delete(noticeTimer);
        slip.textContent = text;
        slip.classList.add("show");
        enter(slip, { from: "above", distance: 10, spring: "bounce" });
        noticeTimer = later(4000, () =>
            leave(slip, { to: "above" }).then(() =>
                slip.classList.remove("show")
            )
        );
    }

    // The count of lanterns. A caught lantern's light flies to it first,
    // and the number changes when the light lands.
    const icon = $("#score .lamp");
    const count = $("#score-value");
    let caughtSoFar = 0;
    let pending = 0; // lights still in the air
    const showCount = bindNumber(count, {
        pop: 1.5,
        onRise() {
            pop(icon, { scale: 1.45, spring: "bounce" });
            burst(icon, { colors: LIGHT, shape: "spark", count: 9, size: 9 });
            plusOne();
        },
    });
    const drawCount = () => showCount(Math.max(0, caughtSoFar - pending));

    /** The visitor's count, as often as the game likes. */
    function score(value) {
        caughtSoFar = value;
        drawCount();
    }

    /** The visitor caught a lantern that was at `from` (a point of the window, or null). */
    function caught(from) {
        if (current !== "match") return;
        pending++;
        void fly(from, icon, { node: mote(), duration: 480 }).then(() => {
            pending = Math.max(0, pending - 1);
            drawCount();
        });
    }
    /** A mote of light: what flies from the lantern to the count. */
    function mote() {
        const light = document.createElement("i");
        light.className = "mote";
        return light;
    }
    function plusOne() {
        const plus = document.createElement("span");
        plus.className = "plus";
        plus.textContent = "+1";
        count.parentElement.append(plus);
        const rising = plus.animate?.(
            {
                translate: ["-50% 0", "-50% -34px"],
                opacity: [1, 1, 0],
            },
            { duration: 700, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" }
        );
        if (rising) rising.onfinish = () => plus.remove();
        else plus.remove();
    }

    // The clock: the share of the round left drives the arc (ui.css reads
    // `--value`), the seconds drive its words and its state.
    const clock = $("#time");
    const clockText = $("#time-value");
    const setShare = meter(clock);
    let second = -1;

    /** `left` of `total` seconds to play, as often as the game likes. */
    function time(left, total) {
        setShare(total > 0 ? left / total : 0);
        const seconds = Math.max(0, Math.ceil(left));
        if (seconds === second) return;
        second = seconds;
        const low = seconds <= 10;
        clockText.textContent = low
            ? String(seconds)
            : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(
                  2,
                  "0"
              )}`;
        const changed = setState(
            clock,
            seconds <= 5 ? "last" : low ? "low" : "calm"
        );
        if (changed && low) pop(clock, { scale: 1.3, spring: "bounce" });
        else if (seconds <= 5) pop(clockText, { scale: 1.5 });
    }

    function row({ rank, name, value, current: mine, gone }) {
        const line = document.createElement("div");
        line.className = "row";
        if (mine) line.setAttribute("aria-current", "true");
        for (const [part, text] of [
            ["rank", rank],
            ["name", gone ? `${name} (left)` : name],
            ["value", value],
        ]) {
            const span = document.createElement("span");
            span.className = `row__${part}`;
            span.textContent = String(text);
            line.append(span);
        }
        return line;
    }

    /** Who has caught how many, in a round played together. */
    function board(rows) {
        $("#board").replaceChildren(...rows.map(row));
    }

    // --------------------------------------------------------------- menu

    /** The ways to play: `options` are `{ id, label, note }`. */
    function menu({ text, options, focus: at = 0 }) {
        $("#menu-text").textContent = text;
        $("#options").replaceChildren(
            ...options.map((option, index) => {
                const item = document.createElement("button");
                item.className = "option";
                item.dataset.option = option.id;
                item.innerHTML = `${lamp(
                    false
                )}<span><span class="option__name"></span><span class="option__note"></span></span>`;
                item.querySelector(".option__name").textContent = option.label;
                item.querySelector(".option__note").textContent = option.note;
                item.addEventListener(
                    "click",
                    () => actions.choose?.(option.id, index),
                    { signal }
                );
                return item;
            })
        );
        focus(at);
    }

    /** Which option the keys are on: its lantern is lit. */
    function focus(index) {
        [...$("#options").children].forEach((item, at) => {
            item.toggleAttribute("data-focus", at === index);
            item.querySelector(".lamp").classList.toggle("lit", at === index);
        });
    }

    // ------------------------------------------------------------ results

    /**
     * How the round went: `title` in words, `count` the visitor's
     * lanterns, `rows` the board, `best` their best round in words and
     * whether this round `beat` it.
     */
    function results({ title, count: total, rows, best, beat }) {
        round = { total, beat };
        $("#results-title").textContent = title;
        $("#results-count").textContent = String(total);
        $("#results-board").replaceChildren(...rows.map(row));
        const line = $("#results-best");
        line.textContent = best;
        setState(line, beat ? "new" : "kept");
    }

    /** The round-over card: the total counts up, then the rest follows. */
    function celebrate() {
        const total = round?.total ?? 0;
        const number = $("#results-count");
        const counting = Math.min(1300, 300 + total * 80);
        enter($("#results .card"), { distance: 12 });
        enter($("#results .ribbon"), { from: "scale", delay: 140 });
        let step = 0;
        stopRoll = roll(number, total, {
            duration: counting,
            onStep() {
                pop(number, { scale: 1.14 });
                sound("count", step++);
            },
        });
        stagger($("#results-board").children, { each: 70, delay: 200 });
        if (!round?.beat) return;
        // A new best lands after the count, with a burst and lights
        // rising behind the card.
        const stamp = $("#results-best");
        enter(stamp, { from: "scale", spring: "bounce", delay: counting });
        later(counting + 120, () => {
            if (current !== "results") return;
            sound("best");
            burst(stamp, {
                colors: [...LIGHT, "var(--ember)"],
                shape: "spark",
                count: 16,
                distance: 90,
                size: 11,
            });
            sky($("#results"), 9);
        });
    }

    /** Sky lanterns drifting up behind what a screen holds. */
    function sky(behind, lights) {
        const air = document.createElement("div");
        air.className = "sky";
        for (let i = 0; i < lights; i++) {
            const light = document.createElement("i");
            light.style.left = `${6 + ((i * 97) % 88)}%`;
            light.style.animationDuration = `${9 + ((i * 5) % 7)}s`;
            light.style.animationDelay = `${-((i * 3.7) % 9)}s`;
            light.style.setProperty("--drift", `${((i * 53) % 90) - 45}px`);
            air.append(light);
        }
        behind.prepend(air);
    }

    return {
        screen,
        notice,
        score,
        caught,
        time,
        board,
        menu,
        focus,
        results,
        /** The way back to the lobby exists only inside the page. */
        lobby: (there) => ($("#title-lobby").hidden = !there),
        /** Changing avatar is the page's: no page, no button. */
        avatar: (there) => ($("#avatar").hidden = !there),
        dispose() {
            for (const id of timers) clearTimeout(id);
            timers.clear();
            stopRoll();
        },
    };
}
