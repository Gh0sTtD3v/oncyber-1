/** @jest-environment node */
import {
    FIGURE_LOOKS,
    PROCEDURAL_AVATARS,
    figureAvatarOf,
    figureAvatarUrl,
    figureLookFor,
    proceduralAvatarId,
} from "./catalogue";
import { CHARACTERS } from "./characters";
import { FIGURE_STYLES } from "./figure/style";

const generated = PROCEDURAL_AVATARS.filter((entry) => !entry.figure);
const figures = PROCEDURAL_AVATARS.filter((entry) => entry.figure);

test("every catalogue entry has a character behind it", () => {
    expect(generated.map((entry) => entry.id).sort()).toEqual(
        Object.keys(CHARACTERS).sort()
    );
    for (const entry of figures) {
        expect(FIGURE_STYLES[entry.figure]).toBeTruthy();
        expect(proceduralAvatarId(entry.url)).toBe(entry.id);
    }
    for (const entry of generated) {
        expect(CHARACTERS[entry.id].name).toBe(entry.name);
        expect(proceduralAvatarId(entry.url)).toBe(entry.id);
    }
});

test("only a procedural avatar's own path stands for it", () => {
    // As picked, and as it comes back from a travel round trip.
    expect(proceduralAvatarId("/avatars/procedural/runner")).toBe("runner");
    expect(
        proceduralAvatarId("https://oncyber.io/avatars/procedural/runner")
    ).toBe("runner");
    expect(
        proceduralAvatarId(
            "http://localhost:13000/avatars/procedural/stagehand?x=1"
        )
    ).toBe("stagehand");
    for (const other of [
        "",
        undefined,
        null,
        "/avatars/procedural/",
        "/avatars/procedural/unknown",
        "/avatars/procedural/runner/extra",
        "/models/pfp.vrm",
        "https://cyber.mypinata.cloud/ipfs/Qm?filename=runner.glb",
        "http://[bad",
    ])
        expect(proceduralAvatarId(other)).toBeNull();
});

test("a figure avatar's URL carries its variation", () => {
    expect(figureAvatarUrl("figure")).toBe("/avatars/procedural/figure");
    expect(figureAvatarUrl("figure", 7)).toBe(
        "/avatars/procedural/figure?look=7"
    );
    expect(figureAvatarUrl("runner", 7)).toBeNull();
    expect(figureAvatarOf(figureAvatarUrl("figure", 7))).toEqual({
        id: "figure",
        style: "stagehand",
        look: 7,
    });
    expect(
        figureAvatarOf("https://oncyber.io/avatars/procedural/figure?look=3")
    ).toEqual({ id: "figure", style: "stagehand", look: 3 });
    for (const look of ["-1", "1.5", "x", "100000"])
        expect(
            figureAvatarOf(`/avatars/procedural/figure?look=${look}`)?.look
        ).toBe(0);
    expect(figureAvatarOf("/avatars/procedural/runner")).toBeNull();
    expect(figureAvatarOf("/models/pfp.vrm")).toBeNull();
});

test("a figure avatar's URL says nothing of hair or clothes: every one has the same", () => {
    expect(figureAvatarOf("/avatars/procedural/usher")).toEqual({
        id: "usher",
        style: "usher",
        look: 0,
    });
    // An address kept from when it could name them still stands for the
    // figure and its look, and what else it says is not read.
    expect(
        figureAvatarOf(
            "/avatars/procedural/figure?look=2&hair=bob&outfit=street&shoes=shoes"
        )
    ).toEqual({ id: "figure", style: "stagehand", look: 2 });
    expect(figureAvatarOf("/avatars/procedural/figure?hair=../x")).toEqual({
        id: "figure",
        style: "stagehand",
        look: 0,
    });
});

test("who someone is says which variation of a figure avatar they are", () => {
    const wallet = "0x8ba1f109551bd432803012645ac136ddd64dba72";
    const look = figureLookFor(wallet);
    // The same for the same name, wherever it is worked out.
    expect(figureLookFor(wallet)).toBe(look);
    expect(Number.isInteger(look)).toBe(true);
    // Never 0, the character as drawn, and always one a URL can carry.
    const looks = Array.from({ length: 2000 }, (_, i) =>
        figureLookFor(`visitor-${i}`)
    );
    for (const one of [look, figureLookFor(""), ...looks]) {
        expect(one).toBeGreaterThanOrEqual(1);
        expect(one).toBeLessThanOrEqual(FIGURE_LOOKS);
        expect(figureAvatarOf(figureAvatarUrl("figure", one)).look).toBe(one);
    }
    // Seldom the same for two: two thousand visitors, nearly as many.
    expect(new Set(looks).size).toBeGreaterThan(1700);
    // A name that differs by a letter is someone else.
    expect(figureLookFor(`${wallet}0`)).not.toBe(look);
});
