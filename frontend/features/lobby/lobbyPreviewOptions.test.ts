/** @jest-environment jsdom */
import {
    readGaitFeel,
    readPacedGaits,
    readProceduralGait,
    readWalkingVisit,
    readTransportStyle,
    readRevealStyle,
} from "./lobbyPreviewOptions";
import { PACED_GAITS, UNPACED_GAITS } from "./pacedGaits";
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

test("a link can ask for the classic motion, or for single numbers of it", () => {
    history.replaceState(null, "", "/?lobby=1");
    expect(readGaitFeel()).toBeNull();
    expect(readPacedGaits()).toEqual(PACED_GAITS);
    history.replaceState(null, "", "/?motion=classic");
    expect(readGaitFeel()).toEqual(CLASSIC_GAIT_FEEL);
    expect(readPacedGaits()).toEqual(UNPACED_GAITS);
    history.replaceState(null, "", "/?holdGait=2&turnSteps=x&runPose=0.8");
    expect(readGaitFeel()).toEqual({ holdGait: 2 });
    expect(readPacedGaits()).toEqual({ ...PACED_GAITS, runPose: 0.8 });
    history.replaceState(null, "", "/?motion=classic&sprintPose=7");
    expect(readPacedGaits()).toEqual({ runPose: 1, sprintPose: 1 });
});

test("a link can ask for the gaits made in code", () => {
    history.replaceState(null, "", "/?lobby=1");
    expect(readProceduralGait()).toBe(false);
    history.replaceState(null, "", "/?gait=procedural");
    expect(readProceduralGait()).toBe(true);
});

test("a link can make the keyboard walk", () => {
    history.replaceState(null, "", "/?lobby=1");
    expect(readWalkingVisit()).toBe(false);
    history.replaceState(null, "", "/?pace=walk");
    expect(readWalkingVisit()).toBe(true);
});
