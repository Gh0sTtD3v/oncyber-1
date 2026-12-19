import { MicMix } from "./micMix";
import { FakeContext, FakeStream, reaches, sourceOf } from "./audioFakes";

function setup() {
    const mic = new FakeStream();
    const mix = new MicMix(mic as any, FakeContext as any);
    const context = FakeContext.last;
    const destination = (mix as any).destination;
    return { mic, mix, context, destination };
}

it("mixes the mic and the extra voices into one track", () => {
    const { mic, mix, context, destination } = setup();
    const ai = new FakeStream();
    mix.setExtras([ai as any]);
    expect(reaches(sourceOf(context, mic), destination)).toBe(true);
    expect(reaches(sourceOf(context, ai), destination)).toBe(true);
    expect(mix.track).toBe(destination.stream.getAudioTracks()[0]);
});

it("mutes the mic with its gain, so the voices keep playing", () => {
    const { mix } = setup();
    mix.setMicEnabled(false);
    expect(mix.micEnabled).toBe(false);
    expect((mix as any).gain.gain.value).toBe(0);
    expect(mix.track.enabled).toBe(true);
});

it("keeps exactly the extras it is given", () => {
    const { mix, context, destination } = setup();
    const a = new FakeStream();
    const b = new FakeStream();
    mix.setExtras([a as any, b as any]);
    mix.setExtras([b as any]);
    expect(mix.extraCount).toBe(1);
    expect(reaches(sourceOf(context, a), destination)).toBe(false);
    // An empty stream adds nothing.
    mix.setExtras([b as any, new FakeStream([]) as any]);
    expect(mix.extraCount).toBe(1);
});

it("swaps the microphone, and stops the mic on dispose", () => {
    const { mic, mix, context, destination } = setup();
    const next = new FakeStream();
    mix.setMic(next as any);
    expect(mic.getTracks()[0].stopped).toBe(true);
    expect(reaches(sourceOf(context, next), destination)).toBe(true);
    const ai = new FakeStream();
    mix.setExtras([ai as any]);
    mix.dispose();
    expect(next.getTracks()[0].stopped).toBe(true);
    // The voices belong to someone else.
    expect(ai.getTracks()[0].stopped).toBe(false);
    expect(context.closed).toBe(true);
});
