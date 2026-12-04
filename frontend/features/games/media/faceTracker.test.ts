import { LIP_POINTS, readLips } from "./faceTracker";

/** A face of 478 points; the ones that matter placed in the face's axes. */
function face(turn: number, scale: number) {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    // Turned about y: the face's x and z mixed, as the matrix says.
    const matrix = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, -50, 1];
    const place = (x: number, y: number, z: number) => {
        // Into the camera's axes, then the picture's (y down, z away).
        const cx = c * x + s * z;
        const cz = -s * x + c * z;
        return {
            x: 0.5 + (cx * scale) / 640,
            y: 0.5 - (y * scale) / 480,
            z: -(cz * scale) / 640,
        };
    };
    const landmarks = Array.from({ length: 478 }, () => place(0, 0, 0));
    landmarks[33] = place(-1, 0.5, 0);
    landmarks[263] = place(1, 0.5, 0);
    landmarks[168] = place(0, 0.5, 0.1);
    LIP_POINTS.forEach((index, i) => {
        landmarks[index] = place((i % 11) * 0.05 - 0.25, -1, 0.2);
    });
    return { landmarks, matrix };
}

describe("the lips' outline", () => {
    it("is the same however the head is turned and however near", () => {
        const straight = face(0, 100);
        const turned = face(0.4, 160);
        const a = readLips(straight.landmarks, straight.matrix, 640, 480)!;
        const b = readLips(turned.landmarks, turned.matrix, 640, 480)!;
        expect(a).toHaveLength(120);
        b.forEach((v, i) => expect(v).toBeCloseTo(a[i], 3));
        // In eye-widths from the bridge of the nose (eyes 2 apart here).
        expect(a[1]).toBeCloseTo(-0.75, 3);
    });

    it("is not read without the points it needs", () => {
        expect(readLips([], [1], 640, 480)).toBeNull();
    });
});
