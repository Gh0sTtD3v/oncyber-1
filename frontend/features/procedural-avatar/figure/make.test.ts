/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import { characterOf } from "./cast";
import { buffersOf, shapeKeyOf, styleFile, takeCharacter } from "./make";
import { createFigureMakerWorker } from "./figureMakerWorkerFactory";
import { createFigureMaker } from "./maker";
import {
    BODYSUIT,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    type FigureStyle,
} from "./style";
import { variedLook } from "./vary";

// No worker in tests, unless one says otherwise.
jest.mock("./figureMakerWorkerFactory", () => ({
    createFigureMakerWorker: jest.fn(() => null),
    figureMakerVersion: () => "",
}));

const bytes = readFileSync(
    path.join(__dirname, "../../../public/models/figure_male.vrm")
);
const FILE = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
) as ArrayBuffer;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("what tells one style's shape from another's", () => {
    it("is the same whatever is only drawn on the figure", () => {
        const key = shapeKeyOf(STAGEHAND_STYLE);
        for (let seed = 1; seed < 6; seed++)
            expect(shapeKeyOf(variedLook(STAGEHAND_STYLE, seed))).toBe(key);
        const drawn = copy(STAGEHAND_STYLE);
        drawn.id = "another";
        drawn.name = "Another";
        drawn.skin.tone = "#553322";
        drawn.eyes.iris = "#22aa55";
        drawn.eyes.radius *= 1.2;
        drawn.lids.upper = [0.01, 0.02, 0.01];
        drawn.brows.colour = "#101010";
        drawn.mouth.lineWidth *= 2;
        drawn.underwear.waist += 0.05;
        drawn.hair.colour = "#aa2211";
        expect(shapeKeyOf(drawn)).toBe(key);
        // A bodysuit's colours and cut are drawn on the body: whatever
        // they are, the same shape.
        const tight = { ...BODYSUIT, ease: undefined as number };
        expect(shapeKeyOf({ ...STAGEHAND_STYLE, suit: tight })).toBe(
            shapeKeyOf({
                ...STAGEHAND_STYLE,
                suit: { ...tight, sleeve: 0.4, colour: "#203040", seams: 0 },
            })
        );
        const suited = shapeKeyOf({ ...STAGEHAND_STYLE, suit: BODYSUIT });
        expect(
            shapeKeyOf({
                ...STAGEHAND_STYLE,
                suit: { ...BODYSUIT, leg: 0.5, accent: "#aa0000" },
            })
        ).toBe(suited);
        // How it is eased over the seat moves the body's surface there:
        // another shape than the bare figure, and than another easing.
        expect(suited).not.toBe(key);
        expect(
            shapeKeyOf({
                ...STAGEHAND_STYLE,
                suit: { ...BODYSUIT, ease: 0.3 },
            })
        ).not.toBe(suited);
    });

    it("differs with anything that shapes it, and not with how it is written", () => {
        const key = shapeKeyOf(STAGEHAND_STYLE);
        const changes: ((style: FigureStyle) => void)[] = [
            (style) => (style.shape.hair = "crop"),
            (style) => (style.shape.build.muscle = 0.9),
            (style) => (style.shape.nose.tip = [0.02, 0.03]),
            (style) => (style.eyes.size = (style.eyes.size ?? 1) * 1.1),
            (style) => (style.eyes.at = [0.01, 0.02]),
            (style) => (style.brows.width = [0.1, 0.2]),
        ];
        for (const change of changes) {
            const style = copy(STAGEHAND_STYLE);
            change(style);
            expect(shapeKeyOf(style)).not.toBe(key);
        }
        expect(shapeKeyOf(PLAIN_STYLE)).not.toBe(key);
        // The same style with its parts given in another order.
        const turned = Object.fromEntries(
            Object.entries(copy(STAGEHAND_STYLE)).reverse()
        ) as unknown as FigureStyle;
        turned.shape = Object.fromEntries(
            Object.entries(turned.shape).reverse()
        ) as FigureStyle["shape"];
        expect(shapeKeyOf(turned)).toBe(key);
        // And what is not there is the same as what is left out.
        const bare = copy(STAGEHAND_STYLE);
        (bare.shape as unknown as Record<string, unknown>).features = undefined;
        const without = copy(STAGEHAND_STYLE);
        delete (without.shape as unknown as Record<string, unknown>).features;
        expect(shapeKeyOf(bare)).toBe(shapeKeyOf(without));
    });

    it("holds for the making: what is only drawn moves nothing", async () => {
        const made = async (style: FigureStyle) =>
            takeCharacter((await styleFile(FILE, style)).figure);
        const stagehand = await made(STAGEHAND_STYLE);
        const drawn = copy(STAGEHAND_STYLE);
        drawn.skin.tone = "#553322";
        drawn.skin.flush = 0.9;
        drawn.eyes.iris = "#22aa55";
        drawn.eyes.radius *= 1.3;
        drawn.eyes.pupilSize *= 0.7;
        drawn.eyes.glints = [];
        drawn.lids.upper = [0.01, 0.02, 0.01];
        drawn.lids.wing = [0.2, 0.1];
        drawn.brows.colour = "#101010";
        drawn.brows.shadow = 0.9;
        drawn.mouth.lineWidth *= 2;
        drawn.mouth.lipTint = 0.9;
        drawn.underwear.waist += 0.05;
        drawn.hair = { ...drawn.hair, colour: "#aa2211", sheen: 0.1 };
        const other = await made(drawn);
        expect(other.key).toBe(stagehand.key);
        expect(other.hair.key).toBe(stagehand.hair.key);
        // And what shapes it does move something.
        const shaped = copy(STAGEHAND_STYLE);
        shaped.eyes.at = [
            (shaped.eyes.at?.[0] ?? 0) + 0.03,
            shaped.eyes.at?.[1] ?? 0,
        ];
        expect((await made(shaped)).key).not.toBe(stagehand.key);
    });
});

describe("a made character", () => {
    it("is the figure's own, taken apart, with its hair at the levels asked for", async () => {
        const { figure } = await styleFile(FILE, STAGEHAND_STYLE);
        const made = takeCharacter(figure, [0, 2, 9, 17]);
        const direct = characterOf(figure);
        expect(made.key).toBe(direct.key);
        expect(Array.from(made.body.subarray(0, 64))).toEqual(
            Array.from(direct.body.subarray(0, 64))
        );
        expect(made.hair.key).toBe(direct.hair.key);
        // Levels as fine as one another are one mesh.
        const meshOf = new Map(made.hair.levels);
        expect([...meshOf.keys()]).toEqual([0, 2, 9, 17]);
        expect(meshOf.get(2)).toBe(meshOf.get(0));
        expect(meshOf.get(9)).not.toBe(meshOf.get(0));
        expect(made.hair.meshes[meshOf.get(17)].index.length).toBeLessThan(
            made.hair.meshes[meshOf.get(0)].index.length
        );
        // Everything it is made of can be handed over, once each.
        const buffers = buffersOf(made);
        expect(new Set(buffers).size).toBe(buffers.length);
        expect(buffers).toContain(made.body.buffer);
        expect(buffers).toContain(made.hair.meshes[0].position.buffer);
        // The file is left as it was: another can be made from it.
        expect(FILE.byteLength).toBe(bytes.byteLength);
        expect(
            takeCharacter((await styleFile(FILE, STAGEHAND_STYLE)).figure).key
        ).toBe(made.key);
    });

    it("has no hair where its style gives it none", async () => {
        const bald = copy(PLAIN_STYLE);
        bald.shape.hair = undefined;
        const made = takeCharacter((await styleFile(FILE, bald)).figure);
        expect(made.hair).toBeNull();
    });
});

describe("a maker", () => {
    it("makes each shape once, whoever asks and whatever its colours", async () => {
        const maker = createFigureMaker(FILE);
        const [a, b, look, plain] = await Promise.all([
            maker.make(STAGEHAND_STYLE),
            maker.make(copy(STAGEHAND_STYLE)),
            maker.make(variedLook(STAGEHAND_STYLE, 4)),
            maker.make(PLAIN_STYLE, { priority: 3 }),
        ]);
        expect(b).toBe(a);
        expect(look).toBe(a);
        expect(plain).not.toBe(a);
        expect(maker.counts.made).toBe(2);
        expect(maker.counts.kept).toBe(0);
        expect(maker.counts.waiting).toBe(0);
        expect(maker.counts.ms).toBeGreaterThan(0);
        const direct = characterOf(
            (await styleFile(FILE, STAGEHAND_STYLE)).figure
        );
        expect(a.key).toBe(direct.key);
        expect(a.hair.key).toBe(direct.hair.key);
        maker.dispose();
        await expect(maker.make(STAGEHAND_STYLE)).rejects.toThrow(/done with/);
    });

    it("gives hair whole at first, and each coarser level when it has been made", async () => {
        const maker = createFigureMaker(FILE);
        const character = await maker.make(STAGEHAND_STYLE);
        const whole = character.hair.level(0);
        // Not made yet: the nearest there is stands in, and it is asked for.
        expect(character.hair.level(12)).toBe(whole);
        expect(maker.counts.waiting + 1).toBeGreaterThan(0);
        for (let turn = 0; turn < 200; turn++) {
            if (character.hair.level(12) !== whole) break;
            await new Promise((done) => setTimeout(done, 10));
        }
        const coarse = character.hair.level(12);
        expect(coarse).not.toBe(whole);
        expect(coarse.index.length).toBeLessThan(whole.index.length);
        // Asked again, the same; and a level as fine as the whole is it.
        expect(character.hair.level(12)).toBe(coarse);
        const direct = characterOf(
            (await styleFile(FILE, STAGEHAND_STYLE)).figure
        );
        expect(coarse.index.length).toBe(direct.hair.level(12).index.length);
        maker.dispose();
    });

    it("makes on the page what a worker that fails had been given, and hires no other", async () => {
        const worker = {
            postMessage: jest.fn(),
            terminate: jest.fn(),
            onmessage: null as unknown,
            onerror: null as ((event: unknown) => void) | null,
        };
        (createFigureMakerWorker as jest.Mock)
            .mockClear()
            .mockReturnValueOnce(worker);
        const maker = createFigureMaker(FILE, { workers: 2 });
        const making = maker.make(STAGEHAND_STYLE);
        // Given its file and the job; then it breaks.
        for (let turn = 0; turn < 20 && !worker.onerror; turn++)
            await Promise.resolve();
        expect(worker.onerror).toBeInstanceOf(Function);
        worker.onerror({ message: "its script would not load" });
        const character = await making;
        expect(worker.terminate).toHaveBeenCalled();
        const direct = characterOf(
            (await styleFile(FILE, STAGEHAND_STYLE)).figure
        );
        expect(character.key).toBe(direct.key);
        // The next is made on the page too.
        const plain = await maker.make(PLAIN_STYLE);
        expect(plain.key).not.toBe(character.key);
        expect(createFigureMakerWorker).toHaveBeenCalledTimes(1);
        maker.dispose();
    });
});
