import { VoiceInputs } from "./VoiceInputs";
import {
    FakeContext,
    FakeStream,
    reaches,
    sourceOf,
} from "@utils/voiceChat/audioFakes";

function setup() {
    const inputs = new VoiceInputs(FakeContext as any);
    const context = FakeContext.last;
    const destinationOf = (id: string) =>
        (inputs as any).bots.get(id).destination;
    return { inputs, context, destinationOf };
}

it("lets each avatar hear the mic, the peers and the other avatars, never itself", () => {
    const { inputs, context, destinationOf } = setup();
    const mic = new FakeStream();
    const peer = new FakeStream();
    inputs.setMic(mic as any);
    inputs.inputFor("romy");
    inputs.setPeers({ p1: peer as any });
    inputs.inputFor("maya");

    const romyVoice = new FakeStream();
    const mayaVoice = new FakeStream();
    inputs.setBotVoice("romy", romyVoice as any);
    inputs.setBotVoice("maya", mayaVoice as any);

    const romy = destinationOf("romy");
    const maya = destinationOf("maya");
    for (const into of [romy, maya]) {
        expect(reaches(sourceOf(context, mic), into)).toBe(true);
        expect(reaches(sourceOf(context, peer), into)).toBe(true);
    }
    expect(reaches(sourceOf(context, mayaVoice), romy)).toBe(true);
    expect(reaches(sourceOf(context, romyVoice), maya)).toBe(true);
    expect(reaches(sourceOf(context, romyVoice), romy)).toBe(false);
    expect(reaches(sourceOf(context, mayaVoice), maya)).toBe(false);
});

it("silences the mic while the visitor is muted", () => {
    const { inputs } = setup();
    inputs.setMicEnabled(false);
    expect((inputs as any).micGain.gain.value).toBe(0);
    inputs.setMicEnabled(true);
    expect((inputs as any).micGain.gain.value).toBe(1);
});

it("follows peers coming and going", () => {
    const { inputs, context, destinationOf } = setup();
    inputs.inputFor("romy");
    const a = new FakeStream();
    const b = new FakeStream();
    inputs.setPeers({ a: a as any, b: b as any });
    expect(inputs.peerCount).toBe(2);
    inputs.setPeers({ b: b as any });
    expect(inputs.peerCount).toBe(1);
    expect(reaches(sourceOf(context, a), destinationOf("romy"))).toBe(false);
    expect(reaches(sourceOf(context, b), destinationOf("romy"))).toBe(true);
});

it("removes an avatar and closes everything on dispose", () => {
    const { inputs, context } = setup();
    const input = inputs.inputFor("romy") as any;
    inputs.removeBot("romy");
    expect(input.getTracks()[0].stopped).toBe(true);
    inputs.dispose();
    expect(context.closed).toBe(true);
});
