/** @jest-environment jsdom */
import { RoomVoice } from "./roomVoice";

function input() {
    const track = Object.assign(new EventTarget(), {
        kind: "audio",
        enabled: true,
        readyState: "live",
        muted: false,
        stop: jest.fn(),
    });
    const tracks = [track];
    return {
        track,
        stream: { getTracks: () => tracks, getAudioTracks: () => tracks },
    };
}

function setup() {
    const room = new RoomVoice({ sessionId: "me" } as any, {
        volume: () => 0.3,
        onChange: jest.fn(),
    });
    const mock = {
        publish: jest.fn(),
        leave: jest.fn(),
        checkMicrophone: jest.fn().mockResolvedValue("ok"),
        replaceLocalTrack: jest.fn(async (stream, track) => {
            stream.getTracks()[0] = track;
        }),
    };
    Object.assign(room, { voice: mock, listening: Promise.resolve() });
    const capture = jest.fn();
    Object.defineProperty(navigator, "mediaDevices", {
        value: { getUserMedia: capture },
        configurable: true,
    });
    return { room, capture, mock };
}
afterEach(() => {
    Reflect.deleteProperty(navigator, "mediaDevices");
    jest.useRealTimers();
});
test("an unplugged microphone stops reporting live and the next press replaces it", async () => {
    jest.useFakeTimers();
    const { room, capture, mock } = setup();
    const a = input(),
        b = input();
    capture.mockResolvedValueOnce(a.stream).mockResolvedValueOnce(b.stream);
    await room.toggle();
    expect(room.state).toBe("live");
    await room.toggle();
    expect(a.track.enabled).toBe(false);
    await room.toggle();
    expect(capture).toHaveBeenCalledTimes(1);
    a.track.readyState = "ended";
    a.track.dispatchEvent(new Event("ended"));
    expect(room.state).toBe("muted");
    expect(room.error).toMatch(/disconnect/);
    await room.toggle();
    expect(mock.replaceLocalTrack).toHaveBeenCalledWith(a.stream, b.track);
    expect(mock.publish).toHaveBeenCalledTimes(1);
    expect(room.state).toBe("live");
    expect(room.error).toBe("");
    room.close();
    expect(b.track.stop).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
});
test("overlapping clicks request one mic and leaving during the permission prompt releases it", async () => {
    const { room, capture, mock } = setup();
    const a = input();
    let grant: (s: unknown) => void;
    capture.mockReturnValue(
        new Promise((resolve) => {
            grant = resolve;
        })
    );
    const first = room.toggle();
    await room.toggle();
    expect(capture).toHaveBeenCalledTimes(1);
    room.close();
    grant(a.stream);
    await first;
    expect(a.track.stop).toHaveBeenCalledTimes(1);
    expect(mock.publish).not.toHaveBeenCalled();
});
test("blocked playback can resume on a gesture without requesting the listener's mic", async () => {
    const { room, capture } = setup();
    const audio = {
        paused: true,
        play: jest
            .fn()
            .mockRejectedValueOnce(new Error("blocked"))
            .mockResolvedValue(undefined),
        pause: jest.fn(),
    };
    (room as any).audio.set("guest", audio);
    (room as any).play("guest", audio);
    await Promise.resolve();
    await Promise.resolve();
    expect(room.error).toMatch(/Tap/);
    window.dispatchEvent(new Event("pointerdown"));
    await Promise.resolve();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(room.error).toBe("");
    expect(capture).not.toHaveBeenCalled();
    room.close();
    window.dispatchEvent(new Event("keydown"));
    expect(audio.play).toHaveBeenCalledTimes(2);
});

test("only a live input can transfer, disabled, to a matching room", async () => {
    const { room, capture } = setup();
    const source = input(),
        held = input();
    const clone = jest.fn(() => held.track);
    Object.assign(source.track, { clone });
    capture.mockResolvedValue(source.stream);
    expect(room.holdInput()).toBeNull();
    await room.toggle();
    await room.toggle();
    expect(room.holdInput()).toBeNull();
    await room.toggle();
    source.track.muted = true;
    expect(room.holdInput()).toBeNull();
    source.track.muted = false;
    expect(room.holdInput()).toBe(held.track);
    expect(held.track.enabled).toBe(false);
    expect(clone).toHaveBeenCalledTimes(1);
    room.close();
    expect(source.track.stop).toHaveBeenCalled();
    expect(held.track.stop).not.toHaveBeenCalled();
    room.restoreInput(held.track as any);
    expect(held.track.stop).toHaveBeenCalled();
});
