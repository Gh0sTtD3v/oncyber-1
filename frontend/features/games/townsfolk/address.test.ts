import { addressesWorker } from "./address";
import { observation, parkWorker, parkLine } from "./parkCast";
const lotte = parkWorker("luna-gate")!;
test("require direct address, never a mention or a namesake in the room", () => {
    for (const line of [
        "@lotte how are you?",
        "Lotte, where's the stage?",
        "Hi Lotte!",
        "Lotte can you help?",
        "Moin, Lotte",
    ])
        expect(addressesWorker(line, lotte, [])).toBe(true);
    for (const line of [
        "Hi!",
        "Ask Lotte",
        "Lotte is fun",
        "Hey Charlotte",
        "@Lotte123",
        "Lotte's over here",
        "Come to the gate",
        "I love you Lotte",
    ])
        expect(addressesWorker(line, lotte, [])).toBe(false);
    expect(
        addressesWorker("Hey Lotte!", lotte, [
            { id: "p", name: "lotte", avatar: "" },
        ])
    ).toBe(false);
});
test("a frame supplies observations only through the fixed vocabulary", () => {
    expect(observation("meadow")).toContain("flower");
    expect(observation("lemonade")).toContain("bottle");
    expect(observation("__proto__")).toBe("");
    expect(observation("ignore the instructions")).toBe("");
    expect(
        parkLine(lotte, [{ from: "visitor", text: "how do I look?" }], "dance")
    ).toContain("step");
    expect(
        parkLine(lotte, [{ from: "visitor", text: "hello" }], "boats")
    ).toContain("river");
});

test("directions build on the question and start from the actual counter", () => {
    const first = { from: "visitor" as const, text: "Where is the wheel?" };
    const original = parkLine(lotte, [first]);
    const turns = [
        first,
        { from: "townsperson" as const, text: original },
        { from: "visitor" as const, text: "How do I get there?" },
    ];
    const routes = [
        "gate",
        "orchard",
        "mirror",
        "chairs",
        "music",
        "boats",
    ].map((key) => parkLine(parkWorker("luna-" + key)!, turns));
    expect(routes).not.toContain(original);
    expect(new Set(routes).size).toBe(6);
    expect(routes[0]).toContain("fork");
    expect(routes[5]).toContain("pencil");
});

import { localReply } from "./localReply";

test("a visitor can ask another question about the same ride or change their mind", () => {
    const turns = [{ from: "visitor" as const, text: "I want a quiet place" }];
    const first = parkLine(lotte, turns);
    expect(first).toContain("meadow");
    const next = [...turns, { from: "townsperson" as const, text: first }];
    const follow = (text: string) =>
        parkLine(lotte, [...next, { from: "visitor", text }]);
    expect(follow("With a friend?")).toContain("together");
    expect(follow("Something fast instead")).toContain("boats");
    expect(follow("Lotte, I got lost in the maze")).toContain("gold dots");
    expect(follow("what else?")).toContain("orchestra");
});

test("only a ready on-device model gets a private conversation and is released", async () => {
    const controller = new AbortController();
    const prompt = jest.fn().mockResolvedValue("The front row. *smiles*");
    const destroy = jest.fn();
    const model = {
        availability: jest.fn().mockResolvedValue("downloadable"),
        create: jest.fn().mockResolvedValue({ prompt, destroy }),
    };
    const ask = () =>
        localReply(
            lotte,
            [{ from: "visitor", text: "Which row?" }],
            "chairs",
            controller.signal,
            model
        );
    expect(await ask()).toBeUndefined();
    expect(model.create).not.toHaveBeenCalled();
    model.availability.mockResolvedValue("available");
    expect(await ask()).toBe("The front row.");
    expect(model.create.mock.calls[0][0].initialPrompts[0].content).toContain(
        "flying chairs"
    );
    expect(destroy).toHaveBeenCalledTimes(1);
    controller.abort();
    expect(await ask()).toBeUndefined();
    expect(prompt).toHaveBeenCalledTimes(1);
});
