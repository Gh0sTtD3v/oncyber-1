import assert from "assert";
import { planVoice, voiceMemory, VOICE_RULES, VoicePerson, VoiceArea, encodeView, readArea, PEER_HEAR, PEER_SEND } from "../src/voice/plan";

const person = (id: string, x: number, z = 0, extra: Partial<VoicePerson> = {}): VoicePerson => ({ id, x, z, ready: true, ...extra });
const view = (views: ReturnType<typeof planVoice>, id: string) => views.get(id)!;
const heard = (views: ReturnType<typeof planVoice>, id: string) =>
    view(views, id)
        .peers.filter((p) => p.hear)
        .map((p) => p.id);
const linked = (views: ReturnType<typeof planVoice>, id: string) => view(views, id).peers.map((p) => p.id);

describe("voice plan", () => {
    it("two people hear each other anywhere up to the largest circle", () => {
        const views = planVoice([person("a", 0), person("b", 90)], [], voiceMemory(), 0, 0);
        assert.deepStrictEqual(heard(views, "a"), ["b"]);
        assert.deepStrictEqual(heard(views, "b"), ["a"]);
        assert.strictEqual(view(views, "a").radius, 100);
        // few people: a heard voice never fades below the floor
        assert.strictEqual(view(views, "a").floor, VOICE_RULES.fewFloor);
        const peer = view(views, "a").peers[0];
        assert.ok(peer.send && peer.hear);
    });

    it("a crowd shrinks the circle, never below 20 m", () => {
        const crowd = Array.from({ length: 40 }, (_, i) => person(`p${String(i).padStart(2, "0")}`, (i % 8) * 1.5, Math.floor(i / 8) * 1.5));
        const views = planVoice(crowd, [], voiceMemory(), 0, 0);
        const v = view(views, "p00");
        assert.strictEqual(v.radius, 20);
        assert.strictEqual(v.floor, 0);
        // hears at most 8, connects at most 8 + 6
        assert.ok(heard(views, "p00").length <= 8);
        assert.ok(v.peers.length <= 14);
    });

    it("budgets hold with 200 people in one spot, both ways", () => {
        const crowd = Array.from({ length: 200 }, (_, i) => person(`p${String(i).padStart(3, "0")}`, Math.cos(i) * 3, Math.sin(i) * 3, { phone: i % 3 === 0 }));
        const views = planVoice(crowd, [], voiceMemory(), 0, 0);
        for (const p of crowd) {
            const v = view(views, p.id);
            assert.ok(v.peers.length <= (p.phone ? 10 : 14), `${p.id} has ${v.peers.length}`);
            assert.ok(v.peers.filter((x) => x.hear).length <= (p.phone ? 6 : 8));
            // links are symmetric, and hear/send agree across the pair
            for (const peer of v.peers) {
                const back = view(views, peer.id).peers.find((x) => x.id === p.id);
                assert.ok(back, `${peer.id} misses ${p.id}`);
                assert.strictEqual(back!.send, peer.hear);
            }
        }
    });

    it("the circle changes slowly", () => {
        const memory = voiceMemory();
        const far = [person("a", 0), person("b", 60)];
        planVoice(far, [], memory, 0, 0);
        const crowd = [...far, ...Array.from({ length: 10 }, (_, i) => person(`c${i}`, 1 + i * 0.2))];
        const views = planVoice(crowd, [], memory, 250, 0.25);
        // 100 m minus 3 m/s over a quarter second
        assert.strictEqual(view(views, "a").radius, 99.3);
    });

    it("someone walking past a listener's edge doesn't flicker", () => {
        const memory = voiceMemory();
        const crowd = Array.from({ length: 12 }, (_, i) => person(`c${String(i).padStart(2, "0")}`, 1 + i * 0.1, 1));
        let changes = 0;
        let last: boolean | null = null;
        // c00's circle is 20 m; w walks back and forth across 19-23 m
        for (let t = 0; t < 80; t++) {
            const x = 21 + 2 * Math.sin(t / 3);
            const views = planVoice([...crowd, person("w", x, 0)], [], memory, t * 250, 0.25);
            const hears = heard(views, "c00").includes("w");
            if (last !== null && hears !== last) changes++;
            last = hears;
        }
        assert.ok(changes <= 1, `flickered ${changes} times`);
    });

    it("people just past the circle are warm: connected, nobody heard", () => {
        const crowd = Array.from({ length: 10 }, (_, i) => person(`c${i}`, i * 0.5));
        const views = planVoice([...crowd, person("w", 26)], [], voiceMemory(), 0, 0);
        const w = view(views, "w").peers;
        assert.ok(w.length > 0);
        // w's own circle reaches the crowd, but crowd members' circles do not reach w
        assert.ok(w.every((p) => !p.send));
    });

    it("muted people are not heard but stay connected", () => {
        const views = planVoice([person("a", 0), person("b", 5, 0, { muted: true })], [], voiceMemory(), 0, 0);
        assert.deepStrictEqual(heard(views, "a"), []);
        assert.deepStrictEqual(linked(views, "a"), ["b"]);
        assert.deepStrictEqual(heard(views, "b"), ["a"]);
    });

    it("a group area is heard at full volume; outsiders murmur", () => {
        const bench: VoiceArea = { id: "bench", mode: "group", shape: { kind: "circle", x: 0, z: 0, r: 2 } };
        const people = [person("a", 0), person("b", 1), person("c", 8)];
        const views = planVoice(people, [bench], voiceMemory(), 0, 0);
        assert.deepStrictEqual(view(views, "a").area, { id: "bench", mode: "group", count: 2 });
        assert.strictEqual(view(views, "a").peers.find((p) => p.id === "b")!.mode, "area");
        assert.strictEqual(view(views, "a").peers.find((p) => p.id === "c")!.mode, "murmur");
        assert.strictEqual(view(views, "c").peers.find((p) => p.id === "a")!.mode, "murmur");
    });

    it("a logical group hears its members wherever they are", () => {
        const boat: VoiceArea = { id: "table:boat-1", mode: "group", members: ["a", "b"] };
        const views = planVoice([person("a", 0), person("b", 500)], [boat], voiceMemory(), 0, 0);
        assert.deepStrictEqual(heard(views, "a"), ["b"]);
    });

    it("a private area is silent both ways", () => {
        const back: VoiceArea = { id: "back", mode: "private", members: ["a", "b"] };
        const views = planVoice([person("a", 0), person("b", 1), person("c", 2)], [back], voiceMemory(), 0, 0);
        assert.deepStrictEqual(heard(views, "a"), ["b"]);
        assert.deepStrictEqual(linked(views, "c"), []);
    });

    it("a shape counts after a short dwell", () => {
        const memory = voiceMemory();
        const bench: VoiceArea = { id: "bench", mode: "group", shape: { kind: "circle", x: 10, z: 0, r: 2 } };
        planVoice([person("a", 0)], [bench], memory, 0, 0);
        assert.strictEqual(view(planVoice([person("a", 10)], [bench], memory, 100, 0.1), "a").area, null);
        assert.strictEqual(view(planVoice([person("a", 10)], [bench], memory, 500, 0.4), "a").area, null);
        assert.strictEqual(view(planVoice([person("a", 10)], [bench], memory, 900, 0.4), "a").area!.id, "bench");
        // a step just outside the edge keeps you in
        assert.strictEqual(view(planVoice([person("a", 12.5)], [bench], memory, 1200, 0.3), "a").area!.id, "bench");
    });

    it("3 stage speakers reach 100 listeners each", () => {
        const speakers = ["s1", "s2", "s3"];
        const stage: VoiceArea = { id: "talk", mode: "stage", shape: { kind: "box", x: 0, z: 0, w: 200, d: 200 }, speakers };
        const people = [...speakers.map((id, i) => person(id, i)), ...Array.from({ length: 100 }, (_, i) => person(`l${String(i).padStart(3, "0")}`, (i % 10) * 3, 10 + Math.floor(i / 10) * 3))];
        const views = planVoice(people, [stage], voiceMemory(), 0, 0);
        for (const s of speakers) assert.strictEqual(view(views, s).peers.filter((p) => p.send).length, 102);
        for (let i = 0; i < 100; i++) {
            const id = `l${String(i).padStart(3, "0")}`;
            for (const s of speakers) assert.ok(heard(views, id).includes(s), `${id} misses ${s}`);
        }
    });

    it("a phone or a slow upload reaches fewer stage listeners", () => {
        const stage: VoiceArea = { id: "talk", mode: "stage", members: [], shape: { kind: "circle", x: 0, z: 0, r: 500 }, speakers: ["s", "slow"] };
        const people = [person("s", 0, 0, { phone: true }), person("slow", 1, 0, { uploadKbps: 1200 }), ...Array.from({ length: 60 }, (_, i) => person(`l${String(i).padStart(2, "0")}`, i))];
        const views = planVoice(people, [stage], voiceMemory(), 0, 0);
        assert.strictEqual(view(views, "s").peers.filter((p) => p.send).length, 31);
        assert.strictEqual(view(views, "slow").peers.filter((p) => p.send).length, 41);
    });

    it("encodes compactly and reads areas safely", () => {
        const views = planVoice([person("a", 0), person("b", 1)], [], voiceMemory(), 0, 0);
        const wire = encodeView(view(views, "a"), 1.9);
        assert.deepStrictEqual(wire.p, [["b", PEER_HEAR | PEER_SEND]]);
        assert.strictEqual(wire.u, 1.9);
        assert.strictEqual(readArea({ id: "x y", mode: "group" }), null);
        assert.strictEqual(readArea({ id: "x", mode: "loud" }), null);
        assert.strictEqual(readArea({ id: "x", mode: "group", shape: { kind: "circle", x: 0, z: 0, r: -1 } }), null);
        assert.deepStrictEqual(readArea({ id: "x", mode: "group", shape: { kind: "circle", x: 0, z: 0, r: 2, extra: 1 } }), { id: "x", mode: "group", shape: { kind: "circle", x: 0, z: 0, r: 2 } });
    });

    it("uses room units", () => {
        // 190 units = 100 m at 1.9 units a metre
        const rules = { ...VOICE_RULES, unitsPerMeter: 1.9 };
        const views = planVoice([person("a", 0), person("b", 189)], [], voiceMemory(), 0, 0, rules);
        assert.deepStrictEqual(heard(views, "a"), ["b"]);
        const none = planVoice([person("a", 0), person("b", 240)], [], voiceMemory(), 0, 0, rules);
        assert.deepStrictEqual(heard(none, "a"), []);
    });
});
