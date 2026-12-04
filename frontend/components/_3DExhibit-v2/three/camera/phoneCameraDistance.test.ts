import {
    PHONE_CAMERA_DISTANCE,
    cameraDistanceScale,
} from "./phoneCameraDistance";

describe("cameraDistanceScale", () => {
    it("brings the camera 30% closer on phones", () => {
        expect(PHONE_CAMERA_DISTANCE).toBe(0.7);
        expect(cameraDistanceScale(true)).toBe(0.7);
    });
    it("keeps the desktop distance elsewhere", () => {
        expect(cameraDistanceScale(false)).toBe(1);
    });
});
