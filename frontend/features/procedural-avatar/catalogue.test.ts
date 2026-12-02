/** @jest-environment node */
import { DEFAULT_HAIR, HAIR_FILES } from "./figure/hairFiles";
import { DEFAULT_OUTFIT } from "./figure/outfitFiles";
import {
    PROCEDURAL_AVATARS,
    figureAvatarOf,
    dressedAvatarUrl,
    figureAvatarUrl,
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
        hair: DEFAULT_HAIR,
        outfit: DEFAULT_OUTFIT,
        shoes: null,
    });
    expect(
        figureAvatarOf("https://oncyber.io/avatars/procedural/figure?look=3")
    ).toEqual({
        id: "figure",
        style: "stagehand",
        look: 3,
        hair: DEFAULT_HAIR,
        outfit: DEFAULT_OUTFIT,
        shoes: null,
    });
    for (const look of ["-1", "1.5", "x", "100000"])
        expect(
            figureAvatarOf(`/avatars/procedural/figure?look=${look}`)?.look
        ).toBe(0);
    expect(figureAvatarOf("/avatars/procedural/runner")).toBeNull();
    expect(figureAvatarOf("/models/pfp.vrm")).toBeNull();
});

test("a figure's hair: the original cut for every variation, another only where its URL names one", () => {
    expect(figureAvatarOf("/avatars/procedural/figure")?.hair).toBe(
        DEFAULT_HAIR
    );
    // A crowd is told apart by its looks, not by its hair.
    for (const id of ["figure", "usher"])
        for (const look of [1, 2, 3, 4, 5, 6])
            expect(figureAvatarOf(figureAvatarUrl(id, look))?.hair).toBe(
                DEFAULT_HAIR
            );
    expect(Object.keys(HAIR_FILES).length).toBeGreaterThan(1);
    expect(
        figureAvatarOf("/avatars/procedural/figure?look=2&hair=bob")?.hair
    ).toBe("bob");
    expect(figureAvatarUrl("figure", 2, "bob")).toBe(
        "/avatars/procedural/figure?look=2&hair=bob"
    );
    expect(figureAvatarOf(figureAvatarUrl("figure", 0, "none"))?.hair).toBe(
        null
    );
    // An unknown cut is the look's own, never fetched by name.
    expect(figureAvatarOf("/avatars/procedural/figure?hair=../x")?.hair).toBe(
        DEFAULT_HAIR
    );
    expect(figureAvatarUrl("figure", 0, "../x")).toBe(
        "/avatars/procedural/figure"
    );
});

test("a figure wears the default outfit unless its URL names another", () => {
    expect(figureAvatarOf("/avatars/procedural/figure")?.outfit).toBe(
        DEFAULT_OUTFIT
    );
    expect(
        figureAvatarOf(figureAvatarUrl("figure", 0, undefined, "none"))?.outfit
    ).toBeNull();
    expect(figureAvatarOf("/avatars/procedural/figure?outfit=x")?.outfit).toBe(
        DEFAULT_OUTFIT
    );
});

test("the Usher wears the original hair, and where outfits are worn the wide-striped tie", () => {
    expect(figureAvatarOf("/avatars/procedural/usher")).toEqual({
        id: "usher",
        style: "usher",
        look: 0,
        hair: DEFAULT_HAIR,
        outfit: "stagehand-wide",
        shoes: null,
    });
});

it("dresses a worn figure as the page's link asks", () => {
    const figure = "/avatars/procedural/figure";
    expect(dressedAvatarUrl(figure, "?wear=figure&outfit=street")).toBe(
        `${figure}?outfit=street`
    );
    expect(figureAvatarOf(`${figure}?outfit=street`)?.outfit).toBe("street");
    expect(dressedAvatarUrl(`${figure}?look=3`, "?outfit=dojo&hair=none")).toBe(
        `${figure}?look=3&hair=none&outfit=dojo`
    );
    // An outfit that is not listed, or an avatar that is not a figure.
    expect(dressedAvatarUrl(figure, "?outfit=../x")).toBe(figure);
    expect(dressedAvatarUrl(figure, "?wear=figure")).toBe(figure);
    expect(dressedAvatarUrl("/models/human.vrm", "?outfit=street")).toBe(
        "/models/human.vrm"
    );
});

test("a figure avatar's address can ask for shoes beside an outfit that has none", () => {
    // None unless asked for.
    expect(
        figureAvatarOf(figureAvatarUrl("figure", 0, undefined, "street"))
    ).toMatchObject({ outfit: "street", shoes: null });
    const shod = figureAvatarUrl("figure", 4, "bob", "street", "shoes");
    expect(shod).toBe(
        "/avatars/procedural/figure?look=4&hair=bob&outfit=street&shoes=shoes"
    );
    expect(figureAvatarOf(shod)).toMatchObject({
        outfit: "street",
        shoes: "shoes",
    });
    // With no clothes at all, too.
    expect(
        figureAvatarOf("/avatars/procedural/figure?outfit=none&shoes=shoes")
    ).toMatchObject({ outfit: null, shoes: "shoes" });
    // Not beside an outfit with shoes of its own, and not a pair there
    // is none of.
    expect(
        figureAvatarOf("/avatars/procedural/figure?shoes=shoes")
    ).toMatchObject({ outfit: DEFAULT_OUTFIT, shoes: null });
    expect(
        figureAvatarOf("/avatars/procedural/figure?outfit=street&shoes=clogs")
    ).toMatchObject({ shoes: null });
    expect(figureAvatarUrl("figure", 0, undefined, "street", "clogs")).toBe(
        "/avatars/procedural/figure?outfit=street"
    );
    // A page's link can put them on what is worn.
    expect(
        dressedAvatarUrl(
            "/avatars/procedural/figure?look=2&outfit=summer",
            "?shoes=shoes"
        )
    ).toBe("/avatars/procedural/figure?look=2&outfit=summer&shoes=shoes");
});
