// The game sends values to display and callbacks for buttons. Only the
// interface owns the DOM. Import the layout and styles here so a live
// draft replaces all three files together.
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
import markup from "./ui.html?raw";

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
    root.innerHTML = markup;
    // A live draft makes the game again in the same page: what the version
    // before left goes, this one's takes its place.
    for (const old of document.querySelectorAll("#ui, style[data-ui]"))
        old.remove();
    document.head.append(style);
    document.body.append(root);
    // The kit's springs, for the transitions ui.css draws.
    installSprings(root);

    const $ = (selector) => root.querySelector(selector);
    const clone = (selector) =>
        $(selector).content.firstElementChild.cloneNode(true);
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
        const line = clone("#row-template");
        if (mine) line.setAttribute("aria-current", "true");
        line.querySelector(".row__rank").textContent = String(rank);
        line.querySelector(".row__name").textContent = gone
            ? `${name} (left)`
            : String(name);
        line.querySelector(".row__value").textContent = String(value);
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
                const item = clone("#option-template");
                item.dataset.option = option.id;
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
        lobby(there) {
            $("#title-lobby").hidden = !there;
        },
        /** Changing avatar is the page's: no page, no button. */
        avatar(there) {
            $("#avatar").hidden = !there;
        },
        dispose() {
            for (const id of timers) clearTimeout(id);
            timers.clear();
            stopRoll();
        },
    };
}
