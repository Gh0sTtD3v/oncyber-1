import {
    VR_MENU,
    VR_MENU_START,
    menuTakesSelect,
    transitionVRMenu,
} from "./vrMenuMachine";

const DEGREE = Math.PI / 180;
const DOWN = -60 * DEGREE;
const AHEAD = 0;
// The head's forward direction at a pitch, turned `yaw` to the side.
const lookAt = (pitch, yaw = 0) => ({
    x: Math.cos(pitch) * Math.sin(yaw),
    y: Math.sin(pitch),
    z: -Math.cos(pitch) * Math.cos(yaw),
});
const frame = (
    pitch,
    hover = null,
    dt = 0.016,
    { yaw = 0, noController = true } = {}
) => ({
    type: "frame",
    pitch,
    look: lookAt(pitch, yaw),
    noController,
    hover,
    dt,
});
const select = (hover = null) => ({ type: "select", hover });
const state = (phase, hover = null, dwell = 0) => ({
    phase,
    hover,
    dwell,
    held: 0,
    anchor: null,
});
/** Frames of `dt` seconds until the phase changes or `seconds` pass. */
const run = (from, seconds, event) => {
    let s = from;
    let t = 0;
    while (s.phase === from.phase && t < seconds - 1e-9) {
        s = transitionVRMenu(s, event(t));
        t += 0.1;
    }
    return { s, t };
};

describe("transitionVRMenu", () => {
    test.each([
        [
            "looking ahead keeps it hidden",
            state("hidden"),
            frame(AHEAD),
            "hidden",
        ],
        [
            "a glance down does not show the button",
            state("hidden"),
            frame(DOWN),
            "hidden",
        ],
        ["a slight tilt does not", state("hidden"), frame(-0.5), "hidden"],
        [
            "a controller taking over hides the button",
            state("icon"),
            frame(DOWN, null, 0.016, { noController: false }),
            "hidden",
        ],
        [
            "the open menu stays for a controller",
            state("open"),
            frame(AHEAD, null, 0.016, { noController: false }),
            "open",
        ],
        [
            "looking back up hides the button",
            state("icon"),
            frame(AHEAD),
            "hidden",
        ],
        ["between the two angles it stays", state("icon"), frame(-0.6), "icon"],
        [
            "pointed at, it stays up whatever the pitch",
            state("icon"),
            frame(AHEAD, "icon"),
            "icon",
        ],
        [
            "clicking the button opens the menu",
            state("icon"),
            select("icon"),
            "open",
        ],
        [
            "clicking elsewhere leaves the button",
            state("icon"),
            select(null),
            "icon",
        ],
        [
            "the menu stays open looking anywhere",
            state("open"),
            frame(AHEAD),
            "open",
        ],
        ["Exit VR exits", state("open"), select("exit"), "exit"],
        ["Close closes", state("open"), select("close"), "hidden"],
        [
            "a click off the menu closes it",
            state("open"),
            select(null),
            "hidden",
        ],
        [
            "the button is not a target once open",
            state("open"),
            select("icon"),
            "hidden",
        ],
        [
            "menu buttons are not targets before it opens",
            state("icon"),
            select("exit"),
            "icon",
        ],
        ["nothing happens after exit", state("exit"), select("close"), "exit"],
    ])("%s", (_, from, event, phase) => {
        expect(transitionVRMenu(from, event).phase).toBe(phase);
    });

    test("looking down steadily for long enough shows the button", () => {
        const { s, t } = run(state("hidden"), 10, () => frame(DOWN, null, 0.1));
        expect(s.phase).toBe("icon");
        expect(t).toBeGreaterThan(VR_MENU.HOLD - 0.01);
        expect(t).toBeLessThan(VR_MENU.HOLD + 0.21);
    });

    test("a small drift keeps counting", () => {
        const drift = (t) =>
            frame(DOWN + (t % 1) * 5 * DEGREE, null, 0.1, {
                yaw: (t % 1) * 5 * DEGREE,
            });
        expect(run(state("hidden"), 10, drift).s.phase).toBe("icon");
    });

    test("a big move starts the count again", () => {
        // Turning 60 degrees part way (looking 60 degrees down, the gaze moves
        // about 29): the button comes `VR_MENU.HOLD` after the turn.
        const at = VR_MENU.HOLD * 0.7;
        const turn = (t) =>
            frame(DOWN, null, 0.1, { yaw: t < at ? 0 : 60 * DEGREE });
        const { s, t } = run(state("hidden"), 10, turn);
        expect(s.phase).toBe("icon");
        expect(t).toBeGreaterThan(at + VR_MENU.HOLD - 0.11);
    });

    test("looking back up starts the count again", () => {
        let s = run(state("hidden"), VR_MENU.HOLD * 0.7, () =>
            frame(DOWN, null, 0.1)
        ).s;
        expect(s.held).toBeGreaterThan(VR_MENU.HOLD * 0.5);
        s = transitionVRMenu(s, frame(AHEAD));
        expect(s).toBe(VR_MENU_START);
    });

    test("with a controller pointing, looking down never shows it", () => {
        const { s } = run(VR_MENU_START, 10, () =>
            frame(DOWN, null, 0.1, { noController: false })
        );
        expect(s).toBe(VR_MENU_START);
    });

    test("keeping the head on a target long enough chooses it", () => {
        let s = state("icon");
        let t = 0;
        while (s.phase === "icon" && t < 5) {
            s = transitionVRMenu(s, frame(DOWN, "icon", 0.1));
            t += 0.1;
        }
        expect(s.phase).toBe("open");
        // Within a frame of the dwell time.
        expect(t).toBeGreaterThan(VR_MENU.DWELL - 0.01);
        expect(t).toBeLessThan(VR_MENU.DWELL + 0.11);
        for (let i = 0; i < 20 && s.phase === "open"; i++)
            s = transitionVRMenu(s, frame(AHEAD, "exit", 0.1));
        expect(s.phase).toBe("exit");
    });

    test("looking away starts the count again", () => {
        let s = state("open");
        s = transitionVRMenu(s, frame(AHEAD, "exit", 0.5));
        expect(s.dwell).toBe(0.5);
        s = transitionVRMenu(s, frame(AHEAD, "exit", 0.5));
        expect(s.dwell).toBe(1);
        s = transitionVRMenu(s, frame(AHEAD, "close", 0.5));
        expect(s).toMatchObject({ phase: "open", hover: "close", dwell: 0.5 });
        s = transitionVRMenu(s, frame(AHEAD, null, 0.5));
        expect(s).toMatchObject({ phase: "open", hover: null, dwell: 0 });
    });

    test("an event that changes nothing returns the same state", () => {
        expect(transitionVRMenu(VR_MENU_START, frame(AHEAD))).toBe(
            VR_MENU_START
        );
        const open = state("open");
        expect(transitionVRMenu(open, frame(AHEAD, null))).toBe(open);
    });
});

describe("menuTakesSelect", () => {
    test.each([
        [state("hidden"), null, false],
        [state("icon"), null, false],
        [state("icon"), "icon", true],
        [state("open"), null, true],
        [state("open"), "exit", true],
    ])("%o over %s: %s", (s, hover, taken) => {
        expect(menuTakesSelect(s, hover)).toBe(taken);
    });
});
