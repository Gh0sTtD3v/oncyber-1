import {
    VR_MENU,
    VR_MENU_START,
    menuTakesSelect,
    transitionVRMenu,
} from "./vrMenuMachine";

const DOWN = -60 * (Math.PI / 180);
const AHEAD = 0;
const frame = (pitch, hover = null, dt = 0.016) => ({
    type: "frame",
    pitch,
    hover,
    dt,
});
const select = (hover = null) => ({ type: "select", hover });
const state = (phase, hover = null, dwell = 0) => ({ phase, hover, dwell });

describe("transitionVRMenu", () => {
    test.each([
        [
            "looking ahead keeps it hidden",
            state("hidden"),
            frame(AHEAD),
            "hidden",
        ],
        ["looking down shows the button", state("hidden"), frame(DOWN), "icon"],
        ["a slight tilt does not", state("hidden"), frame(-0.5), "hidden"],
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
