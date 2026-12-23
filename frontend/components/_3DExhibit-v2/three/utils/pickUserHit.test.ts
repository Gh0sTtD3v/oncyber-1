import { pickUserHit } from "./pickUserHit";

const hitOn = (spaceItem: any, z: number) => ({
    object: { userData: { spaceItem } },
    point: { z },
});

describe("pickUserHit", () => {
    const sheep = { isModelSpaceArtwork: true };
    const video = { isArtwork: true };

    it("goes through a model's empty box to the video behind it", () => {
        const picked = pickUserHit([hitOn(sheep, 1), hitOn(video, 4)], (it) =>
            it === sheep ? null : undefined
        );
        expect(picked?.intersect.object.userData.spaceItem).toBe(video);
        expect(picked?.hit.point.z).toBe(4);
    });

    it("keeps a tap that lands on the model itself", () => {
        const onModel = { point: { z: 2 } };
        const picked = pickUserHit([hitOn(sheep, 1), hitOn(video, 4)], (it) =>
            it === sheep ? onModel : undefined
        );
        expect(picked?.intersect.object.userData.spaceItem).toBe(sheep);
        expect(picked?.hit).toBe(onModel);
    });

    it("tests each item once and finds nothing behind empty boxes", () => {
        const exact = jest.fn(() => null);
        expect(pickUserHit([hitOn(sheep, 1), hitOn(sheep, 3)], exact)).toBe(
            null
        );
        expect(exact).toHaveBeenCalledTimes(1);
    });
});
