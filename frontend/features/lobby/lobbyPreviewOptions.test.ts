/** @jest-environment jsdom */
import {
    readGaitFeel,
    readTransportStyle,
    readRevealStyle,
} from "./lobbyPreviewOptions";
import { CLASSIC_GAIT_FEEL } from "./locomotion";
beforeEach(() => sessionStorage.clear());
test("portal transport and sweep reveal can be selected independently", () => {
    history.replaceState(null, "", "/?travel=portal&reveal=sweep");
    expect(readTransportStyle()).toBe("portal");
    expect(readRevealStyle()).toBe("sweep");
});
test("reveal alone does not enable portal transport", () => {
    history.replaceState(null, "", "/?reveal=sweep");
    expect(readTransportStyle()).toBe("standard");
    expect(readRevealStyle()).toBe("sweep");
});
test("legacy travel=sweep remains supported", () => {
    history.replaceState(null, "", "/?travel=sweep");
    expect(readTransportStyle()).toBe("standard");
    expect(readRevealStyle()).toBe("sweep");
});

test("default remains cube reveals in and out even after trying a portal", () => {
    const { readWorldDepartureStyle } = require("./worldSweepReveal");
    sessionStorage.setItem("oncyber:preview:travel", "portal");
    history.replaceState(null, "", "/?lobby=1");
    expect(readTransportStyle()).toBe("standard");
    expect(readWorldDepartureStyle()).toBe("tiles");
    expect(readRevealStyle()).toBe("tiles");
    history.replaceState(null, "", "/?travel=portal");
    expect(readTransportStyle()).toBe("portal");
    expect(readRevealStyle()).toBe("tiles");
    history.replaceState(null, "", "/");
    expect(readTransportStyle()).toBe("standard");
});

test("a link can ask for the classic gait, or for single numbers of it", () => {
    history.replaceState(null, "", "/?lobby=1");
    expect(readGaitFeel()).toBeNull();
    history.replaceState(null, "", "/?motion=classic");
    expect(readGaitFeel()).toEqual(CLASSIC_GAIT_FEEL);
    history.replaceState(null, "", "/?sprintStride=1.2&turnSteps=x");
    expect(readGaitFeel()).toEqual({ sprintStride: 1.2 });
    history.replaceState(null, "", "/?motion=classic&runStride=0.7");
    expect(readGaitFeel()).toEqual({ ...CLASSIC_GAIT_FEEL, runStride: 0.7 });
});
