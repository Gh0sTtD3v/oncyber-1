import * as THREE from "three/webgpu";
import { vec4 } from "three/tsl";
import type { figureAvatarOf } from "@features/procedural-avatar/catalogue";
import { madeCode } from "@features/procedural-avatar/made";
import type {
    CastStage,
    CastWorn,
    FigureCast,
    FigureCharacter,
} from "@features/procedural-avatar/figure/cast";
import type { StyledFigure } from "@features/procedural-avatar/figure/createFigure";
import type { FigureMaker } from "@features/procedural-avatar/figure/maker";
import type { FigureStyle } from "@features/procedural-avatar/figure/style";
import type { LobbyAvatar, LobbyBakedClip } from "./avatarAdapter";
import { avatarLighting } from "./avatarLighting";

/**
 * Figure avatars drawn as one.
 *
 * An avatar from a file is a crowd of its own: its meshes, its clips
 * baked for its bones, a few draws for everyone who wears that file. A
 * figure avatar is not a file but a description (a style and a variation
 * of it), and a room of them is a room of descriptions, few alike. Drawn
 * as avatars from files are, each would be read, styled and baked on the
 * page's own thread and drawn by itself.
 *
 * So they are drawn as a family. One bare figure is read, and its clips
 * baked, once. Each visitor's character is made off the page's thread
 * (and kept between visits: see figure/maker.ts) and joins a cast, where
 * it is a row of the tables every figure is drawn from (figure/cast.ts):
 * three draws for each size on screen, and one more for their hair,
 * whoever is there.
 *
 * Everyone wears the bodysuit, which is its wearer's look and is drawn
 * on its body (figure/suit.ts), and the figure's one head of hair, worn
 * from its file: one mesh for all, in each wearer's own colour, lit as
 * the lobby lights avatars.
 *
 * What a wearer is drawn with can be compiled by the card before it is
 * added (`FigurePage.ready`), in the background, so that the picture
 * does not stop for it when the wearer first shows.
 */

type Spec = NonNullable<ReturnType<typeof figureAvatarOf>>;
type Figures = typeof import("@features/procedural-avatar/figure");

/** How many figures a page of the family holds: as a crowd's page does. */
export const FIGURE_PAGE_CAPACITY = 256;

/** How many addresses' wearers are kept at hand: see `wear`. */
const KEPT_WEARERS = 256;

/** The height every avatar is made, as avatars from files are. */
const HEIGHT = 1.8;

/** What a figure avatar's address comes to: who is to be drawn. */
export interface FigureWearer {
    character: FigureCharacter;
    look: FigureStyle;
    /** Its hair, as the file has it: none on a figure with no head bone. */
    hair: THREE.BufferGeometry | null;
    /** 0 to 1: what sets its blinks apart from the others'. */
    seed: number;
    /**
     * What makes it the height avatars are, hair and all, and then as
     * much taller or shorter as this one of its character stands
     * (figure/vary.ts); and how far up it is moved to stand on its
     * soles: as an avatar from a file is measured and set down.
     */
    scale: number;
    lift: number;
    /** How tall it stands beside its character: 1 is as tall. */
    tall: number;
}

/**
 * Has the card compile what a cast is drawn with, once it has set the
 * stage it is given: see `FigureCast.rehearse`.
 */
export type FigureCompile = (stage: CastStage) => PromiseLike<unknown>;

/** A page of the family: a cast, and who is in it. */
export interface FigurePage {
    cast: FigureCast;
    /**
     * Have the card ready to draw a wearer before it is added, so that
     * its first picture does not wait on shaders being compiled (see
     * `FigureCast.rehearse`); with no wearer, what every figure is drawn
     * with. Resolves when it is ready, or could not be made so, with what
     * gives back the hold it took on what the wearer wears: call that
     * once the wearer has been added, or will not be.
     */
    ready(compile: FigureCompile, wearer?: FigureWearer): Promise<() => void>;
    /** Take a visitor in: which figure of the cast it is. */
    add(wearer: FigureWearer): number;
    remove(index: number): void;
    /** How many are in it. */
    readonly size: number;
    dispose(): void;
}

export interface FigureFamily {
    /**
     * Take a baked clip in: the first of its frames among the family's
     * poses. Its frames are rows from there on.
     */
    addClip(baked: LobbyBakedClip): number;
    /** Bytes of poses kept. */
    readonly bytes: number;
    /** Make ready what an address describes. */
    wear(spec: Spec): Promise<FigureWearer>;
    newPage(): FigurePage;
    dispose(): void;
}

/**
 * A family drawn from `source`: the bare figure as an avatar
 * (`FIGURE_FAMILY_URL` in avatarAdapter.ts), whose clips are every figure
 * avatar's. `file` is the figure's file, for making characters from.
 */
export async function createFigureFamily(
    source: LobbyAvatar,
    scene: THREE.Scene,
    file: Promise<ArrayBuffer>,
    options: {
        /**
         * Have bodies and hair read their figure's colours once a vertex
         * and not once a pixel: see `FigureCastOptions.looksOnce`.
         */
        looksOnce?: boolean;
        /** For checking it: a maker in place of the family's own. */
        makerFor?: (figures: Figures) => FigureMaker;
    } = {}
): Promise<FigureFamily> {
    const figure = source.figure as StyledFigure | undefined;
    const part = figure
        ? source.bakeParts?.findIndex(
              (baked) => baked.geometry === figure.meshes.body.geometry
          ) ?? -1
        : -1;
    if (!figure || part < 0)
        throw new Error("Figure avatars need the figure they are made from");
    const [figures, { hairFile }, { castHairOf }, { DEFAULT_HAIR }] =
        await Promise.all([
            import("@features/procedural-avatar/figure"),
            import("@features/procedural-avatar/figure/wearHair"),
            import("@features/procedural-avatar/figure/castHair"),
            import("@features/procedural-avatar/figure/hairFiles"),
        ]);
    const maker = options.makerFor
        ? options.makerFor(figures)
        : figures.createFigureMaker(file);
    const { skeleton } = figure.meshes.body;
    const bones = skeleton.bones.length;
    const names = skeleton.bones.map((bone) => bone.name);
    const head = names.findIndex((name) => /_C_Head$/.test(name));

    // Every clip's frames, one after another: a frame is every bone's
    // matrix, from where the resting figure's vertices are to where the
    // avatar's root has them.
    const poses = {
        bones,
        capacity: 0,
        data: new Float32Array(0),
        version: 0,
    };

    // Where a resting vertex is under the avatar's root, before any
    // pose: what an avatar is measured in, to be made the height avatars
    // are and set on the ground.
    source.root.updateMatrixWorld(true);
    const rests = new THREE.Matrix4()
        .copy(source.root.matrixWorld)
        .invert()
        .multiply(figure.meshes.body.matrixWorld).elements;
    const measure = (
        character: FigureCharacter,
        worn: THREE.BufferGeometry | null
    ) => {
        let low = Infinity;
        let high = -Infinity;
        const take = (x: number, y: number, z: number) => {
            const up = rests[1] * x + rests[5] * y + rests[9] * z + rests[13];
            if (up < low) low = up;
            if (up > high) high = up;
        };
        const run = (data: ArrayLike<number>, stride: number) => {
            for (let at = 0; at + 2 < data.length; at += stride)
                take(data[at], data[at + 1], data[at + 2]);
        };
        run(character.body, figures.CHARACTER_CELLS.body * 4);
        run(character.face, figures.CHARACTER_CELLS.face * 4);
        run(character.ink, figures.CHARACTER_CELLS.ink * 4);
        if (character.hair) run(character.hair.level(0).position, 3);
        const places = worn?.getAttribute("position");
        if (places)
            for (let v = 0; v < places.count; v++)
                take(places.getX(v), places.getY(v), places.getZ(v));
        const tall = high - low;
        if (!(tall > 0)) throw new Error("This figure has no height");
        return { scale: HEIGHT / tall, lift: -low };
    };

    const wearers = new Map<string, Promise<FigureWearer>>();
    const pages = new Set<FigurePage>();
    let disposed = false;

    return {
        addClip(baked) {
            const frames = baked.parts[part];
            const each = bones * 16;
            if (frames.length !== baked.frameCount * each)
                throw new Error("This clip is of another figure");
            const first = poses.capacity;
            const needed = (first + baked.frameCount) * each;
            if (needed > poses.data.length) {
                const grown = new Float32Array(
                    Math.max(needed, poses.data.length * 2)
                );
                grown.set(poses.data);
                poses.data = grown;
            }
            poses.data.set(frames, first * each);
            poses.capacity = first + baked.frameCount;
            poses.version++;
            return first;
        },
        get bytes() {
            return poses.capacity * bones * 64;
        },
        wear(spec) {
            const key = spec.made
                ? `${spec.style}/made/${madeCode(spec.made)}`
                : `${spec.style}/${spec.look}`;
            let wearer = wearers.get(key);
            if (!wearer) {
                const base =
                    figures.FIGURE_STYLES[spec.style] ||
                    figures.STAGEHAND_STYLE;
                // Each variation is a person of its own: a look, one of
                // the bodies its character comes in, and a height; or the
                // person a visitor made with the sliders.
                const person = figures.figurePerson(base, spec);
                // Its hair is worn from the file, on a head with none of
                // its own; and it wears the bodysuit.
                const look = {
                    ...figures.styleWearing(person.style, null),
                    suit: figures.madeSuit(figures.BODYSUIT, spec.made),
                };
                const { tall, seed } = person;
                wearer = Promise.all([
                    maker.make(look),
                    head >= 0 ? hairFile(DEFAULT_HAIR) : null,
                ]).then(([character, hair]) => {
                    const { scale, lift } = measure(character, hair);
                    return {
                        character,
                        look,
                        hair,
                        seed,
                        scale: scale * tall,
                        lift,
                        tall,
                    };
                });
                wearers.set(key, wearer);
                wearer.catch(() => wearers.delete(key));
                // What an address comes to is cheap to work out again
                // (its character is the maker's to keep): only the last
                // few hundred are kept at hand.
                if (wearers.size > KEPT_WEARERS)
                    wearers.delete(wearers.keys().next().value);
            }
            return wearer;
        },
        newPage() {
            if (disposed) throw new Error("This family is gone");
            const cast = figures.createFigureCast(figure, {
                capacity: FIGURE_PAGE_CAPACITY,
                poses,
                reveal: true,
                looksOnce: !!options.looksOnce,
            });
            cast.object.name = "lobby-figure-family";
            cast.object.userData.lobbyCrowd = true;
            scene.add(cast.object);
            /** The hair, as this cast wears it: made for one cast. */
            let hair: CastWorn | null = null;
            /** Which character each figure is, to give it back. */
            const playing = new Map<number, number>();
            /** A wearer as this cast takes one in: its character's number. */
            const taken = (wearer: FigureWearer) => {
                if (wearer.hair && !hair) {
                    // As a figure that wears it by itself is lit in the
                    // lobby (wearHair.ts, avatarMaterials.ts).
                    const material = new THREE.MeshLambertNodeMaterial();
                    material.name = "FigureHair";
                    material.vertexColors = true;
                    material.colorNode = vec4(cast.wearer.brows, 1);
                    material.lightsNode = avatarLighting(Math.PI);
                    hair = castHairOf(
                        DEFAULT_HAIR,
                        wearer.hair,
                        head,
                        material
                    );
                }
                return cast.add(
                    wearer.character,
                    wearer.hair && hair ? [hair] : []
                );
            };
            const page: FigurePage = {
                cast,
                async ready(compile, wearer) {
                    if (!wearer) {
                        await cast.rehearse(compile).catch(() => undefined);
                        return () => undefined;
                    }
                    // Held as a character of the cast meanwhile, so that
                    // what was compiled for it is still there when it is
                    // added.
                    const character = taken(wearer);
                    let held = true;
                    await cast
                        .rehearse(compile, character)
                        // Compiled when it is first drawn, then.
                        .catch(() => undefined);
                    return () => {
                        if (held && pages.has(page)) cast.remove(character);
                        held = false;
                    };
                },
                add(wearer) {
                    let index = 0;
                    while (playing.has(index)) index++;
                    if (index >= FIGURE_PAGE_CAPACITY)
                        throw new RangeError("This page is full");
                    const character = taken(wearer);
                    playing.set(index, character);
                    cast.set(index, {
                        character,
                        look: wearer.look,
                        seed: wearer.seed,
                        shown: true,
                        reveal: null,
                        // Until it is told how it stands.
                        pose: 0,
                    });
                    cast.count = Math.max(cast.count, index + 1);
                    return index;
                },
                remove(index) {
                    const character = playing.get(index);
                    if (character === undefined) return;
                    playing.delete(index);
                    cast.clear(index);
                    cast.remove(character);
                    let count = 0;
                    for (const at of playing.keys())
                        count = Math.max(count, at + 1);
                    cast.count = count;
                },
                get size() {
                    return playing.size;
                },
                dispose() {
                    if (!pages.delete(page)) return;
                    cast.dispose();
                    hair?.geometry.dispose();
                    hair?.material.dispose();
                    hair = null;
                    playing.clear();
                },
            };
            pages.add(page);
            return page;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const page of [...pages]) page.dispose();
            maker.dispose();
            wearers.clear();
        },
    };
}
