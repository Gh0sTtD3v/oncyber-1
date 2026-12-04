import {
    answeredStates,
    frameSize,
    mediaPromise,
    mediaWords,
    readMediaAsk,
    refusalState,
    sharingWords,
    MEDIA_OFF,
} from "./gameMedia";

const none = { camera: null, microphone: false, face: null };

describe("a game's ask for the camera, the microphone and the face", () => {
    it("is held to what the game's listing declares", () => {
        expect(
            readMediaAsk({ camera: { width: 640 }, microphone: true }, [
                "camera",
            ])
        ).toEqual({
            ask: { ...none, camera: { width: 640, fps: 30 } },
            refused: { ...MEDIA_OFF, microphone: "unavailable" },
        });
        expect(readMediaAsk({ camera: true }, [])).toBeNull();
        expect(readMediaAsk({ face: true }, ["camera"])).toBeNull();
        expect(readMediaAsk({}, ["camera", "microphone", "face"])).toBeNull();
    });

    it("keeps frames and tracking to the page's limits", () => {
        expect(
            readMediaAsk({ camera: { width: 99999, fps: 500 } }, ["camera"])
                ?.ask.camera
        ).toEqual({ width: 1280, fps: 60 });
        expect(
            readMediaAsk({ camera: { width: "big", fps: -3 } }, ["camera"])?.ask
                .camera
        ).toEqual({ width: 640, fps: 1 });
        expect(readMediaAsk({ face: true }, ["face"])?.ask.face).toEqual({
            fps: 30,
            body: false,
            lips: false,
        });
        expect(
            readMediaAsk({ face: { body: true, lips: true } }, ["face"])?.ask
                .face
        ).toEqual({ fps: 30, body: true, lips: true });
    });

    it("answers for each part that was asked", () => {
        const ask = { ...none, face: { fps: 30, body: false, lips: false } };
        expect(answeredStates(ask, "on")).toEqual({
            ...MEDIA_OFF,
            face: "on",
        });
        expect(
            answeredStates(ask, "denied", {
                ...MEDIA_OFF,
                microphone: "unavailable",
            })
        ).toEqual({ ...MEDIA_OFF, face: "denied", microphone: "unavailable" });
    });

    it("tells a refusal from a missing device", () => {
        expect(refusalState({ name: "NotAllowedError" })).toBe("denied");
        expect(refusalState({ name: "NotFoundError" })).toBe("unavailable");
        expect(refusalState(undefined)).toBe("unavailable");
    });

    it("says what is wanted, and what the game gets, in the visitor's words", () => {
        expect(
            mediaWords({
                ...none,
                camera: { width: 1, fps: 1 },
                microphone: true,
            })
        ).toBe("your camera and microphone");
        expect(mediaWords({ ...none, microphone: true })).toBe(
            "your microphone"
        );
        expect(
            mediaWords({ ...none, face: { fps: 30, body: false, lips: false } })
        ).toBe("your camera");
        expect(
            mediaPromise({
                ...none,
                face: { fps: 30, body: false, lips: false },
            })
        ).toMatch(/picture itself stays on this page/);
    });

    it("shows tracking as the camera being on", () => {
        expect(sharingWords({ ...MEDIA_OFF, face: "on" })).toBe("Camera on");
        expect(sharingWords(MEDIA_OFF)).toBeNull();
    });

    it("keeps the camera's shape and never grows a frame", () => {
        expect(frameSize(640, { videoWidth: 1280, videoHeight: 720 })).toEqual({
            width: 640,
            height: 360,
        });
        expect(frameSize(1280, { videoWidth: 640, videoHeight: 480 })).toEqual({
            width: 640,
            height: 480,
        });
    });
});
