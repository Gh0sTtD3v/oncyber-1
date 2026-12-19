import { Group, Object3D } from "three";
import {
    AVATAR_YAW_OFFSET,
    GUIDE_MAX_OFFSET,
    defaultGuide,
    guideWorldPose,
    normalizeGuide,
    wrapDegrees,
} from "./guideSpot";

function artworkAt(x: number, y: number, z: number, yaw = 0) {
    const artwork = new Object3D();
    artwork.position.set(x, y, z);
    artwork.rotation.set(0, yaw, 0);
    return artwork;
}

describe("normalizeGuide", () => {
    it("is null without an offset", () => {
        expect(normalizeGuide(null)).toBeNull();
        expect(normalizeGuide("x")).toBeNull();
        expect(normalizeGuide({ rotationY: 10 })).toBeNull();
    });

    it("fills bad axes with 0, clamps and wraps", () => {
        expect(
            normalizeGuide({
                offset: { x: "1", y: NaN, z: 500 },
                rotationY: -90,
            })
        ).toEqual({
            offset: { x: 0, y: 0, z: GUIDE_MAX_OFFSET },
            rotationY: 270,
        });
    });

    it("wraps degrees into [0, 360)", () => {
        expect(wrapDegrees(360)).toBe(0);
        expect(wrapDegrees(725)).toBe(5);
        expect(wrapDegrees(-0.001)).toBe(0);
    });
});

describe("guideWorldPose", () => {
    const guide = { offset: { x: 1, y: -1.5, z: 2 }, rotationY: 0 };

    it("adds the offset for an artwork facing +Z", () => {
        const pose = guideWorldPose(artworkAt(10, 1.5, -4), guide);
        expect(pose.position.x).toBeCloseTo(11);
        expect(pose.position.y).toBeCloseTo(0);
        expect(pose.position.z).toBeCloseTo(-2);
        expect(pose.rotationY).toBeCloseTo(AVATAR_YAW_OFFSET);
    });

    it("turns the offset and facing with the artwork", () => {
        // Facing +X: forward is +X, its right (+X local) is -Z.
        const pose = guideWorldPose(artworkAt(0, 0, 0, Math.PI / 2), {
            ...guide,
            rotationY: 90,
        });
        expect(pose.position.x).toBeCloseTo(2);
        expect(pose.position.z).toBeCloseTo(-1);
        expect(pose.rotationY).toBeCloseTo(Math.PI + AVATAR_YAW_OFFSET);
    });

    it("ignores the artwork's scale and follows its parent", () => {
        const parent = new Group();
        parent.position.set(5, 0, 0);
        const artwork = artworkAt(0, 0, 0);
        artwork.scale.set(4, 4, 4);
        parent.add(artwork);
        const pose = guideWorldPose(artwork, guide);
        expect(pose.position.x).toBeCloseTo(6);
        expect(pose.position.z).toBeCloseTo(2);
    });
});

describe("defaultGuide", () => {
    it("stands in front of the artwork, on the floor, facing visitors", () => {
        const artwork = artworkAt(0, 1.6, 0, Math.PI);
        const guide = defaultGuide(artwork);
        expect(guide.offset.z).toBeGreaterThan(0);
        expect(guide.rotationY).toBe(0);
        const pose = guideWorldPose(artwork, guide);
        expect(pose.position.y).toBeCloseTo(0);
        // In front of an artwork facing -Z.
        expect(pose.position.z).toBeLessThan(0);
    });

    it("uses a known floor height", () => {
        const guide = defaultGuide(artworkAt(0, 3, 0), 2);
        expect(guide.offset.y).toBeCloseTo(-1);
    });
});
