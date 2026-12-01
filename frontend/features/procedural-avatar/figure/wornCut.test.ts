/** @jest-environment node */
import { HAIR_FILES } from "./hairFiles";
import { HAIR_CUTS } from "./hairCuts";
import { FIGURE_STYLES, PLAIN_STYLE, STAGEHAND_STYLE } from "./style";
import { styleWearing } from "./wornCut";

describe("the hair an avatar's address names, grown", () => {
    it("is the style's own cut for the default file", () => {
        expect(styleWearing(STAGEHAND_STYLE, "sakurada").shape.hair).toBe(
            STAGEHAND_STYLE.shape.hair
        );
        expect(styleWearing(FIGURE_STYLES.usher, "sakurada").shape.hair).toBe(
            "crop"
        );
    });

    it("is a cut there is for every file there is", () => {
        for (const id of Object.keys(HAIR_FILES)) {
            const { hair } = styleWearing(STAGEHAND_STYLE, id).shape;
            expect(HAIR_CUTS[hair as string]).toBeDefined();
        }
        expect(styleWearing(STAGEHAND_STYLE, "short").shape.hair).toBe("crop");
        expect(styleWearing(STAGEHAND_STYLE, "bob").shape.hair).toBe("bob");
    });

    it("takes a cut by its own id, and leaves the style as it was", () => {
        const before = JSON.stringify(STAGEHAND_STYLE);
        expect(styleWearing(STAGEHAND_STYLE, "curls").shape.hair).toBe("curls");
        expect(JSON.stringify(STAGEHAND_STYLE)).toBe(before);
    });

    it("is no hair at all for none", () => {
        expect(styleWearing(STAGEHAND_STYLE, null).shape.hair).toBeUndefined();
    });

    it("gives a style with no hair of its own the base model's, in its brows' colour", () => {
        const bare = {
            ...PLAIN_STYLE,
            hair: undefined,
            shape: { ...PLAIN_STYLE.shape, hair: undefined },
        };
        const worn = styleWearing(bare, "sakurada");
        expect(worn.shape.hair).toBe("layered");
        expect(worn.hair).toEqual({ colour: bare.brows.colour });
    });
});
