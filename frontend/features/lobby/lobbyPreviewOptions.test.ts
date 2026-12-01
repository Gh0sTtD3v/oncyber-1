/** @jest-environment jsdom */
import {
    readFigureDetail,
    readFiguresApart,
    readGaitFeel,
    readGrownHair,
    readLeanFolds,
    readLooksOnce,
    readPaintUnder,
    readPacedGaits,
    readProceduralGait,
    readShoesForAll,
    readWalkingVisit,
    readTransportStyle,
    readRevealStyle,
    readShadersLate,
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
    // Asking for a share of the pack's run asks for that mix, not the jog.
    expect(readPacedGaits()).toEqual({
        ...PACED_GAITS,
        runPose: 0.8,
        jog: false,
    });
    history.replaceState(null, "", "/?motion=classic&sprintPose=7");
    expect(readPacedGaits()).toEqual(UNPACED_GAITS);
    history.replaceState(null, "", "/?jogPose=1&sync=0");
    expect(readPacedGaits()).toEqual({
        ...PACED_GAITS,
        jogPose: 1,
        sync: false,
    });
    history.replaceState(null, "", "/?jog=0");
    expect(readPacedGaits()).toEqual({ ...PACED_GAITS, jog: false });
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

test("figure avatars are one crowd, in hair from files, at their own rule, unless a visit asks", () => {
    history.replaceState(null, "", "/");
    expect(readFiguresApart()).toBe(false);
    expect(readGrownHair()).toBe(false);
    expect(readFigureDetail()).toBeUndefined();
    history.replaceState(null, "", "/?figures=apart&cuts=grown&detail=1.5");
    expect(readFiguresApart()).toBe(true);
    expect(readGrownHair()).toBe(true);
    expect(readFigureDetail()).toBe(1.5);
    // Whole meshes can be asked for; nonsense is not taken.
    history.replaceState(null, "", "/?detail=0");
    expect(readFigureDetail()).toBe(0);
    history.replaceState(null, "", "/?detail=lots&cuts=1&shoes=shoes");
    expect(readFigureDetail()).toBeUndefined();
    expect(readGrownHair()).toBe(false);
    // One's own shoes are an avatar's business; `all` is everyone's.
    expect(readShoesForAll()).toBe(false);
    history.replaceState(null, "", "/?shoes=all");
    expect(readShoesForAll()).toBe(true);
    // A sewn outfit's folds lie on the card as a picture unless asked.
    expect(readLeanFolds()).toBe(false);
    history.replaceState(null, "", "/?folds=lean");
    expect(readLeanFolds()).toBe(true);
    history.replaceState(null, "", "/?folds=1");
    expect(readLeanFolds()).toBe(false);
    // Cloth is cloth at every size unless a size is given to paint under.
    expect(readPaintUnder()).toBeUndefined();
    history.replaceState(null, "", "/?paint=120");
    expect(readPaintUnder()).toBe(120);
    history.replaceState(null, "", "/?paint=yes");
    expect(readPaintUnder()).toBeUndefined();
    history.replaceState(null, "", "/?paint=0");
    expect(readPaintUnder()).toBeUndefined();
    // A figure's colours are read by each pixel unless asked.
    expect(readLooksOnce()).toBe(false);
    history.replaceState(null, "", "/?looks=vertex");
    expect(readLooksOnce()).toBe(true);
    // Shaders are compiled ahead unless asked not to be.
    expect(readShadersLate()).toBe(false);
    history.replaceState(null, "", "/?shaders=late");
    expect(readShadersLate()).toBe(true);
    history.replaceState(null, "", "/");
});
