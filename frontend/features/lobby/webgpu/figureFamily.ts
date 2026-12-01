import * as THREE from "three/webgpu";
import { vec4 } from "three/tsl";
import type { figureAvatarOf } from "@features/procedural-avatar/catalogue";
import type {
    CastOutfit,
    CastStage,
    FigureCast,
    FigureCharacter,
} from "@features/procedural-avatar/figure/cast";
import type { TriangleCutter } from "@features/procedural-avatar/figure/castOutfit";
import type { StyledFigure } from "@features/procedural-avatar/figure/createFigure";
import type { FigureMaker } from "@features/procedural-avatar/figure/maker";
import type { OutfitFile } from "@features/procedural-avatar/figure/outfitFiles";
import type { FigureStyle } from "@features/procedural-avatar/figure/style";
import type { LoadedOutfit } from "@features/procedural-avatar/figure/wearClothes";
import type { LobbyAvatar, LobbyBakedClip } from "./avatarAdapter";
import { avatarLighting } from "./avatarLighting";

/**
 * Figure avatars drawn as one.
 *
 * An avatar from a file is a crowd of its own: its meshes, its clips
 * baked for its bones, a few draws for everyone who wears that file. A
 * figure avatar is not a file but a description (a style, a variation of
 * it, a cut of hair, an outfit), and a room of them is a room of
 * descriptions, few alike. Drawn as avatars from files are, each would be
 * read, styled and baked on the page's own thread and drawn by itself.
 *
 * So they are drawn as a family. One bare figure is read, and its clips
 * baked, once. Each visitor's character is made off the page's thread
 * (and kept between visits: see figure/maker.ts) and joins a cast, where
 * it is a row of the tables every figure is drawn from (figure/cast.ts):
 * three draws for each size on screen, and one more for each head of
 * hair and each outfit worn at that size, whoever is there.
 *
 * Hair is worn from the hair files, as it has been: one mesh a file for
 * all who wear it, in each wearer's own colour, lit as the lobby lights
 * avatars. Asked to (`grownHair`), it is grown on each character's own
 * head instead, from the cut its hair's name stands for.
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
    outfit: { entry: OutfitFile; file: LoadedOutfit } | null;
    /** The shoes it wears beside an outfit that has none, if any. */
    shoes: { entry: OutfitFile; file: LoadedOutfit } | null;
    /** The hair it wears from a file, if its hair is not grown on it. */
    hair: { id: string; geometry: THREE.BufferGeometry } | null;
    /** 0 to 1: what sets its blinks apart from the others'. */
    seed: number;
    /**
     * What makes it the height avatars are, hair, shoes and all, and how
     * far up it is moved to stand on its soles: as an avatar from a file
     * is measured and set down.
     */
    scale: number;
    lift: number;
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
        /** Grow each character's hair on its own head: see above. */
        grownHair?: boolean;
        /**
         * Put the shoes there are on everyone whose outfit has none of
         * its own, whether or not their address asks for shoes.
         */
        shoesForAll?: boolean;
        /**
         * Keep each sewn outfit's texture of folds on the card at one
         * byte a pixel, not four: see `leanFolds` in figure/shading.ts.
         */
        leanFolds?: boolean;
        /**
         * Have bodies and hair read their figure's colours once a vertex
         * and not once a pixel: see `FigureCastOptions.looksOnce`.
         */
        looksOnce?: boolean;
        /**
         * Draw avatars under this many pixels tall with their clothes as
         * paint on their bodies: see `FigureCastOptions.paintUnder`.
         */
        paintUnder?: number;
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
    const [
        figures,
        { OUTFIT_FILES, SHOE_FILES, DEFAULT_SHOES, takesShoes },
        { outfitFile },
        { castOutfitOf },
        { hairFile },
        { castHairOf },
    ] = await Promise.all([
        import("@features/procedural-avatar/figure"),
        import("@features/procedural-avatar/figure/outfitFiles"),
        import("@features/procedural-avatar/figure/wearClothes"),
        import("@features/procedural-avatar/figure/castOutfit"),
        import("@features/procedural-avatar/figure/wearHair"),
        import("@features/procedural-avatar/figure/castHair"),
    ]);
    const grownHair = !!options.grownHair;
    const maker = options.makerFor
        ? options.makerFor(figures)
        : figures.createFigureMaker(file);
    // Clothes are drawn with fewer triangles the smaller their wearer is
    // on screen, as avatars from files are drawn far off, though by the
    // figure's finer rule (see figure/castOutfit.ts). Optional: without
    // it everyone's clothes are drawn whole.
    const cutter: TriangleCutter | undefined = await import("meshoptimizer")
        .then(async ({ MeshoptSimplifier }) => {
            await MeshoptSimplifier.ready;
            return MeshoptSimplifier as TriangleCutter;
        })
        .catch(() => undefined);
    const { skeleton } = figure.meshes.body;
    // The figure's own body at rest: what clothes are painted on, where
    // small avatars' are.
    const body = options.paintUnder
        ? (() => {
              const place =
                  figure.meshes.body.geometry.getAttribute("position");
              const positions = new Float32Array(place.count * 3);
              for (let v = 0; v < place.count; v++) {
                  positions[v * 3] = place.getX(v);
                  positions[v * 3 + 1] = place.getY(v);
                  positions[v * 3 + 2] = place.getZ(v);
              }
              // The bone that carries each vertex most.
              const bone =
                  figure.meshes.body.geometry.getAttribute("skinIndex");
              const share =
                  figure.meshes.body.geometry.getAttribute("skinWeight");
              const carriers = new Uint16Array(place.count);
              for (let v = 0; v < place.count; v++) {
                  let most = 0;
                  for (let k = 1; k < 4; k++)
                      if (
                          share.getComponent(v, k) > share.getComponent(v, most)
                      )
                          most = k;
                  carriers[v] = bone.getComponent(v, most);
              }
              return {
                  positions,
                  index: figure.levels.index("body", 0)
                      .array as ArrayLike<number>,
                  carriers,
              };
          })()
        : undefined;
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
        outfit: LoadedOutfit | null,
        shoes: LoadedOutfit | null,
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
        for (const geometry of [outfit?.geometry, shoes?.geometry, worn]) {
            const places = geometry?.getAttribute("position");
            if (places)
                for (let v = 0; v < places.count; v++)
                    take(places.getX(v), places.getY(v), places.getZ(v));
        }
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
            // Shoes go beside an outfit that has none, where asked for.
            const shod =
                spec.shoes ??
                (options.shoesForAll && takesShoes(spec.outfit)
                    ? DEFAULT_SHOES
                    : null);
            const key = [
                spec.style,
                spec.look,
                spec.hair,
                spec.outfit,
                shod,
            ].join("/");
            let wearer = wearers.get(key);
            if (!wearer) {
                const base =
                    figures.FIGURE_STYLES[spec.style] ||
                    figures.STAGEHAND_STYLE;
                // Its hair is worn from a file, on a head with none of
                // its own; or grown on its own head, in the cut named.
                const filed = !grownHair && head >= 0 ? spec.hair : null;
                const look = figures.styleWearing(
                    spec.look ? figures.variedLook(base, spec.look) : base,
                    grownHair ? spec.hair : null
                );
                const entry = spec.outfit
                    ? OUTFIT_FILES[spec.outfit]
                    : undefined;
                const pair = shod ? SHOE_FILES[shod] : undefined;
                wearer = Promise.all([
                    maker.make(look),
                    entry ? outfitFile(entry.file) : null,
                    pair ? outfitFile(pair.file) : null,
                    filed ? hairFile(filed) : null,
                ]).then(([character, worn, shoes, hair]) => ({
                    character,
                    look,
                    outfit: entry && worn ? { entry, file: worn } : null,
                    shoes: pair && shoes ? { entry: pair, file: shoes } : null,
                    hair: filed && hair ? { id: filed, geometry: hair } : null,
                    seed: (spec.look * 0.618) % 1,
                    ...measure(character, worn, shoes, hair),
                }));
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
                paintUnder: options.paintUnder,
            });
            cast.object.name = "lobby-figure-family";
            cast.object.userData.lobbyCrowd = true;
            scene.add(cast.object);
            /** An outfit is made for one cast, and so is a head of hair. */
            const outfits = new Map<string, CastOutfit>();
            const hairs = new Map<string, CastOutfit>();
            /** Which character each figure is, to give it back. */
            const playing = new Map<number, number>();
            const dressed = (
                worn: FigureWearer["outfit"]
            ): CastOutfit | null => {
                if (!worn) return null;
                let made = outfits.get(worn.entry.id);
                if (!made) {
                    made = castOutfitOf(
                        worn.entry,
                        worn.file,
                        names,
                        cast.wearer,
                        cutter,
                        undefined,
                        !!options.leanFolds,
                        body
                    );
                    outfits.set(worn.entry.id, made);
                }
                return made;
            };
            /** A wearer as this cast takes one in: its character's number. */
            const taken = (wearer: FigureWearer) => {
                const outfit = dressed(wearer.outfit);
                const also: CastOutfit[] = [];
                const shoes = dressed(wearer.shoes);
                if (shoes) also.push(shoes);
                if (wearer.hair) {
                    let hair = hairs.get(wearer.hair.id);
                    if (!hair) {
                        // As a figure that wears it by itself is lit in
                        // the lobby (wearHair.ts, avatarMaterials.ts).
                        const material = new THREE.MeshLambertNodeMaterial();
                        material.name = "FigureHair";
                        material.vertexColors = true;
                        material.colorNode = vec4(cast.wearer.brows, 1);
                        material.lightsNode = avatarLighting(Math.PI);
                        hair = castHairOf(
                            wearer.hair.id,
                            wearer.hair.geometry,
                            head,
                            material,
                            cutter
                        );
                        hairs.set(wearer.hair.id, hair);
                    }
                    also.push(hair);
                }
                return cast.add(wearer.character, outfit, also);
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
                    for (const worn of [
                        ...outfits.values(),
                        ...hairs.values(),
                    ]) {
                        worn.geometry.dispose();
                        worn.material.dispose();
                    }
                    outfits.clear();
                    hairs.clear();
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
