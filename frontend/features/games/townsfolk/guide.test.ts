import { parkLine, parkWorker, type ParkTurn } from "./parkCast";
import { guideAnswer, repeats } from "./guide";
import { addressesWorker } from "./address";
function conversation(cast = "luna-gate") {
    const person = parkWorker(cast)!;
    const turns: ParkTurn[] = [];
    return (text: string) => {
        turns.push({ from: "visitor", text });
        const reply = parkLine(person, turns);
        expect(repeats(turns, reply)).toBe(false);
        turns.push({ from: "townsperson", text: reply });
        return reply;
    };
}
test("artist, directions and a follow-up work from one counter", () => {
    const ask = conversation();
    expect(ask("Who made the mirrors?")).toMatch(/Salvador Dalí/);
    expect(ask("What can I see inside it?")).toMatch(/triangle/i);
    expect(ask("Who built the wheel?")).toMatch(/Basquiat/);
    expect(ask("Can two of us go together?")).toMatch(/share/);
    expect(ask("Who built the wheel?")).toMatch(/Basquiat/);
});
test("the show has a real running order", () => {
    const ask = conversation("luna-music");
    expect(ask("Who wrote Odeon?")).toMatch(/Nazareth/);
    expect(ask("Which piece comes after it?")).toMatch(/Joplin|Entertainer/);
    expect(ask("Who wrote the Entertainer?")).toMatch(/Joplin/);
    expect(ask("How can I conduct?")).toMatch(/Conduct the orchestra.*fader/);
});
test("a name belongs to this conversation and greetings do not loop", () => {
    const ask = conversation();
    ask("Please call me Noor.");
    expect(ask("What was my name?")).toContain("Noor");
    expect(conversation("luna-mirror")("What was my name?")).not.toContain(
        "Noor"
    );
    for (let k = 0; k < 4; k++) ask("Hello!");
});

test("a casual DM starts a conversation offline and before asking a model", () => {
    const fritzi = parkWorker("luna-music")!;
    for (const text of [
        "whatsup fritz",
        "What’s up, Fritz?",
        "Hey Fritzi, what's up?",
        "yo how r u",
        "what up",
        "whats up",
        "wazzup",
        "wassup",
        "sup",
        "wyd",
        "hru",
        "how’s it going?",
        "Fritz how you doin",
        "whats good bro",
        "wsp fritzi",
    ]) {
        const turns: ParkTurn[] = [{ from: "visitor", text }];
        const line = guideAnswer(fritzi, turns);
        expect(line).toMatch(/Odeon.*bottles/);
        expect(parkLine(fritzi, turns)).toEqual(line);
    }
    expect(conversation("luna-music")("Can I call you Fritz?")).toMatch(
        /friends call me Fritz/
    );
    // Nicknames are private. A player called Fritz keeps their room messages.
    expect(addressesWorker("whatsup fritz", fritzi, [])).toBe(false);
    expect(
        addressesWorker("hey Fritz", fritzi, [
            { name: "Fritz", id: "1", avatar: "" },
        ])
    ).toBe(false);
});
test("Fritzi remembers the music through short follow-ups, then switches to a ride", () => {
    const ask = conversation("luna-music");
    expect(ask("whatsup fritz")).toMatch(/high note/);
    expect(ask("how do you do that?")).toMatch(/spoon/);
    expect(ask("who wrote it?")).toMatch(/Nazareth/);
    expect(ask("can i play it?")).toMatch(/Odeon.*fader/);
    expect(ask("and what comes after it?")).toMatch(/Joplin|Entertainer/);
    expect(ask("what’s up with the wheel?")).toMatch(/Basquiat/);
    expect(ask("can i share it?")).toMatch(/Two/);
    expect(ask("thanks fritz")).toMatch(/Any time/);
});
test("all six have individual replies, including to the next question", () => {
    const greetings = new Set<string>(),
        details = new Set<string>();
    for (const cast of [
        "gate",
        "music",
        "mirror",
        "orchard",
        "chairs",
        "boats",
    ]) {
        const ask = conversation("luna-" + cast);
        const hello = ask("wassup");
        const more = ask("really?");
        expect(hello + more).not.toMatch(
            /not sure|guess|catch that|lost|another way|know enough/i
        );
        greetings.add(hello);
        details.add(more);
        ask("yo how are you?");
    }
    expect(greetings.size).toBe(6);
    expect(details.size).toBe(6);
});
test("a greeting with a specific request leaves the question intact", () => {
    const ask = conversation("luna-music");
    expect(ask("hey Fritz who made the wheel?")).toMatch(/Basquiat/);
    expect(ask("Fritzi, where are the boats?")).toMatch(/dirt path/);
    expect(ask("How do I paddle?")).toMatch(/Space.*current/);
    expect(ask("can we go together?")).toMatch(/one rower/);
    expect(
        guideAnswer(parkWorker("luna-music")!, [
            { from: "visitor", text: "whats up with the clouds tonight?" },
        ])
    ).toBeUndefined();
});
test("private introductions and corrections are scoped to the current visitor and attendant", () => {
    const ask = conversation("luna-music");
    expect(ask("my name is Rayan")).toMatch(/Rayan/);
    expect(ask("call me Ray")).toContain("Ray");
    expect(ask("whats my name?")).toMatch(/Ray\./);
    expect(conversation("luna-mirror")("whats my name?")).not.toContain("Ray");
});

test("Fritzi explains both west stands, timing, scoring, scores and replay", () => {
    const ask = conversation("luna-music");
    expect(ask("how do I play here?")).toMatch(/Play stand.*15 seconds/);
    expect(ask("how do can game streaks work?")).toMatch(
        /10 points.*five times.*50/
    );
    expect(ask("what about gold?")).toMatch(/30 points.*five.*half a second/);
    expect(ask("can we play together?")).toMatch(/Two can play.*Watch stand/);
    expect(ask("can I take the toys home?")).toMatch(/stay here/);
    expect(ask("where are the high scores?")).toMatch(/Press I/);
    expect(ask("how do I play the can game again?")).toMatch(
        /R plays again.*E takes/
    );
    expect(ask("where are the boats?")).toMatch(/dirt path/);
    expect(ask("Where is the can game?")).toMatch(/Schießbude/);
    expect(ask("how long is a round?")).toMatch(/15 seconds.*first shot/);
    expect(ask("where do I buy a lemonade?")).toMatch(/Limonade stands/);
    expect(conversation()("Where is the gallery?")).toMatch(
        /west walk.*two stands/
    );
});

test("the mixer is on the stage, with a separate marching programme", () => {
    const ask = conversation();
    expect(ask("Where is the Concert Stage?")).toMatch(/right.*12/);
    expect(ask("How do I play Odeon?")).toMatch(/left and right.*Odeon.*fader/);
    expect(ask("How do I change the volume?")).toMatch(
        /drag.*up and down.*R resets/
    );
    expect(ask("Can I mute a section?")).toMatch(/Swap, Solo or Mute/);
    expect(ask("How do I change tempo?")).toMatch(/no section selected.*tempo/);
    expect(ask("How do I switch to the marching band?")).toMatch(
        /8.*marching band/
    );
});

test("a question after the river gets a real answer before any activity reaction", () => {
    const hanno = parkWorker("luna-boats")!;
    const turns: ParkTurn[] = [
        {
            from: "visitor",
            text: "What can you tell me about the swing boats?",
        },
    ];
    const first = parkLine(hanno, turns, "boats");
    expect(first).toMatch(/Attersee.*W and S.*river/);
    turns.push(
        { from: "townsperson", text: first },
        {
            from: "visitor",
            text: "I hit a few rocks! What makes Luna Luna special to you?",
        }
    );
    expect(parkLine(hanno, turns, "boats")).toMatch(/ride the art/);
});

test("the spiral is a separate map link from the glass maze", () => {
    const ask = conversation();
    expect(ask("Who made the Spiral Labyrinth?")).toMatch(
        /Susanne Schmögner.*own link/
    );
    expect(ask("How do I get through the spiral?")).toMatch(
        /Rimbaud.*Take poem.*Walk deeper.*Exit spiral/
    );
    expect(ask("I’m lost in the glass maze")).toMatch(/gold dots/);
    expect(ask("Who designed the Glass Labyrinth?")).toMatch(
        /Roy Lichtenstein.*08/
    );
});

test.each<[string, RegExp]>([
    ["Which carousel is which?", /Haring.*01.*Brauer.*05/],
    ["How do I spread wings in Dalídom?", /R for Spread/],
    ["How do I leave the orchestra?", /Space.*E leaves/],
    ["How do I tour with Pip?", /Tour with Pip.*Next stop.*End tour/],
    ["How do I fly on the Carousel of Dreams?", /Take flight.*W.*A or D/],
    ["How do I land the Firebird?", /Space.*B.*hover.*R to return/],
    ["How many lives in the dodge game?", /three lives.*44 serves.*Solo/],
    ["Can we waltz together?", /each.*Waltz/],
    ["Where is the Pencil Pavilion?", /Next reel.*The lost hat.*Crank/],
    ["How do I get a wedding certificate?", /Save certificate/],
    [
        "How do I play the picture puzzle?",
        /eyes, noses and mouths.*Next row.*Shuffle/,
    ],
    ["Who made Night Owl?", /Park edition.*20/],
    ["Which stop is the Flower Dial?", /stop 17/],
    ["What number is the Spiral Labyrinth?", /separate Spiral Labyrinth link/],
    ["What number is Night Owl?", /stop 20/],
    ["Which stop is the Concert Stage?", /stop 12/],
    ["Where is the Flower Dial?", /painted animals.*Open the flowers/],
    ["Who made the Palace of the Winds?", /Manfred Deix.*13/],
    ["How do I play Shadow Ballet?", /Play.*Next dance/],
])("a current park answer for %s", (text, expected) => {
    expect(conversation()(text)).toMatch(expected);
});
