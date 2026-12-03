/**
 * The ateliers: one big floor with a workshop for each thing the avatar kit
 * does (holding, bowling, racket shots, traversal, generated moves,
 * walking), many procedural avatars at work in each. Fly the camera from
 * one to the next; close to an atelier, its parameters open, so each
 * behaviour can be tried at any setting.
 *
 * `npm run lab` in games/kits/avatar, then /ateliers.html. Generated clips
 * are read from lab/clips/manifest.json when it is there (see
 * lab/clips/README.md); without it the sport ateliers play a stand-in.
 */
import * as THREE from "three/webgpu";
import * as tumble from "tumble.js";
import wasm from "tumble.js/tumble.wasm?url";
import {
    applyTraversal,
    checkKimodo,
    bodyCapsules,
    clearance,
    heldSegment,
    createAvatar,
    createTraversal,
    fitMove,
    kimodoClip,
    kimodoMoments,
    lobbyMotionSource,
    paceMove,
    momentWithin,
    planStrike,
    type BodyPoint,
    type StrikePlan,
    readNpz,
    smoothKimodo,
    walkTraversal,
    walkerMotion,
    type KimodoMoment,
    type LoadedMove,
    type TraversalMoves,
} from "@oncyber/avatar-kit";
import locomotionUrl from "@oncyber/avatar-kit/motion/locomotion.json?url";
import coreUrl from "@oncyber/avatar-kit/motion/lobby-core.lcp?url";
import airUrl from "@oncyber/avatar-kit/motion/lobby-air.lcp?url";
import { createBodySync, createPhysicsWorld } from "@oncyber/kit-physics";
import { createWalker, REAL_JUMP } from "@oncyber/kit-locomotion";
import {
    FIGURE_URLS,
    STAGEHAND_STYLE,
    loadFigure,
    variedLook,
    wearClothes,
    wearHair,
} from "../../../../frontend/features/procedural-avatar/figure";

const params = new URLSearchParams(location.search);
const HEIGHT = 1.75;
const fixtures = import.meta.glob("../test/fixtures/kimodo/*.npz", {
    query: "?url",
    import: "default",
}) as Record<string, () => Promise<string>>;

// ---------------------------------------------------------------- the world

const renderer = new THREE.WebGPURenderer({ antialias: true });
await renderer.init();
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9bccd);
scene.fog = new THREE.Fog(0xa9bccd, 60, 160);
scene.add(new THREE.HemisphereLight(0xe6edff, 0x51483d, 1.7));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(20, 40, 25);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 400);

await tumble.init({ wasm });
const physics = createPhysicsWorld(tumble as any);
const sync = createBodySync(physics);

const PAINT = {
    ground: 0x707c73,
    pad: 0x869188,
    stone: 0xb9b2a6,
    wood: 0xa7794f,
    wall: 0xd7cfc2,
    lane: 0xd9b98a,
    court: 0x3f7a5c,
    line: 0xf2f3f5,
    ball: 0x2b3f8c,
    tennis: 0xd8e645,
    pin: 0xf5f2ea,
};
/** Every solid box, for measuring what goes through one. */
const solids: Array<{
    size: [number, number, number];
    at: [number, number, number];
}> = [];
function block(
    size: [number, number, number],
    at: [number, number, number],
    color: number,
    solid = true
) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(...size),
        new THREE.MeshStandardMaterial({ color, roughness: 0.85 })
    );
    mesh.position.set(...at);
    scene.add(mesh);
    if (solid) solids.push({ size, at });
    if (solid)
        physics.add({
            shape: "box",
            size,
            motion: "static",
            position: at,
        } as any);
    return mesh;
}
block([240, 1, 160], [0, -0.5, 10], PAINT.ground);

/** Words standing in the world. */
function sign(text: string, size = 1) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    const font = "600 44px system-ui, sans-serif";
    context.font = font;
    canvas.width = Math.ceil(context.measureText(text).width) + 48;
    canvas.height = 76;
    context.font = font;
    context.fillStyle = "rgba(16, 18, 22, 0.82)";
    context.beginPath();
    context.roundRect(0, 0, canvas.width, canvas.height, 22);
    context.fill();
    context.fillStyle = "#f2f3f5";
    context.textBaseline = "middle";
    context.fillText(text, 24, canvas.height / 2 + 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture, depthTest: false })
    );
    const height = 0.42 * size;
    sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
    sprite.renderOrder = 5;
    return sprite;
}

// --------------------------------------------------------------- the people

const lobbyClips = await lobbyMotionSource({
    basic: locomotionUrl,
    packs: [coreUrl, airUrl],
})();
const HAIR = ["sakurada", "bob", "short", null];

interface Bot {
    avatar: ReturnType<typeof createAvatar>;
    walker: ReturnType<typeof createWalker>;
    traversal: ReturnType<typeof createTraversal>;
    move: ReturnType<typeof walkTraversal>;
    /** Where it is walking to, if anywhere. */
    target: { x: number; z: number } | null;
    running: boolean;
    /** How hard the stick is pushed, 0 to 1: under half is a walk. */
    pace: number;
    jump: boolean;
    /** It stops at its target (eases off a run); false runs on through it. */
    brake: boolean;
    /** How near its target counts as there (metres). */
    within: number;
    /** A clip it plays in place of walking. */
    emote: string | null;
    /** While set, the bot's body is placed by the atelier, not the walker. */
    carried: { x: number; z: number; heading: number } | null;
    arrived: boolean;
    mode: string;
    /** Made moves the bot plays through its traversal actions. */
    moves: TraversalMoves | null;
    update(seconds: number): void;
    /** Stand it somewhere, facing `heading` (0 faces +z). */
    place(x: number, z: number, heading: number): void;
}
const bots: Bot[] = [];
/** Walk a bot to a point; it has arrived when it gets there. */
function send(bot: Bot, to: { x: number; z: number }) {
    if (!bot.target || bot.target.x !== to.x || bot.target.z !== to.z)
        bot.arrived = false;
    bot.target = to;
}
let look = 0;

function makeBot(x: number, z: number, heading = 0): Bot {
    const seed = ++look;
    const avatar = createAvatar({ height: HEIGHT });
    scene.add(avatar.root);
    const traversal = createTraversal({ world: physics, height: HEIGHT });
    const walker = createWalker(
        { x, z, rotation: heading - Math.PI },
        {
            scale: HEIGHT / 1.8,
            constrain: (s) => traversal.constrain(s),
            // People here jump as people do, not as the lobby does.
            jump: REAL_JUMP,
        }
    );
    traversal.place(x, z);
    const move = walkTraversal(walker, traversal);
    avatar.setGround(traversal.ground);
    avatar.root.position.set(x, 0, z);
    avatar.root.rotation.set(0, heading, 0);
    const style = variedLook(STAGEHAND_STYLE, seed);
    loadFigure(FIGURE_URLS.male, style, { form: "basic" })
        .then(async ({ vrm, figure }) => {
            await Promise.all([
                wearHair(
                    figure,
                    HAIR[seed % HAIR.length],
                    (style as any).brows.colour
                ),
                wearClothes(figure, seed % 3 ? "stagehand" : null),
            ]).catch((error) => console.warn("clothes", error));
            vrm.scene.traverse((o: any) => (o.frustumCulled = false));
            avatar.attach(vrm as any);
            avatar.addClips(lobbyClips);
        })
        .catch((error) => console.error("figure", error));
    // The way it means to go. It comes round to a new target as a person
    // does, on a short arc: turned in a frame, the body spins on the spot.
    let yaw = heading - Math.PI;
    const TURN = 4;
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const bot: Bot = {
        avatar,
        walker,
        traversal,
        move,
        target: null,
        running: false,
        pace: 1,
        jump: false,
        brake: true,
        within: 0.25,
        emote: null,
        carried: null,
        arrived: true,
        mode: "walk",
        moves: null,
        place(px, pz, h) {
            // Standing still: the speed it walked up with, kept, read as
            // a step the first frame after a shot.
            walker.place({
                x: px,
                z: pz,
                rotation: h - Math.PI,
                vx: 0,
                vz: 0,
                vy: 0,
            });
            traversal.place(px, pz);
            avatar.root.position.set(px, 0, pz);
            avatar.root.rotation.set(0, h, 0);
            yaw = h - Math.PI;
        },
        update(seconds) {
            if (bot.carried) {
                const c = bot.carried;
                avatar.root.position.set(c.x, 0, c.z);
                avatar.root.rotation.set(0, c.heading, 0);
                avatar.motion = bot.emote
                    ? { emote: bot.emote }
                    : { speed: 0, grounded: true, stopping: true };
                avatar.drive(seconds);
                return;
            }
            const input = {
                strafe: 0,
                forward: 0,
                yaw,
                running: bot.running,
                jump: bot.jump,
            };
            const state = walker.state;
            if (bot.target) {
                const dx = bot.target.x - state.x,
                    dz = bot.target.z - state.z;
                bot.arrived = Math.hypot(dx, dz) < bot.within;
                if (!bot.arrived) {
                    const off = wrap(Math.atan2(-dx, -dz) - yaw);
                    const most = TURN * seconds;
                    yaw += Math.max(-most, Math.min(most, off));
                    input.yaw = yaw;
                    // Slowly while it is still turning, so the arc is
                    // small and never circles a target that is close.
                    // And easing off over the last strides: nobody goes
                    // from a sprint to standing in one step.
                    const near = Math.hypot(dx, dz);
                    input.forward =
                        -bot.pace *
                        Math.max(0.2, Math.cos(Math.min(1.5, Math.abs(off)))) *
                        (bot.running && bot.brake
                            ? Math.max(0.3, Math.min(1, near / 2.5))
                            : 1);
                    if (bot.brake && near < 2.5) input.running = false;
                }
            }
            const out = move(seconds, input);
            bot.mode = out.mode;
            applyTraversal(avatar, out, seconds, {
                moves: bot.moves ?? undefined,
            });
            if (!out.driving)
                avatar.motion = bot.emote
                    ? { emote: bot.emote }
                    : walkerMotion(walker.state as any, input);
            avatar.drive(seconds);
        },
    };
    bots.push(bot);
    return bot;
}

// ------------------------------------------------------------ made moves

interface Made {
    id: string;
    role: string;
    atelier: string;
    npz: ReturnType<typeof readNpz>;
    move: Pick<LoadedMove, "clip" | "contacts" | "moments">;
    travel: [number, number, number];
    problems: string[];
    /** Back-and-forth between frames, metres. */
    shake: number;
    standIn: boolean;
}
async function readMade(
    url: string,
    entry: {
        id: string;
        role?: string;
        atelier?: string;
        /** Seconds into the clip, when the maker knows them (from footage). */
        moments?: { top?: number; release?: number };
    },
    standIn = false
): Promise<Made> {
    let npz = readNpz(await (await fetch(url)).arrayBuffer());
    // A clip that shakes as made is played cleaned, as a game would.
    if (checkKimodo(npz).shake > 0.003) npz = smoothKimodo(npz);
    const made = kimodoClip(npz, { name: entry.id });
    // A moment the maker gave is that frame; otherwise the top of the
    // wind-up is the hand furthest back, and the release (or the impact)
    // is the hand at its fastest after that.
    const frames = npz.posed_joints.shape[0];
    const given = (seconds: number | undefined) => {
        if (typeof seconds !== "number") return null;
        const share = Math.min(1, Math.max(0, (seconds * 30) / (frames - 1)));
        return { from: share, to: share };
    };
    const [top] = kimodoMoments(npz, [
        {
            name: "top",
            joint: "rightHand",
            pick: "rearmost",
            ...(given(entry.moments?.top) ?? { to: 0.85 }),
        },
    ]);
    const from = Math.min(0.95, top.time / made.clip.duration);
    const [release] = kimodoMoments(npz, [
        {
            name: "release",
            joint: "rightHand",
            pick: "fastest",
            ...(given(entry.moments?.release) ?? { from }),
        },
    ]);
    // A serve's toss leaves the other hand at its highest before contact.
    const [toss] = kimodoMoments(npz, [
        {
            name: "toss",
            joint: "leftHand",
            pick: "highest",
            to: Math.min(1, release.time / made.clip.duration),
        },
    ]);
    const moments: Record<string, KimodoMoment> = { top, release, toss };
    return {
        id: entry.id,
        role: entry.role ?? "move",
        atelier: entry.atelier ?? "moves",
        npz,
        move: { clip: made.clip, contacts: made.contacts, moments },
        travel: made.travel,
        problems: checkKimodo(npz).problems,
        shake: checkKimodo(npz).shake,
        standIn,
    };
}
const made: Made[] = [];
try {
    const manifest = await fetch("./clips/manifest.json").then((r) =>
        r.ok && /json/.test(r.headers.get("content-type") ?? "")
            ? r.json()
            : null
    );
    for (const entry of manifest?.clips ?? [])
        await readMade(`./clips/${entry.file}`, entry)
            .then((m) => made.push(m))
            .catch((error) => console.warn(`clip ${entry.id}`, error));
} catch (error) {
    console.warn("No generated clips", error);
}
const standIns: Made[] = [];
for (const [path, url] of Object.entries(fixtures)) {
    const id = path.split("/").pop()!.replace(".npz", "");
    standIns.push(await readMade(await url(), { id }, true));
}
/** The made moves for a job, or a stand-in so the atelier still runs. */
function movesFor(atelier: string, role: string) {
    const found = made.filter((m) => m.atelier === atelier && m.role === role);
    if (found.length) return found;
    return standIns.filter((m) => m.id === "pick-up");
}

/** A move at a strength: 0 soft, 0.5 as made, 1 as hard as it goes. */
function atPower(source: Made, power: number, name: string) {
    const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
    const swing =
        power < 0.5
            ? lerp(0.65, 1, power * 2)
            : lerp(1, 1.5, (power - 0.5) * 2);
    const windUp = lerp(1.15, 0.8, power);
    return paceMove(
        source.move,
        [
            { to: "top", speed: windUp },
            { to: "release", speed: swing },
            { speed: Math.max(1, swing * 0.85) },
        ],
        { name }
    );
}

/** Kimodo's own space (facing +z) turned to a heading. */
const turned = (x: number, z: number, heading: number) => ({
    x: x * Math.cos(heading) + z * Math.sin(heading),
    z: -x * Math.sin(heading) + z * Math.cos(heading),
});

// ------------------------------------------------------------- the ateliers

type Param =
    | {
          key: string;
          label: string;
          min: number;
          max: number;
          step: number;
          value: number;
          unit?: string;
      }
    | { key: string; label: string; options: string[]; value: string }
    | { key: string; label: string; toggle: true; value: boolean };
interface Atelier {
    name: string;
    about: string;
    at: THREE.Vector3;
    params: Param[];
    update(seconds: number): void;
    changed?(key: string): void;
    /** A line under the parameters: what is happening now. */
    status?(): string;
}
const ateliers: Atelier[] = [];
const value = (atelier: Atelier, key: string) =>
    (atelier.params.find((p) => p.key === key) as any).value;
function pad(name: string, x: number, z: number, w = 16, d = 14) {
    // Paint, not a step: the feet stand on the ground under it.
    block([w, 0.004, d], [x, 0.002, z], PAINT.pad, false);
    const title = sign(name, 2.4);
    title.position.set(x, 4.2, z);
    scene.add(title);
}

// 1. Holding: every kind of thing in a hand that keeps moving.
{
    const at = new THREE.Vector3(-30, 0, 0);
    pad("Holding", at.x, at.z);
    const things = [
        { label: "Bowling ball", ball: 0.108, color: PAINT.ball },
        { label: "Tennis ball", ball: 0.033, color: PAINT.tennis },
        { label: "Basketball", ball: 0.12, color: 0xc86a2b },
        { label: "Racket", handle: 0.017, color: 0x2f7bff },
        { label: "Bat", handle: 0.03, color: PAINT.wood },
    ];
    const holders = things.map((thing, i) => {
        const x = at.x - 5 + i * 2.5;
        const bot = makeBot(x, at.z, 0);
        const object = new THREE.Group();
        scene.add(object);
        const label = sign(thing.label);
        label.position.set(x, 2.25, at.z);
        scene.add(label);
        const aim = new THREE.Vector3();
        bot.avatar.reach("right", aim);
        return { bot, thing, object, aim, x, phase: i * 1.3 };
    });
    const build = (h: (typeof holders)[number]) => {
        const { thing, object, bot } = h;
        bot.avatar.hold("right", null);
        object.clear();
        const material = new THREE.MeshStandardMaterial({
            color: thing.color,
            roughness: 0.4,
        });
        if (thing.ball) {
            const radius = thing.ball * value(atelier, "ball");
            object.add(
                new THREE.Mesh(
                    new THREE.SphereGeometry(radius, 32, 20),
                    material
                )
            );
            bot.avatar.hold("right", object, { grip: "ball", radius });
        } else {
            const radius = thing.handle! * value(atelier, "handle");
            const handle = new THREE.Mesh(
                new THREE.CylinderGeometry(radius, radius, 0.24, 16),
                new THREE.MeshStandardMaterial({ color: 0x202226 })
            );
            handle.position.y = 0.04;
            object.add(handle);
            if (thing.label === "Racket") {
                const head = new THREE.Mesh(
                    new THREE.TorusGeometry(0.13, 0.012, 8, 32),
                    material
                );
                head.position.y = 0.42;
                const throat = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8),
                    material
                );
                throat.position.y = 0.23;
                object.add(head, throat);
            } else {
                const barrel = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.036, radius, 0.6, 16),
                    material
                );
                barrel.position.y = 0.46;
                object.add(barrel);
            }
            bot.avatar.hold("right", object, { radius });
        }
    };
    let time = 0;
    const atelier: Atelier = {
        name: "Holding",
        about: "The hand rests on what it holds and each finger closes only until it touches, at any size of object or avatar.",
        at,
        params: [
            {
                key: "ball",
                label: "Ball size",
                min: 0.5,
                max: 1.6,
                step: 0.05,
                value: 1,
                unit: "×",
            },
            {
                key: "handle",
                label: "Handle thickness",
                min: 0.5,
                max: 2.2,
                step: 0.05,
                value: 1,
                unit: "×",
            },
            {
                key: "size",
                label: "Avatar size",
                min: 0.6,
                max: 1.5,
                step: 0.05,
                value: 1,
                unit: "×",
            },
            { key: "moving", label: "Hand moving", toggle: true, value: true },
        ],
        changed(key) {
            if (key === "size")
                for (const h of holders)
                    h.bot.avatar.setStyle({ scale: value(atelier, "size") });
            for (const h of holders) build(h);
        },
        update(seconds) {
            if (value(atelier, "moving")) time += seconds;
            const k = value(atelier, "size");
            for (const h of holders) {
                const t = time * 1.4 + h.phase;
                h.aim.set(
                    h.x - 0.28 * k + Math.sin(t) * 0.16 * k,
                    (1.12 + Math.sin(t * 2) * 0.14) * k,
                    at.z + (0.36 + Math.cos(t) * 0.08) * k
                );
            }
        },
    };
    ateliers.push(atelier);
    for (const h of holders) build(h);
}

// 2 and 3. A shot with something held: walk up, set, the move at a
// strength, the ball leaving at the move's own moment.
function shotAtelier(config: {
    name: string;
    about: string;
    key: string;
    role: string;
    at: THREE.Vector3;
    lanes: number;
    ball: number;
    ballColor: number;
    /** Held by the hand (a bowl), or hit away with a racket (a shot). */
    racket: boolean;
    pins: boolean;
}) {
    const { at } = config;
    pad(config.name, at.x, at.z, 16, 26);
    const sources = movesFor(config.key, config.role);
    const NAME = `${config.key.toUpperCase()}_SHOT`;
    const stations = Array.from({ length: config.lanes }, (_, i) => {
        const x = at.x + (i - (config.lanes - 1) / 2) * 3.6;
        const line = at.z + 4;
        const back = at.z + 8.5;
        block(
            [config.pins ? 1.1 : 3.2, 0.004, 16],
            [x, 0.006, at.z - 2],
            config.pins ? PAINT.lane : PAINT.court,
            false
        );
        block(
            [config.pins ? 1.1 : 3.2, 0.004, 0.06],
            [x, 0.01, line - 0.6],
            PAINT.line,
            false
        );
        const bot = makeBot(x, back, Math.PI);
        // To the line and back at a walk: nobody runs with a bowling ball.
        bot.pace = 0.45;
        // A player settles onto the ball's spot: a few centimetres off
        // and the arm, straight at contact, can't make it up.
        if (config.racket) bot.within = 0.05;
        const ballMesh = new THREE.Mesh(
            new THREE.SphereGeometry(config.ball, 28, 18),
            new THREE.MeshStandardMaterial({
                color: config.ballColor,
                roughness: 0.3,
            })
        );
        scene.add(ballMesh);
        let racket: THREE.Group | null = null;
        if (config.racket) {
            racket = new THREE.Group();
            const dark = new THREE.MeshStandardMaterial({ color: 0x202226 });
            const blue = new THREE.MeshStandardMaterial({ color: 0x2f7bff });
            const handle = new THREE.Mesh(
                new THREE.CylinderGeometry(0.017, 0.017, 0.24, 12),
                dark
            );
            handle.position.y = 0.04;
            const throat = new THREE.Mesh(
                new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8),
                blue
            );
            throat.position.y = 0.23;
            const head = new THREE.Mesh(
                new THREE.TorusGeometry(0.13, 0.012, 8, 32),
                blue
            );
            head.position.y = 0.42;
            racket.add(handle, throat, head);
            scene.add(racket);
            // Diagonally across the palm, as a racket is held: straight
            // across the fist it stands up in front of the face.
            bot.avatar.hold("right", racket, {
                radius: 0.017,
                lean: Number(params.get("lean") ?? 0.9),
            });
        }
        // Where the hand carries what it holds on the walk: in front of
        // the hip, so the walk's arm swing doesn't swing a bowling ball.
        const carry = new THREE.Object3D();
        carry.position.set(-0.23, 0.94, 0.22);
        bot.avatar.root.add(carry);
        const body = physics.add({
            shape: "sphere",
            radius: config.ball,
            motion: "dynamic",
            mass: config.pins ? 6 : 0.06,
            friction: 0.3,
            bounce: config.pins ? 0.05 : 0.7,
            position: [x, -5 - i, at.z],
        } as any);
        const pins: Array<{ handle: number; home: [number, number, number] }> =
            [];
        if (config.pins) {
            let n = 0;
            for (let row = 0; row < 4; row++)
                for (let c = 0; c <= row; c++) {
                    const home: [number, number, number] = [
                        x + (c - row / 2) * 0.3,
                        0.24,
                        at.z - 8.5 - row * 0.27,
                    ];
                    const mesh = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.045, 0.06, 0.38, 12),
                        new THREE.MeshStandardMaterial({
                            color: PAINT.pin,
                            roughness: 0.4,
                        })
                    );
                    scene.add(mesh);
                    const handle = physics.add({
                        id: `${config.key}-pin-${i}-${n++}`,
                        shape: "cylinder",
                        radius: 0.055,
                        height: 0.38,
                        motion: "dynamic",
                        mass: 1.5,
                        friction: 0.5,
                        position: home,
                    } as any);
                    sync.link(handle, mesh);
                    pins.push({ handle, home });
                }
        }
        // Where the next ball waits: a stand beside the start.
        const rack = new THREE.Vector3(x + 0.42, 0.95, back + 0.2);
        if (!config.racket)
            block(
                [0.2, 0.95 - config.ball, 0.2],
                [rack.x, (0.95 - config.ball) / 2, rack.z],
                PAINT.wood,
                false
            );
        return {
            bot,
            x,
            line,
            back,
            rack,
            ballMesh,
            racket,
            body,
            pins,
            phase: "approach" as
                | "approach"
                | "set"
                | "shot"
                | "watch"
                | "return"
                | "pick",
            clock: i * 0.9,
            paced: null as ReturnType<typeof paceMove> | null,
            source: sources[0],
            released: false,
            flying: false,
            speed: 0,
            from: { x: 0, z: 0 },
            carry,
            /** A serve's toss: when it leaves the hand, and its flight. */
            toss: null as null | {
                at: number;
                from: THREE.Vector3 | null;
                /** Fed from here (a groundstroke), not tossed from the hand. */
                feed?: THREE.Vector3;
                velocity: THREE.Vector3;
            },
            /** Where the racket met the ball last time, from the feet. */
            met: new THREE.Vector3(0.1, 2.3, -0.35),
            /** Nearest the racket came to the body this shot. */
            nearest: null as null | { gap: number; part: string; t: number },
            /** This shot bent to its ball, and where the ball is met (world). */
            strike: null as null | StrikePlan,
            target: new THREE.Vector3(),
            /** Where this lane's next ball is met (world), and its aim. */
            ball: null as null | THREE.Vector3,
            aim: 0,
            /** Where to stand for it: footwork before the swing. */
            spot: null as null | { x: number; z: number },
            /** The racket's head last frame, for its speed at contact. */
            headPrev: null as null | THREE.Vector3,
            /** Last frame's racket head and clock, for contact between frames. */
            headBefore: null as null | THREE.Vector3,
            clockBefore: 0,
            /**
             * The clip runs this far ahead of the shot's clock: the step of
             * the frame it started in. The pose seen at the top of a frame
             * is the clip at clock - step + lead; the one drawn this frame,
             * clock + lead. Uneven frames made the two disagree.
             */
            clipLead: 0,
            drawnPrev: null as null | number,
            /** After the shot: the strike easing out as the body stands. */
            settling: null as null | { plan: StrikePlan; t: number },
            headSpeed: 0,
            power: 0.5,
            /** The unbent swing's racket-head path, recorded as it plays. */
            recording: null as null | Array<{ t: number; p: BodyPoint }>,
            /** How far the racket's head was from the ball at contact (m). */
            contactError: null as number | null,
            /** Where the racket head met the ball (world). */
            contact: null as null | THREE.Vector3,
        };
    });
    type Station = (typeof stations)[number];
    /**
     * A shot is over this long after the ball has gone: the body eases to
     * standing from its follow-through, before a generated clip's tail.
     */
    const AFTER = 0.25;
    /** A toss is in the air at least this long, falling at this rate (m/s²). */
    const TOSS = 0.3,
        TOSS_FALL = 9.8;
    const hand = new THREE.Vector3();
    const takeBall = (s: Station) => {
        s.flying = false;
        sync.unlink(s.body);
        physics.teleport(s.body, [s.x, -5, at.z]);
        physics.setVelocity(s.body, [0, 0, 0]);
        if (!config.racket) {
            scene.add(s.ballMesh);
            s.bot.avatar.hold("right", s.ballMesh, {
                grip: "ball",
                radius: config.ball,
            });
        } else s.ballMesh.visible = false;
        s.bot.avatar.reach("right", s.carry, {
            ease: 0.35,
            weight: 0.9,
            // A ball rides on the upturned hand; a racket hangs as it is.
            palm: config.racket ? undefined : "up",
        });
    };
    /** Where each stroke as played meets the ball (body frame, from the feet). */
    const naturals = new Map<
        string,
        { x: number; y: number; z: number; pivot?: BodyPoint }
    >();
    /** Each stroke's unbent racket-head path by phase (-1 start, 0 contact, 1 end). */
    const swings = new Map<string, (phase: number) => BodyPoint>();
    /** This lane's ball: how far off the stroke's own contact, and the aim. */
    const ballFor = (lane: number, id: string) => {
        const shot = pick(lane);
        // For a right-hander a forehand's "out" is to the right and its
        // cross-court to the left; a backhand's are the other way.
        const back = /backhand|2h/i.test(id);
        return {
            side: shot.side * (back ? 1 : -1),
            height: shot.height,
            aim: shot.aim * (back ? -1 : 1),
        };
    };
    const pick = (lane: number) => {
        if (!config.racket) return { side: 0, height: 0, aim: 0 };
        if (value(atelier, "random")) {
            // The same lane gets a different ball each time.
            const r = (k: number) =>
                (Math.sin((shots * 7.31 + lane * 3.17 + k) * 12.9898) *
                    43758.5453) %
                1;
            const u = (k: number) => Math.abs(r(k));
            return {
                side: -0.35 + 0.7 * u(1),
                height: -0.45 + 0.75 * u(2),
                aim: -0.4 + 0.8 * u(3),
            };
        }
        return {
            side: value(atelier, "side"),
            height: value(atelier, "height"),
            aim: (value(atelier, "aim") * Math.PI) / 180,
        };
    };
    let shots = 0;
    const letGo = (s: Station) => {
        shots++;
        const m = s.paced!.moments.release;
        // Down the lane (toward -z), turned by the shot's aim.
        const heading = Math.PI + (s.strike ? s.aim : 0);
        const v = turned(m.velocity[0], m.velocity[2], heading);
        if (config.racket) {
            // The ball is met at the racket's head, and leaves faster
            // than the hand: the head is further from the shoulder.
            if (s.contact) hand.copy(s.contact);
            else s.racket!.children[2].getWorldPosition(hand);
            s.ballMesh.visible = true;
            s.met.set(hand.x - s.from.x, hand.y, hand.z - s.from.z);
            s.toss = null;
        } else {
            s.ballMesh.getWorldPosition(hand);
            s.bot.avatar.hold("right", null);
        }
        // A racket's ball leaves a little faster than the head that hit it.
        const gain =
            config.racket && s.headSpeed > 1
                ? (1.2 * s.headSpeed) / Math.max(0.5, Math.hypot(v.x, v.z))
                : config.racket
                ? 2.2
                : 1;
        const out: [number, number, number] = [
            v.x * gain,
            config.racket ? Math.max(1.5, m.velocity[1]) : m.velocity[1],
            Math.min(-1.5, v.z * gain),
        ];
        s.speed = Math.hypot(...out);
        physics.teleport(s.body, [
            hand.x,
            Math.max(config.ball, hand.y),
            hand.z,
        ]);
        physics.setVelocity(s.body, out);
        sync.link(s.body, s.ballMesh);
        s.flying = true;
    };
    for (const s of stations) takeBall(s);
    const atelier: Atelier = {
        name: config.name,
        about: config.about,
        at,
        params: [
            {
                key: "power",
                label: "Power",
                min: 0,
                max: 1,
                step: 0.05,
                value: 0.5,
            },
            {
                key: "take",
                label: "Move",
                options: sources.map((m) => m.id),
                value: sources[0].id,
            },
            {
                key: "vary",
                label: "Each lane its own power",
                toggle: true,
                value: true,
            },
            ...(config.racket
                ? [
                      {
                          key: "height",
                          label: "Ball higher or lower (m)",
                          min: -0.45,
                          max: 0.3,
                          step: 0.05,
                          value: 0,
                      },
                      {
                          key: "side",
                          label: "Ball further out (+) or toward the body (-), m",
                          min: -0.35,
                          max: 0.35,
                          step: 0.05,
                          value: 0,
                      },
                      {
                          key: "aim",
                          label: "Aim (degrees, + cross-court, - down the line)",
                          min: -25,
                          max: 25,
                          step: 5,
                          value: 0,
                      },
                      {
                          key: "random",
                          label: "Ball machine: a different ball each shot",
                          toggle: true,
                          value: false,
                      },
                  ]
                : []),
        ],
        status() {
            const s = stations[0];
            const source = s.source;
            return (
                (source.standIn
                    ? "Stand-in move: no generated clip for this atelier yet. "
                    : "") +
                (s.paced
                    ? `Lane 1: release at ${s.paced.moments.release.time.toFixed(
                          2
                      )} s, ball ${s.speed.toFixed(1)} m/s`
                    : "") +
                (s.contactError !== null
                    ? `. Racket head ${(s.contactError * 100).toFixed(
                          0
                      )} cm from the ball at contact`
                    : "") +
                (s.nearest
                    ? s.nearest.gap < 0
                        ? `. The racket goes ${(-s.nearest.gap * 100).toFixed(
                              0
                          )} cm into the ${
                              s.nearest.part
                          } at ${s.nearest.t.toFixed(2)} s`
                        : `. The racket stays ${(s.nearest.gap * 100).toFixed(
                              0
                          )} cm clear of the body`
                    : "")
            );
        },
        update(seconds) {
            stations.forEach((s, i) => {
                const bot = s.bot;
                s.clock += seconds;
                if (s.phase === "approach") {
                    if (!s.spot) {
                        // This lane's next ball, and where to stand for
                        // it: a wide or a jamming ball is a step, not a
                        // stretched arm.
                        s.spot = { x: s.x, z: s.line };
                        s.ball = null;
                        const source =
                            sources.find(
                                (m) => m.id === value(atelier, "take")
                            ) ?? sources[0];
                        const natural = naturals.get(source.id);
                        if (
                            config.racket &&
                            natural &&
                            !/serve|smash/i.test(source.id)
                        ) {
                            const shot = ballFor(i, source.id);
                            const ball = {
                                x: natural.x + shot.side,
                                y: natural.y + shot.height,
                                z: natural.z,
                            };
                            s.ball = new THREE.Vector3(
                                s.x - ball.x,
                                ball.y,
                                s.line - ball.z
                            );
                            s.aim = shot.aim;
                            const plan = planStrike({
                                natural,
                                ball,
                                contact: 1,
                                aim: shot.aim,
                                pivot: natural.pivot,
                                height: bot.avatar.height,
                            });
                            // Body frame (facing -z) to the world.
                            s.spot = {
                                x: s.x - plan.stance.x,
                                z: s.line - plan.stance.z,
                            };
                        }
                    }
                    send(bot, s.spot);
                    if (bot.arrived && s.clock > 0.6) {
                        s.phase = "set";
                        s.clock = 0;
                        bot.target = null;
                    }
                } else if (s.phase === "set") {
                    if (s.clock > 0.9) {
                        const base = value(atelier, "power") as number;
                        const power = value(atelier, "vary")
                            ? Math.min(
                                  1,
                                  Math.max(
                                      0,
                                      base +
                                          (i - (stations.length - 1) / 2) * 0.35
                                  )
                              )
                            : base;
                        s.source =
                            sources.find(
                                (m) => m.id === value(atelier, "take")
                            ) ?? sources[0];
                        s.paced = atPower(s.source, power, NAME);
                        s.power = power;
                        bot.avatar.addClips({ [NAME]: s.paced.clip });
                        const p = bot.walker.state;
                        s.from = { x: p.x, z: p.z };
                        bot.carried = { x: p.x, z: p.z, heading: Math.PI };
                        bot.emote = NAME;
                        // The move has the arm from here.
                        // Over most of the take-back: let go in a fifth
                        // of a second, the racket surged back and stopped.
                        bot.avatar.reach("right", null, { ease: 0.45 });
                        // A two-handed stroke: the left hand takes the
                        // handle above the right.
                        if (config.racket && /2h|two/i.test(s.source.id))
                            bot.avatar.support("right", 0.1, { ease: 0.3 });
                        s.nearest = null;
                        s.released = false;
                        s.phase = "shot";
                        s.clock = 0;
                        s.strike = null;
                        s.contactError = null;
                        s.headPrev = null;
                        s.headBefore = null;
                        s.clipLead = seconds;
                        s.drawnPrev = null;
                        s.contact = null;
                        s.settling = null;
                        s.recording = null;
                        if (config.racket) {
                            // Where the stroke as played meets the ball,
                            // learnt from its first shot (played unbent).
                            const natural = naturals.get(s.source.id);
                            const release = s.paced.moments.release.time;
                            if (natural && s.ball) {
                                // From where the feet are now.
                                const ball = {
                                    x: s.from.x - s.ball.x,
                                    y: s.ball.y,
                                    z: s.from.z - s.ball.z,
                                };
                                const swing = swings.get(s.source.id);
                                s.strike = planStrike({
                                    natural,
                                    ball,
                                    contact: release,
                                    aim: s.aim,
                                    pivot: natural.pivot,
                                    height: bot.avatar.height,
                                    // A softer shot is a shorter swing.
                                    compact: (1 - s.power) * 0.6,
                                    // Let go after the follow-through,
                                    // and eased out from there.
                                    ends: Math.min(
                                        s.paced.clip.duration - 0.06,
                                        release + AFTER
                                    ),
                                    swing: swing && {
                                        path: swing,
                                        duration: s.paced.clip.duration,
                                    },
                                });
                                s.target.copy(s.ball);
                                // Fed from across the court, arriving at
                                // contact.
                                s.toss = {
                                    at: Math.max(0, release - 0.9),
                                    from: null,
                                    feed: new THREE.Vector3(
                                        s.target.x,
                                        1.1,
                                        s.target.z - 9
                                    ),
                                    velocity: new THREE.Vector3(),
                                };
                                scene.add(s.ballMesh);
                                s.ballMesh.visible = true;
                            }
                        }
                        // A serve starts with the ball in the other hand.
                        if (config.racket && /serve/i.test(s.source.id)) {
                            const release = s.paced.moments.release.time;
                            s.target.set(
                                s.from.x + s.met.x,
                                s.met.y,
                                s.from.z + s.met.z
                            );
                            const up = s.paced.moments.toss?.time ?? 0;
                            s.toss = {
                                // No sooner than the hand is up, and in
                                // the air long enough to be seen.
                                at: Math.max(
                                    0.05,
                                    Math.min(up, release - TOSS)
                                ),
                                from: null,
                                velocity: new THREE.Vector3(),
                            };
                            scene.add(s.ballMesh);
                            s.ballMesh.visible = true;
                            bot.avatar.hold("left", s.ballMesh, {
                                grip: "ball",
                                radius: config.ball,
                            });
                        }
                    }
                } else if (s.phase === "shot") {
                    const paced = s.paced!;
                    // The clip's time in the pose seen now, and in the one
                    // this frame draws.
                    const drawn = s.clock - seconds + s.clipLead,
                        drawing = s.clock + s.clipLead;
                    if (s.strike) {
                        const f = s.strike.at(drawing);
                        // Body frame (facing -z) to the world.
                        bot.avatar.nudge(
                            "right",
                            hand.set(-f.hand.x, f.hand.y, -f.hand.z),
                            1
                        );
                        bot.avatar.turnBody(f.turn);
                        bot.avatar.kneel = f.crouch;
                    }
                    if (s.racket && seconds > 0) {
                        // The racket head's speed, for the ball's.
                        s.racket.children[2].getWorldPosition(hand);
                        // An unbent swing's path, by its phase, for a
                        // softer shot to draw in.
                        if (!s.strike && !swings.has(s.source.id))
                            (s.recording ??= []).push({
                                t: drawn,
                                p: {
                                    x: -(hand.x - s.from.x),
                                    y: hand.y,
                                    z: -(hand.z - s.from.z),
                                },
                            });
                        if (s.headPrev)
                            s.headSpeed = hand.distanceTo(s.headPrev) / seconds;
                        (s.headBefore ??= new THREE.Vector3()).copy(
                            s.headPrev ?? hand
                        );
                        s.clockBefore = s.drawnPrev ?? drawn;
                        s.drawnPrev = drawn;
                        (s.headPrev ??= new THREE.Vector3()).copy(hand);
                    }
                    if (s.racket) {
                        // Seen from one side a racket can pass through the
                        // head unnoticed; measured, it can't.
                        const humanoid = bot.avatar.vrm?.humanoid;
                        const bone = (n: string) =>
                            humanoid?.getRawBoneNode?.(n) ??
                            humanoid?.getNormalizedBoneNode(n) ??
                            null;
                        const [a, b] = heldSegment(s.racket);
                        const two = /2h|two/i.test(s.source.id);
                        const c = clearance(
                            a,
                            b,
                            0.03,
                            bodyCapsules(bone, {
                                skip: two ? ["left", "right"] : ["right"],
                                height: bot.avatar.height,
                            })
                        );
                        if (!s.nearest || c.gap < s.nearest.gap)
                            s.nearest = { ...c, t: s.clock };
                    }
                    // The move plays in place; its own travel carries the
                    // body, so the feet don't slide and nothing pops.
                    const share = Math.min(1, s.clock / paced.clip.duration);
                    const t = turned(
                        s.source.travel[0],
                        s.source.travel[2],
                        Math.PI
                    );
                    bot.carried = {
                        x: s.from.x + t.x * share,
                        z: s.from.z + t.z * share,
                        heading: Math.PI,
                    };
                    const toss = s.toss;
                    if (toss && s.clock >= toss.at) {
                        const release = paced.moments.release.time;
                        if (!toss.from) {
                            // Out of the hand (or fed from across), to be
                            // where the racket meets it when the racket
                            // gets there.
                            toss.from =
                                toss.feed?.clone() ??
                                s.ballMesh.getWorldPosition(
                                    new THREE.Vector3()
                                );
                            if (!toss.feed) bot.avatar.hold("left", null);
                            const flight = Math.max(0.1, release - toss.at);
                            toss.velocity
                                .copy(s.target)
                                .sub(toss.from)
                                .divideScalar(flight);
                            toss.velocity.y += (TOSS_FALL * flight) / 2;
                        }
                        const t = s.clock - toss.at;
                        s.ballMesh.position
                            .copy(toss.from)
                            .addScaledVector(toss.velocity, t);
                        s.ballMesh.position.y -= (TOSS_FALL * t * t) / 2;
                        // The last of the way, onto the racket's head.
                        const close = (s.clock - (release - 0.12)) / 0.12;
                        if (close > 0) {
                            s.racket!.children[2].getWorldPosition(hand);
                            s.ballMesh.position.lerp(hand, Math.min(1, close));
                        }
                    }
                    if (!s.released && drawn >= paced.moments.release.time) {
                        s.released = true;
                        if (s.racket) {
                            s.racket.children[2].getWorldPosition(hand);
                            // Where the head was at the contact moment,
                            // between last frame and this one: at full
                            // swing it moves 30 cm a frame.
                            const f = s.headBefore
                                ? momentWithin(
                                      s.clockBefore,
                                      drawn,
                                      paced.moments.release.time
                                  )
                                : null;
                            if (f !== null)
                                hand.lerpVectors(s.headBefore!, hand, f);
                            s.contact = (s.contact ??=
                                new THREE.Vector3()).copy(hand);
                            if (s.strike || s.toss)
                                s.contactError = hand.distanceTo(s.target);
                            ((globalThis as any).strikeLog ??= []).push({
                                id: s.source.id,
                                from: { ...s.from },
                                target: s.target.toArray(),
                                head: hand.toArray(),
                                frame: s.strike?.at(drawn),
                                miss: s.strike?.miss,
                                clock: s.clock,
                                natural: naturals.get(s.source.id),
                            });
                            // The stroke as played, unbent: where it
                            // meets the ball, from the feet, facing -z.
                            if (!s.strike && !naturals.has(s.source.id)) {
                                // And where its trunk turns about then.
                                const humanoid = bot.avatar.vrm?.humanoid;
                                const spine =
                                    humanoid?.getRawBoneNode?.("spine") ??
                                    humanoid?.getNormalizedBoneNode("spine");
                                const at = spine?.getWorldPosition(
                                    new THREE.Vector3()
                                );
                                naturals.set(s.source.id, {
                                    x: -(hand.x - s.from.x),
                                    y: hand.y,
                                    z: -(hand.z - s.from.z),
                                    pivot: at && {
                                        x: -(at.x - s.from.x),
                                        y: 0,
                                        z: -(at.z - s.from.z),
                                    },
                                });
                            }
                        }
                        letGo(s);
                    }
                    // What a generated clip does after its follow-through
                    // is not part of the move.
                    const over = Math.min(
                        paced.clip.duration - 0.06,
                        paced.moments.release.time + AFTER
                    );
                    if (s.clock >= over) {
                        if (s.racket) {
                            // Nothing let go at once: the strike eases out
                            // while the body goes back to standing.
                            if (s.strike)
                                s.settling = { plan: s.strike, t: drawing };
                            else {
                                bot.avatar.support("right", null, {
                                    ease: 0.3,
                                });
                                bot.avatar.nudge("right", null);
                            }
                            s.spot = null;
                            if (s.recording && !swings.has(s.source.id)) {
                                const contact = paced.moments.release.time,
                                    end = paced.clip.duration;
                                const samples = s.recording.map((r) => ({
                                    u:
                                        r.t < contact
                                            ? (r.t - contact) / contact
                                            : (r.t - contact) /
                                              Math.max(1e-3, end - contact),
                                    p: r.p,
                                }));
                                swings.set(s.source.id, (u: number) => {
                                    let i = 0;
                                    while (
                                        i < samples.length - 2 &&
                                        samples[i + 1].u < u
                                    )
                                        i++;
                                    const a = samples[i],
                                        b =
                                            samples[
                                                Math.min(
                                                    i + 1,
                                                    samples.length - 1
                                                )
                                            ];
                                    const k =
                                        b.u > a.u
                                            ? Math.max(
                                                  0,
                                                  Math.min(
                                                      1,
                                                      (u - a.u) / (b.u - a.u)
                                                  )
                                              )
                                            : 0;
                                    return {
                                        x: a.p.x + (b.p.x - a.p.x) * k,
                                        y: a.p.y + (b.p.y - a.p.y) * k,
                                        z: a.p.z + (b.p.z - a.p.z) * k,
                                    };
                                });
                            }
                            s.recording = null;
                            if (!s.strike) {
                                bot.avatar.turnBody(0);
                                bot.avatar.kneel = 0;
                            }
                            const log = ((globalThis as any).racketClearance ??=
                                []);
                            log.push({ id: s.source.id, ...s.nearest });
                        }
                        // Stood where the shot left it until the strike
                        // has eased out: handed to the walker at once, the
                        // body jolted.
                        if (!s.settling) {
                            bot.place(bot.carried.x, bot.carried.z, Math.PI);
                            bot.carried = null;
                        }
                        bot.emote = null;
                        s.phase = "watch";
                        s.clock = 0;
                    }
                } else if (s.phase === "watch") {
                    // The strike eases out from where the shot let go.
                    const settle = s.settling;
                    if (settle) {
                        const t = settle.t + s.clock;
                        const f = settle.plan.at(t);
                        bot.avatar.nudge(
                            "right",
                            hand.set(-f.hand.x, f.hand.y, -f.hand.z),
                            1
                        );
                        bot.avatar.turnBody(f.turn);
                        bot.avatar.kneel = f.crouch;
                        if (settle.plan.done(t)) {
                            s.settling = null;
                            bot.avatar.nudge("right", null);
                            bot.avatar.turnBody(0);
                            bot.avatar.kneel = 0;
                            // Both hands through the finish; the left lets
                            // go once the body is standing.
                            bot.avatar.support("right", null, { ease: 0.3 });
                            if (bot.carried) {
                                bot.place(
                                    bot.carried.x,
                                    bot.carried.z,
                                    Math.PI
                                );
                                bot.carried = null;
                            }
                        }
                    }
                    if (s.clock > 2.6) {
                        s.phase = "return";
                        s.clock = 0;
                        send(bot, { x: s.x, z: s.back });
                    }
                } else if (s.phase === "return") {
                    if (bot.arrived && s.clock > 0.5 && !config.racket) {
                        // Back empty-handed: the next ball waits on the
                        // rack, and the hand goes to it before it is held.
                        s.flying = false;
                        sync.unlink(s.body);
                        physics.teleport(s.body, [s.x, -5, at.z]);
                        physics.setVelocity(s.body, [0, 0, 0]);
                        scene.add(s.ballMesh);
                        s.ballMesh.position.copy(s.rack);
                        s.ballMesh.quaternion.identity();
                        bot.avatar.reach("right", s.rack, {
                            ease: 0.3,
                            palm: "down",
                        });
                        s.phase = "pick";
                        s.clock = 0;
                    } else if (bot.arrived && s.clock > 0.5) {
                        takeBall(s);
                        s.phase = "approach";
                        s.clock = 0;
                    }
                } else if (s.phase === "pick") {
                    if (s.clock > 0.7) {
                        takeBall(s);
                        for (const pin of s.pins) {
                            physics.teleport(
                                pin.handle,
                                pin.home,
                                [0, 0, 0, 1]
                            );
                            physics.setVelocity(pin.handle, [0, 0, 0]);
                            physics.setSpin(pin.handle, [0, 0, 0]);
                        }
                        s.phase = "approach";
                        s.clock = 0;
                    }
                }
            });
        },
    };
    ateliers.push(atelier);
}
shotAtelier({
    name: "Bowling",
    about: "Walk to the line, set, deliver. The walk is the avatar's own; the delivery is one made move, played at the power asked for, and the ball leaves at the move's release with the hand's speed.",
    key: "bowling",
    role: "delivery",
    at: new THREE.Vector3(-10, 0, 0),
    lanes: 3,
    ball: 0.108,
    ballColor: PAINT.ball,
    racket: false,
    pins: true,
});
shotAtelier({
    name: "Racket shots",
    about: "The racket's handle lies in the palm with the fingers wrapped round it. The ball is met at the move's impact and leaves with the racket head's speed.",
    key: "tennis",
    role: "shot",
    at: new THREE.Vector3(10, 0, 0),
    lanes: 2,
    ball: 0.033,
    ballColor: PAINT.tennis,
    racket: true,
    pins: false,
});

// 4. Traversal: a course, and avatars that keep running it.
{
    const at = new THREE.Vector3(30, 0, 0);
    pad("Traversal", at.x, at.z, 18, 26);
    const x = at.x;
    block([4.5, 0.95, 0.14], [x - 3, 0.475, 6], PAINT.wood);
    block([4.5, 1.1, 1.6], [x - 3, 0.55, 0], PAINT.wood);
    block([4.5, 2.15, 3], [x - 3, 1.075, -7], PAINT.wall);
    for (let i = 0; i < 8; i++)
        block(
            [2.6, 0.17 * (i + 1), 0.32],
            [x + 4, (0.17 * (i + 1)) / 2, 6 - i * 0.32],
            PAINT.stone
        );
    block([2.6, 1.36, 3], [x + 4, 0.68, 6 - 8 * 0.32 - 1.34], PAINT.stone);
    // Two routes: over the fence, crate and wall; up the stairs and off.
    const routes = [
        [
            { x: x - 3, z: 11 },
            { x: x - 3, z: 7.2, jump: true },
            { x: x - 3, z: 3 },
            { x: x - 3, z: 1.4, jump: true },
            { x: x - 3, z: -3 },
            { x: x - 3, z: -4.4, jump: true },
            { x: x - 3, z: -11 },
            { x: x - 7, z: -11 },
            { x: x - 7, z: 11 },
        ],
        [
            { x: x + 4, z: 11 },
            { x: x + 4, z: 2 },
            { x: x + 4, z: -3 },
            { x: x + 7.5, z: -3 },
            { x: x + 7.5, z: 11 },
        ],
    ];
    const runners = [0, 1, 2, 3, 4].map((i) => {
        const route = routes[i % 2];
        const start = Math.floor((i / 2) * 2) % route.length;
        const p = route[start];
        const bot = makeBot(p.x + (i > 1 ? 0.8 : 0), p.z, Math.PI);
        // A course is run through, point to point.
        bot.brake = false;
        return { bot, route, next: (start + 1) % route.length, stuck: 0 };
    });
    // A made move for each action, fitted to the obstacle as it is met.
    // Without generated ones, the kit's leap stands in over the fence.
    const fitted: TraversalMoves = {};
    const sources: string[] = [];
    // Walking, running and jumping stay the lobby's own animations.
    // The fence is taken with the lobby's own jump.
    for (const mode of ["mantle", "climb", "leap"] as const) {
        const source = made.find(
            (m) => m.atelier === "traversal" && m.role === mode
        );
        if (!source) continue;
        sources.push(
            `${mode}: ${source.id}${source.standIn ? " (stand-in)" : ""}`
        );
        fitted[mode] = (duration) =>
            fitMove(source.npz, { name: mode, duration }).clip;
    }
    const atelier: Atelier = {
        name: "Traversal",
        about: "Vault a fence, climb a crate, hang from a wall and pull up, take stairs with the feet on each step. Jumps start the climbs; walking never does.",
        at,
        params: [
            { key: "running", label: "Running", toggle: true, value: true },
            {
                key: "made",
                label: "Generated clips on mantle, climb and leap",
                toggle: true,
                value: false,
            },
            {
                key: "feet",
                label: "Feet find the ground",
                toggle: true,
                value: true,
            },
        ],
        changed(key) {
            if (key === "feet")
                for (const r of runners)
                    r.bot.avatar.setGround(
                        value(atelier, "feet") ? r.bot.traversal.ground : null
                    );
        },
        status: () =>
            `${runners.map((r) => r.bot.mode).join(" · ")}. ${sources.join(
                ", "
            )}`,
        update(seconds) {
            for (const r of runners) {
                const point = r.route[r.next] as any;
                const state = r.bot.walker.state;
                r.bot.running = value(atelier, "running");
                r.bot.moves = value(atelier, "made") ? fitted : null;
                send(r.bot, point);
                const prev = r.route[
                    (r.next + r.route.length - 1) % r.route.length
                ] as any;
                // From a jump mark on, jump (in presses, as a thumb
                // would) until the obstacle has been taken.
                const d = Math.hypot(prev.x - state.x, prev.z - state.z);
                r.bot.jump =
                    !!prev.jump &&
                    (d < 2.4 || r.bot.mode === "hang") &&
                    (r.bot.mode === "walk" || r.bot.mode === "hang") &&
                    r.stuck % 0.7 < 0.2;
                r.stuck += seconds;
                if (
                    Math.hypot(point.x - state.x, point.z - state.z) < 0.5 ||
                    r.stuck > 14
                ) {
                    if (r.stuck > 14) r.bot.place(point.x, point.z, Math.PI);
                    r.next = (r.next + 1) % r.route.length;
                    r.stuck = 0;
                }
            }
        },
    };
    ateliers.push(atelier);
}

// 5. Every made move, each on its own avatar, with what the checks say.
{
    const at = new THREE.Vector3(-12, 0, 26);
    const all = [...made, ...standIns];
    const columns = Math.min(
        8,
        Math.max(1, Math.ceil(Math.sqrt(all.length * 2)))
    );
    pad("Made moves", at.x, at.z, Math.max(16, columns * 2.4 + 4), 14);
    const players = all.map((m, i) => {
        const x = at.x + ((i % columns) - (columns - 1) / 2) * 2.4;
        const z = at.z - 3 + Math.floor(i / columns) * 3;
        const bot = makeBot(x, z, 0);
        const name = `MADE_${i}`;
        bot.avatar.addClips({ [name]: m.move.clip });
        bot.carried = { x, z, heading: 0 };
        bot.emote = name;
        const label = sign(
            `${m.id} · shake ${(m.shake * 1000).toFixed(1)} mm${
                m.problems.length
                    ? ` · ${m.problems.length} to fix`
                    : " · passes"
            }`,
            0.8
        );
        label.position.set(x, 2.2, z);
        scene.add(label);
        return { bot, m, name, clock: 0, length: m.move.clip.duration };
    });
    const atelier: Atelier = {
        name: "Made moves",
        about: "Every generated move in the library, in place, with its checks: feet that slide, joints under the floor, snaps, travel.",
        at,
        params: [
            {
                key: "speed",
                label: "Speed",
                min: 0.25,
                max: 2,
                step: 0.05,
                value: 1,
                unit: "×",
            },
            { key: "smooth", label: "Smoothed", toggle: true, value: false },
        ],
        changed() {
            for (const p of players) {
                // Smoothed or as made, to compare a shaky clip with its fix.
                const move = value(atelier, "smooth")
                    ? {
                          ...p.m.move,
                          clip: kimodoClip(smoothKimodo(p.m.npz), {
                              name: p.name,
                          }).clip,
                      }
                    : p.m.move;
                const clip = paceMove(
                    move,
                    [{ speed: value(atelier, "speed") }],
                    { name: p.name }
                ).clip;
                p.length = clip.duration;
                p.bot.avatar.addClips({ [p.name]: clip });
            }
        },
        status: () =>
            `${made.length} generated, ${standIns.length} from the kit's tests` +
            (all.some((m) => m.problems.length)
                ? ". " +
                  all
                      .filter((m) => m.problems.length)
                      .map((m) => `${m.id}: ${m.problems[0]}`)
                      .slice(0, 2)
                      .join(" ")
                : ""),
        update(seconds) {
            // A move is one action: it plays once, the avatar stands a
            // moment, and it starts again. Looping it would jump from its
            // last pose to its first.
            for (const p of players) {
                p.clock += seconds;
                if (p.clock >= p.length - 0.05 + 0.9) p.clock = 0;
                p.bot.emote = p.clock < p.length - 0.05 ? p.name : null;
            }
        },
    };
    ateliers.push(atelier);
}

// 6. A crowd that just walks about.
{
    const at = new THREE.Vector3(12, 0, 26);
    pad("Walking", at.x, at.z, 18, 14);
    const spot = () => ({
        x: at.x + (Math.random() - 0.5) * 15,
        z: at.z + (Math.random() - 0.5) * 11,
    });
    const walkers = Array.from({ length: 8 }, () => {
        const p = spot();
        const bot = makeBot(p.x, p.z, Math.random() * 6);
        return { bot, wait: Math.random() * 3 };
    });
    const atelier: Atelier = {
        name: "Walking",
        about: "The lobby's own walking, starts, stops and turns on the procedural avatars.",
        at,
        params: [
            { key: "running", label: "Running", toggle: true, value: false },
            {
                key: "rest",
                label: "Pause at each stop",
                min: 0,
                max: 6,
                step: 0.5,
                value: 2,
                unit: " s",
            },
        ],
        update(seconds) {
            for (const w of walkers) {
                w.bot.running = value(atelier, "running");
                // Half a push of the stick is the lobby's walk.
                w.bot.pace = w.bot.running ? 1 : 0.45;
                if (!w.bot.target) send(w.bot, spot());
                if (w.bot.arrived) {
                    w.wait -= seconds;
                    if (w.wait <= 0) {
                        send(w.bot, spot());
                        w.bot.arrived = false;
                        w.wait = value(atelier, "rest") * (0.5 + Math.random());
                    }
                }
            }
        },
    };
    ateliers.push(atelier);
}

// ------------------------------------------------------- camera and panel

const view = {
    position: new THREE.Vector3(0, 9, 46),
    yaw: 0,
    pitch: -0.32,
    glide: null as null | { to: THREE.Vector3; yaw: number; pitch: number },
};
const keys = new Set<string>();
addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    keys.add(e.code);
    const n = Number(e.key);
    if (n >= 1 && n <= ateliers.length) visit(ateliers[n - 1]);
});
addEventListener("keyup", (e) => keys.delete(e.code));
let drag: { x: number; y: number } | null = null;
renderer.domElement.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY };
    renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener("pointermove", (e) => {
    if (!drag) return;
    view.yaw -= (e.clientX - drag.x) * 0.004;
    view.pitch = Math.max(
        -1.4,
        Math.min(1.2, view.pitch - (e.clientY - drag.y) * 0.004)
    );
    drag = { x: e.clientX, y: e.clientY };
    view.glide = null;
});
renderer.domElement.addEventListener("pointerup", () => (drag = null));
renderer.domElement.addEventListener(
    "wheel",
    (e) => {
        e.preventDefault();
        const f = forward();
        view.position.addScaledVector(f, -e.deltaY * 0.02);
        view.glide = null;
    },
    { passive: false }
);
const forward = () =>
    new THREE.Vector3(
        -Math.sin(view.yaw) * Math.cos(view.pitch),
        Math.sin(view.pitch),
        -Math.cos(view.yaw) * Math.cos(view.pitch)
    );
/** Glide to stand in front of an atelier. */
function visit(atelier: Atelier) {
    view.glide = {
        to: new THREE.Vector3(atelier.at.x, 3.6, atelier.at.z + 16),
        yaw: 0,
        pitch: -0.2,
    };
}
function moveCamera(seconds: number) {
    const speed =
        (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 22 : 8) * seconds;
    const f = forward();
    const right = new THREE.Vector3(Math.cos(view.yaw), 0, -Math.sin(view.yaw));
    const step = new THREE.Vector3();
    if (keys.has("KeyW") || keys.has("ArrowUp")) step.add(f);
    if (keys.has("KeyS") || keys.has("ArrowDown")) step.sub(f);
    if (keys.has("KeyD") || keys.has("ArrowRight")) step.add(right);
    if (keys.has("KeyA") || keys.has("ArrowLeft")) step.sub(right);
    if (keys.has("KeyE") || keys.has("Space")) step.y += 1;
    if (keys.has("KeyQ")) step.y -= 1;
    if (step.lengthSq()) {
        view.position.addScaledVector(step.normalize(), speed);
        view.glide = null;
    }
    if (view.glide) {
        const k = Math.min(1, seconds * 3.2);
        view.position.lerp(view.glide.to, k);
        view.yaw += (view.glide.yaw - view.yaw) * k;
        view.pitch += (view.glide.pitch - view.pitch) * k;
        if (view.position.distanceTo(view.glide.to) < 0.05) view.glide = null;
    }
    view.position.y = Math.max(0.4, view.position.y);
    camera.position.copy(view.position);
    camera.lookAt(view.position.clone().add(forward()));
}

// The lab's own panels (not site interface): what the IK lab uses.
const css = document.createElement("style");
css.textContent = `
body { margin: 0; overflow: hidden; background: #101216; color: #f2f3f5;
  font: 13px/1.45 system-ui, sans-serif; }
canvas { display: block; width: 100%; height: 100%; touch-action: none; }
.card { position: fixed; padding: 10px 12px; border-radius: 10px;
  background: rgba(16, 18, 22, 0.82); }
#nav { left: 12px; top: 12px; display: flex; gap: 6px; flex-wrap: wrap;
  max-width: calc(100vw - 24px); align-items: center; }
#nav button { font: inherit; color: inherit; background: rgba(255,255,255,0.1);
  border: 0; border-radius: 8px; padding: 6px 10px; cursor: pointer; }
#nav button:hover, #nav button.here { background: rgba(255,255,255,0.24); }
#nav span { opacity: 0.7; margin-left: 6px; }
#panel { right: 12px; top: 64px; width: 290px; display: none; }
#panel h2 { font-size: 15px; margin: 0 0 4px; }
#panel p { margin: 0 0 10px; opacity: 0.78; }
#panel label { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px;
  margin: 8px 0; align-items: center; }
#panel input[type=range] { grid-column: 1 / 3; width: 100%; }
#panel select { font: inherit; }
#panel output { font-variant-numeric: tabular-nums; opacity: 0.85; }
#status { margin-top: 10px; opacity: 0.8; font-variant-numeric: tabular-nums; }
`;
document.head.append(css);
const nav = document.createElement("div");
nav.id = "nav";
nav.className = "card";
ateliers.forEach((atelier, i) => {
    const button = document.createElement("button");
    button.textContent = `${i + 1} ${atelier.name}`;
    button.onclick = () => visit(atelier);
    nav.append(button);
});
const hint = document.createElement("span");
hint.textContent = "WASD to fly, drag to look, Q/E down and up, Shift faster";
nav.append(hint);
const panel = document.createElement("div");
panel.id = "panel";
panel.className = "card";
document.body.append(nav, panel);
let shown: Atelier | null = null;
let statusLine: HTMLElement | null = null;
function showPanel(atelier: Atelier | null) {
    if (atelier === shown) return;
    shown = atelier;
    [...nav.querySelectorAll("button")].forEach((b, i) =>
        b.classList.toggle("here", ateliers[i] === atelier)
    );
    panel.style.display = atelier ? "block" : "none";
    panel.replaceChildren();
    if (!atelier) return;
    const title = document.createElement("h2");
    title.textContent = atelier.name;
    const about = document.createElement("p");
    about.textContent = atelier.about;
    panel.append(title, about);
    for (const param of atelier.params) {
        const row = document.createElement("label");
        const name = document.createElement("span");
        name.textContent = param.label;
        row.append(name);
        const set = (next: number | string | boolean) => {
            (param as any).value = next;
            atelier.changed?.(param.key);
        };
        if ("options" in param) {
            const select = document.createElement("select");
            for (const option of param.options)
                select.add(
                    new Option(option, option, false, option === param.value)
                );
            select.onchange = () => set(select.value);
            row.append(select);
        } else if ("toggle" in param) {
            const box = document.createElement("input");
            box.type = "checkbox";
            box.checked = param.value;
            box.onchange = () => set(box.checked);
            row.append(box);
        } else {
            const out = document.createElement("output");
            const range = document.createElement("input");
            range.type = "range";
            range.min = String(param.min);
            range.max = String(param.max);
            range.step = String(param.step);
            range.value = String(param.value);
            const write = () =>
                (out.textContent = `${Number(range.value).toFixed(2)}${
                    param.unit ?? ""
                }`);
            range.oninput = () => {
                write();
                set(Number(range.value));
            };
            write();
            row.append(out, range);
        }
        panel.append(row);
    }
    statusLine = document.createElement("div");
    statusLine.id = "status";
    panel.append(statusLine);
}

function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ?at=2 opens in front of the second atelier.
const first = Number(params.get("at"));
if (first >= 1 && first <= ateliers.length) {
    visit(ateliers[first - 1]);
    view.position.copy(view.glide!.to);
    view.yaw = 0;
    view.pitch = -0.2;
}
const slow = Math.min(1, Math.max(0.05, Number(params.get("slow")) || 1));
function advance(seconds: number) {
    for (const atelier of ateliers) atelier.update(seconds);
    physics.advance(seconds);
    sync.update();
    for (const bot of bots) bot.update(seconds);
}
let last = performance.now();
renderer.setAnimationLoop(() => {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - last) / 1000) * slow;
    last = now;
    moveCamera(seconds / slow);
    advance(seconds);
    // The nearest atelier within reach opens its parameters.
    let near: Atelier | null = null,
        best = 20;
    for (const atelier of ateliers) {
        const d = Math.hypot(
            atelier.at.x - view.position.x,
            atelier.at.z + 6 - view.position.z
        );
        if (d < best) {
            best = d;
            near = atelier;
        }
    }
    showPanel(near);
    if (shown?.status && statusLine) statusLine.textContent = shown.status();
    renderer.render(scene, camera);
    (window as any).ateliers = {
        ateliers,
        bots,
        view,
        visit,
        made,
        advance,
        solids,
    };
});
