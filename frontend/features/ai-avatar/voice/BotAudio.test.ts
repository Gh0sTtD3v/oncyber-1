/** @jest-environment jsdom */
import { AiBus, BotAudio } from "./BotAudio";
import {
    FakeContext,
    FakeStream,
    FakeTrack,
    reaches,
    sourceOf,
} from "@utils/voiceChat/audioFakes";

// jsdom has no MediaStream; peers are re-wrapped in one.
(globalThis as any).MediaStream = class {
    constructor(public tracks: any[]) {}
    getAudioTracks() {
        return this.tracks;
    }
};

beforeEach(() => {
    jest.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
        () => {}
    );
});
afterEach(() => jest.restoreAllMocks());

function bot(id: string, bus: AiBus, mic = new FakeStream()) {
    const audio = new BotAudio(id, id, mic as any, bus, FakeContext as any);
    const context = FakeContext.last;
    const input = (audio as any).inputDestination;
    return { audio, context, input, mic };
}

it("hears the mic only in range, and not while muted", () => {
    const { audio, context, input, mic } = bot("romy", new AiBus());
    const gain = () => (audio as any).micGain.gain.value;
    expect(reaches(sourceOf(context, mic), input)).toBe(true);
    // Out of range until told otherwise.
    expect(gain()).toBe(0);
    audio.setHearing(true, {});
    expect(gain()).toBe(1);
    audio.setMicMuted(true);
    expect(gain()).toBe(0);
    audio.setMicMuted(false);
    expect(gain()).toBe(1);
    audio.setHearing(false, {});
    expect(gain()).toBe(0);
});

it("hears other visitors only while they are in range", () => {
    const { audio, context, input } = bot("romy", new AiBus());
    const peer = new FakeStream();
    audio.connectRemoteAudio({ p1: peer as any });
    const gain = (audio as any).connectedPeers.get("p1").gain;
    expect(reaches(context.sources[1], input)).toBe(true);
    expect(gain.gain.value).toBe(0);
    audio.setHearing(false, { p1: true });
    expect(gain.gain.value).toBe(1);
    audio.setHearing(false, { p1: false });
    expect(gain.gain.value).toBe(0);
});

it("hears each visitor in range once, and again on a new track", () => {
    const { audio, context, input } = bot("romy", new AiBus());
    const first = new FakeTrack();
    audio.connectRemoteAudio({ p1: new FakeStream([first]) as any });
    audio.connectRemoteAudio({ p1: new FakeStream([first]) as any });
    expect(context.sources.length).toBe(2); // mic + p1
    expect(reaches(context.sources[1], input)).toBe(true);

    first.stop();
    audio.connectRemoteAudio({ p1: new FakeStream([first]) as any });
    expect(context.sources.length).toBe(2); // ended: nothing to hear
    audio.connectRemoteAudio({ p1: new FakeStream() as any });
    expect(context.sources.length).toBe(3);
    expect(audio.peerCount).toBe(1);
});

it("plays its voice from an element in the page; the others hear it, it doesn't", () => {
    const bus = new AiBus();
    const romy = bot("romy", bus);
    const voice = new FakeStream();
    romy.audio.playOutput(voice as any);
    const element = document.querySelector("audio")!;
    expect(element.srcObject).toBe(voice);
    expect(element.autoplay).toBe(true);
    expect(romy.audio.output).toBe(voice);
    // Never its own voice.
    expect(sourceOf(romy.context, voice)).toBeUndefined();

    // A character that starts later still hears it (replayed), once in
    // range.
    const maya = bot("maya", bus);
    expect(reaches(sourceOf(maya.context, voice), maya.input)).toBe(true);
    const romyGain = (maya.audio as any).heardBots.get("romy");
    expect(romyGain.gain.value).toBe(0);
    maya.audio.setHearing(false, {}, { romy: true });
    expect(romyGain.gain.value).toBe(1);
    maya.audio.setHearing(false, {}, { romy: false });
    expect(romyGain.gain.value).toBe(0);

    romy.audio.dispose();
    expect(document.querySelector("audio")).toBeNull();
    expect(romy.context.closed).toBe(true);
    // Gone from the bus: a third character doesn't hear it.
    const ada = bot("ada", bus);
    expect(sourceOf(ada.context, voice)).toBeUndefined();
});
