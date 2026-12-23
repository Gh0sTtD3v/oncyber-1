// The game supplies the name, clock values and button callbacks. Keeping
// layout and styles with this module lets a live draft replace all three.
import {
    enter,
    installSprings,
    meter,
    pop,
    setState,
} from "@oncyber/game-ui/juice";
import css from "./ui.css?inline";
import markup from "./ui.html?raw";

const clock = (s) => {
    const t = Math.max(0, Math.ceil(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

export function createUi({ signal, name = "", actions = {} }) {
    for (const old of document.querySelectorAll("#ui, style[data-ui]"))
        old.remove();
    const style = document.createElement("style");
    style.dataset.ui = "";
    style.textContent = css;
    const root = document.createElement("div");
    root.id = "ui";
    root.innerHTML = markup;
    document.head.append(style);
    document.body.append(root);
    installSprings(root);
    const $ = (s) => root.querySelector(s);
    $("#title-name").textContent = name;
    $("#sign-name").textContent = name;
    for (const [sel, action] of [
        ["#title-go", "enter"],
        ["#lobby", "lobby"],
        ["#avatar", "avatar"],
        ["#camera", "camera"],
    ])
        $(sel).addEventListener("click", () => actions[action]?.(), { signal });

    const sunLevel = meter($("#hud .sun-icon"));
    let phase = "";
    let shown = "";
    return {
        screen(next) {
            document.body.dataset.screen = next;
            $("#title").classList.toggle("show", next === "title");
            $("#hud").classList.toggle("show", next === "arrival");
            if (next === "title") enter($("#title .title"), { from: "below" });
            if (next === "arrival") enter($("#sign"), { from: "above" });
        },
        /** left: seconds of light left, share: 0 to 1, night: the sun is down. */
        golden(left, share, night) {
            const next = night ? "night" : share < 0.2 ? "last" : "gold";
            const text = clock(left);
            if (text !== shown) {
                shown = text;
                $("#sign-time").textContent = text;
            }
            sunLevel(night ? 0 : share);
            if (next !== phase) {
                phase = next;
                setState($("#sign"), next);
                $("#sign-label").textContent =
                    next === "night"
                        ? "Next golden hour"
                        : next === "last"
                        ? "Last light"
                        : "Golden hour";
                pop($("#sign"));
            }
        },
        camera(on) {
            $("#camera").hidden = !on;
        },
        avatar(on) {
            $("#avatar").hidden = !on;
        },
        lobby(on) {
            $("#lobby").hidden = !on;
        },
        dispose() {
            root.remove();
            style.remove();
        },
    };
}
