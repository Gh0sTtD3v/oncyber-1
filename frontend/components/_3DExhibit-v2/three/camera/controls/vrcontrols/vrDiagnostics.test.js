import {
    VRDiagnostics,
    describeInputSources,
    isVolumeKey,
} from "./vrDiagnostics";

const gazeButton = {
    targetRayMode: "gaze",
    handedness: "none",
    profiles: ["generic-button"],
    gamepad: { buttons: [{}] },
};

const setup = ({
    onVolume = jest.fn(() => true),
    inputSources = [gazeButton],
} = {}) => {
    const session = new EventTarget();
    session.inputSources = inputSources;
    const target = new EventTarget();
    const log = jest.fn();
    let time = 0;
    const diagnostics = new VRDiagnostics({
        session,
        log,
        drawing: { contextAntialias: true },
        onVolume,
        target,
        now: () => time,
    });
    const key = (type, init) => {
        const event = Object.assign(
            new Event(type, { cancelable: true }),
            init
        );
        target.dispatchEvent(event);
        return event;
    };
    return {
        session,
        target,
        log,
        diagnostics,
        onVolume,
        key,
        advance: (s) => (time += s * 1000),
    };
};

describe("isVolumeKey", () => {
    test.each([
        [{ key: "AudioVolumeUp" }, true],
        [{ key: "AudioVolumeDown" }, true],
        [{ code: "VolumeUp" }, true],
        [{ keyCode: 175 }, true],
        [{ key: "Enter" }, false],
        [{}, false],
    ])("%o: %s", (event, volume) => {
        expect(isVolumeKey(event)).toBe(volume);
    });
});

test("describes input sources plainly", () => {
    expect(describeInputSources([gazeButton])).toEqual([
        {
            mode: "gaze",
            hand: "none",
            tracksHand: false,
            gamepad: true,
            buttons: 1,
            profiles: "generic-button",
        },
    ]);
    expect(describeInputSources(null)).toEqual([]);
});

test("reports the start with the drawing and the inputs", () => {
    const { log } = setup();
    expect(log).toHaveBeenCalledWith("vr session started", {
        contextAntialias: true,
        inputs: describeInputSources([gazeButton]),
    });
});

test("a volume button clicks, and its volume change is stopped", () => {
    const { key, onVolume } = setup();
    const down = key("keydown", { key: "AudioVolumeUp" });
    const up = key("keyup", { key: "AudioVolumeUp" });
    expect(onVolume.mock.calls).toEqual([[true], [false]]);
    expect(down.defaultPrevented).toBe(true);
    expect(up.defaultPrevented).toBe(true);
});

test("a volume button left to the volume is not stopped", () => {
    const { key } = setup({ onVolume: jest.fn(() => false) });
    expect(key("keydown", { key: "AudioVolumeDown" }).defaultPrevented).toBe(
        false
    );
});

test("other keys are counted, not used", () => {
    const { key, onVolume, diagnostics, log, advance } = setup();
    key("keydown", { key: "Enter" });
    diagnostics.session.dispatchEvent(
        Object.assign(new Event("selectstart"), { inputSource: gazeButton })
    );
    diagnostics.menu("icon");
    diagnostics.moved();
    advance(12);
    diagnostics.end();
    diagnostics.end();
    expect(onVolume).not.toHaveBeenCalled();
    expect(log).toHaveBeenLastCalledWith("vr session ended", {
        seconds: 12,
        selects: { gaze: 1 },
        keys: { Enter: 1 },
        menu: { icon: 1 },
        moves: 1,
        fps: null,
        slowFrames: null,
    });
    expect(
        log.mock.calls.filter(([name]) => name === "vr session ended")
    ).toHaveLength(1);
});

test("the frame rate, and the share of frames that missed it", () => {
    const { diagnostics, log } = setup();
    for (let i = 0; i < 90; i++) diagnostics.frame(1 / 72);
    for (let i = 0; i < 10; i++) diagnostics.frame(1 / 30);
    diagnostics.frame(5); // a pause, not a frame
    diagnostics.end();
    expect(log).toHaveBeenLastCalledWith(
        "vr session ended",
        expect.objectContaining({ fps: 63, slowFrames: 0.1 })
    );
});

test("stops listening once ended", () => {
    const { key, onVolume, diagnostics } = setup();
    diagnostics.end();
    key("keydown", { key: "AudioVolumeUp" });
    expect(onVolume).not.toHaveBeenCalled();
});

test("reports input changes, a few times at most", () => {
    const { session, log } = setup();
    for (let i = 0; i < 15; i++)
        session.dispatchEvent(new Event("inputsourceschange"));
    expect(
        log.mock.calls.filter(([name]) => name === "vr inputs changed")
    ).toHaveLength(10);
});
