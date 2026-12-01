/**
 * The IK lab: one avatar on a course of stairs, a slope, a fence, a crate,
 * a high wall with a ledge, stepping stones, a ball, a racket and a lever.
 * Everything solid is a tumble body; the feet, the traversal and the ball
 * all read the same physics world.
 */
import * as THREE from "three";
import * as tumble from "tumble.js";
import wasm from "tumble.js/tumble.wasm?url";
import {
    applyTraversal,
    createAvatar,
    createTraversal,
    kimodoClip,
    lobbyMotionSource,
    readNpz,
    loadVRM,
    walkTraversal,
    walkerMotion,
} from "@oncyber/avatar-kit";
import locomotionUrl from "@oncyber/avatar-kit/motion/locomotion.json?url";
import coreUrl from "@oncyber/avatar-kit/motion/lobby-core.lcp?url";
import airUrl from "@oncyber/avatar-kit/motion/lobby-air.lcp?url";
import {
    createBodySync,
    createPhysicsWorld,
    type BodySpec,
} from "@oncyber/kit-physics";
import {
    applyCameraPose,
    bindControls,
    cameraPose,
    createFollowCamera,
    createWalker,
} from "@oncyber/kit-locomotion";

const params = new URLSearchParams(location.search);
const kimodoFixtures = import.meta.glob("../test/fixtures/kimodo/*.npz", {
    query: "?url",
    import: "default",
}) as Record<string, () => Promise<string>>;
let showClip = false;
const HEIGHT = 1.75;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c8);
scene.fog = new THREE.Fog(0x9fb4c8, 30, 80);
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x4a4036, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(8, 14, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {
    left: -22,
    right: 22,
    top: 22,
    bottom: -22,
    far: 60,
});
scene.add(sun, sun.target);
const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 200);

await tumble.init({ wasm });
const physics = createPhysicsWorld(tumble as any);
const sync = createBodySync(physics);

// The course: plain boxes, drawn and solid.
const palette = {
    ground: 0x6d7a70,
    stone: 0xb9b2a6,
    wood: 0xa7794f,
    wall: 0xd7cfc2,
    stair: 0xc9c2b6,
};
const blocks: THREE.Mesh[] = [];
function block(
    size: [number, number, number],
    at: [number, number, number],
    color: number,
    rotation?: THREE.Euler
) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(...size),
        new THREE.MeshStandardMaterial({ color, roughness: 0.85 })
    );
    mesh.position.set(...at);
    if (rotation) mesh.rotation.copy(rotation);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    blocks.push(mesh);
    const q = mesh.quaternion;
    physics.add({
        shape: "box",
        size,
        motion: "static",
        position: at,
        rotation: [q.x, q.y, q.z, q.w],
    } as BodySpec);
    return mesh;
}
block([80, 1, 80], [0, -0.5, 0], palette.ground);
// Stairs up to a landing, and a drop off its far side.
for (let i = 0; i < 8; i++)
    block(
        [2.4, 0.17 * (i + 1), 0.32],
        [-6, (0.17 * (i + 1)) / 2, 2 - i * 0.32],
        palette.stair
    );
block([2.4, 1.36, 2.4], [-6, 0.68, 2 - 8 * 0.32 - 1.04], palette.stair);
// A slope of about 15 degrees.
{
    const length = 6,
        angle = THREE.MathUtils.degToRad(15);
    block(
        [2.4, 0.3, length],
        [-11, Math.sin(angle) * (length / 2) - 0.1, -1],
        palette.stone,
        new THREE.Euler(angle, 0, 0)
    );
}
// A fence to vault, a crate to climb, a wall to hang from.
block([3.2, 0.95, 0.14], [0, 0.475, -1.5], palette.wood);
block([3.2, 1.1, 1.6], [0, 0.55, -7], palette.wood);
block([5, 2.15, 3], [0, 1.075, -13], palette.wall);
// Stepping stones over nothing in particular.
const stones = [
    [6, 0.6, 1],
    [7.6, 1.0, -0.6],
    [9.2, 1.4, -2.4],
    [10.6, 1.9, -4.4],
    [11.6, 2.4, -6.6],
];
for (const [x, h, z] of stones)
    block([1.1, h, 1.1], [x, h / 2, z], palette.stone);

// A ball to look at and kick.
const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0xf0e34a, roughness: 0.4 })
);
ballMesh.castShadow = true;
scene.add(ballMesh);
const ball = physics.add({
    id: "ball",
    shape: "sphere",
    radius: 0.18,
    position: [2.5, 2, 3],
    bounce: 0.6,
    mass: 0.4,
    damping: 0.05,
});
sync.link(ball, ballMesh);

// A lever on a post.
const post = block([0.16, 1.1, 0.16], [3.5, 0.55, 5.5], palette.wood);
const handle = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xd23c3c })
);
handle.position.set(0, 0.62, 0.12);
post.add(handle);

// A racket, modelled standing up with its grip at the origin.
function makeRacket() {
    const racket = new THREE.Group();
    racket.name = "racket";
    const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.018, 0.2, 12),
        new THREE.MeshStandardMaterial({ color: 0x202226 })
    );
    grip.position.y = 0.03;
    const head = new THREE.Mesh(
        new THREE.TorusGeometry(0.12, 0.012, 8, 32),
        new THREE.MeshStandardMaterial({ color: 0x2f7bff })
    );
    head.scale.set(1, 1.3, 1);
    head.position.y = 0.3;
    const face = new THREE.Mesh(
        new THREE.CircleGeometry(0.115, 24),
        new THREE.MeshStandardMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.35,
            side: THREE.DoubleSide,
        })
    );
    face.scale.set(1, 1.3, 1);
    face.position.y = 0.3;
    racket.add(grip, head, face);
    racket.traverse((o: any) => (o.castShadow = !!o.isMesh));
    return racket;
}
const racket = makeRacket();
racket.position.set(1.2, 0.9, 4.6);
scene.add(racket);
const rack = block([0.5, 0.8, 0.3], [1.2, 0.4, 4.6], palette.wood);
void rack;

// The avatar.
const avatar = createAvatar({ height: HEIGHT });
scene.add(avatar.root);
const traversal = createTraversal({
    world: physics,
    height: HEIGHT,
    skip: (h) => h === ball,
});
const start = { x: 0, z: 5 };
const walker = createWalker(
    { x: start.x, z: start.z },
    { scale: HEIGHT / 1.8, constrain: (s) => traversal.constrain(s) }
);
traversal.place(start.x, start.z);
const move = walkTraversal(walker, traversal);
avatar.setGround(traversal.ground);

const follow = createFollowCamera({ scale: HEIGHT / 1.8 });
const yaw = Number(params.get("yaw"));
if (Number.isFinite(yaw) && params.has("yaw"))
    follow.yaw = follow.targetYaw = yaw;
const pitch = Number(params.get("pitch"));
if (params.has("pitch") && Number.isFinite(pitch))
    follow.pitch = follow.targetPitch = pitch;
const zoom = Number(params.get("zoom"));
if (zoom > 0) follow.distance *= zoom;
const controls = bindControls({ view: renderer.domElement, camera: follow });

const vrmFile = params.get("vrm") || "AliciaSolid.vrm";
Promise.all([
    fetch(`/${vrmFile}`).then((r) => {
        if (!r.ok) throw new Error(`${vrmFile}: ${r.status}`);
        return r.arrayBuffer();
    }),
    lobbyMotionSource({ basic: locomotionUrl, packs: [coreUrl, airUrl] })(),
])
    .then(async ([bytes, clips]) => {
        avatar.attach(await loadVRM(bytes));
        // ?style=toon (cel bands and an ink line), night (tint and glow), small
        const looks: Record<string, any> = {
            toon: { toon: 3, outline: { color: 0x15171c, width: 0.01 } },
            night: { tint: { color: 0x5a6cff, amount: 0.6 }, glow: 0.25 },
            small: { scale: 0.6 },
        };
        const look = looks[params.get("style") ?? ""];
        if (look) avatar.setStyle(look);
        avatar.addClips(clips);
        // ?ball=0.108 puts a ball of that radius (metres) in the right
        // hand: a bowling ball is 0.108, a tennis ball 0.033.
        const radius = Number(params.get("ball"));
        if (radius > 0) {
            const ball = new THREE.Mesh(
                new THREE.SphereGeometry(radius, 32, 20),
                new THREE.MeshStandardMaterial({
                    color: 0x2b3f8c,
                    roughness: 0.3,
                })
            );
            ball.castShadow = true;
            scene.add(ball);
            avatar.hold("right", ball, { grip: "ball", radius });
        }
        // ?clip=run-leap plays a generated motion (test/fixtures/kimodo, or
        // any .npz URL) on a loop, standing in place, to judge the retarget.
        const clip = params.get("clip");
        if (clip) {
            const url = clip.includes("/")
                ? clip
                : await kimodoFixtures[
                      `../test/fixtures/kimodo/${clip}.npz`
                  ]?.();
            if (!url) throw new Error(`No generated clip ${clip}`);
            const made = kimodoClip(
                readNpz(await (await fetch(url as string)).arrayBuffer()),
                { name: "GENERATED" }
            );
            avatar.addClips({ GENERATED: made.clip });
            showClip = true;
            console.log("generated clip", made.contacts, made.fkError);
        }
    })
    .catch((error) => {
        console.error(error);
        status(`Avatar failed: ${error.message}`);
    });

// IK targets, drawn on request.
const markers = new THREE.Group();
markers.visible = false;
scene.add(markers);
const marker = (color: number) => {
    const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 12, 8),
        new THREE.MeshBasicMaterial({ color, depthTest: false })
    );
    m.renderOrder = 10;
    m.visible = false;
    markers.add(m);
    return m;
};
const dots = {
    leftHand: marker(0x3fbf5a),
    rightHand: marker(0xff5f7e),
    leftFoot: marker(0x3fbf5a),
    rightFoot: marker(0xff5f7e),
};

const keys = new Set<string>();
let holding = false,
    watching = false,
    grabbing = false,
    feetIK = true;
const status = (text: string) =>
    (document.getElementById("mode")!.textContent = text);
addEventListener("keydown", (event) => {
    if (event.repeat) return;
    keys.add(event.code);
    if (event.code === "KeyR") {
        holding = !holding;
        avatar.hold("right", holding ? racket : null, { radius: 0.017 });
        if (!holding) racket.position.set(1.2, 0.9, 4.6);
        if (!holding) racket.quaternion.identity();
    }
    if (event.code === "KeyL") {
        watching = !watching;
        avatar.lookAt(watching ? ballMesh : null);
    }
    if (event.code === "KeyE") {
        const near =
            avatar.root.position.distanceTo(
                handle.getWorldPosition(new THREE.Vector3())
            ) < 1.4;
        grabbing = !grabbing && near;
        avatar.reach("left", grabbing ? handle : null);
        avatar.grip("left", grabbing ? 1 : 0);
    }
    if (event.code === "KeyK") {
        const p = physics.position(ball);
        const d = new THREE.Vector3(
            p[0] - avatar.root.position.x,
            0,
            p[2] - avatar.root.position.z
        );
        if (d.length() < 1.5) {
            d.normalize();
            physics.push(ball, [d.x * 2.4, 1.6, d.z * 2.4]);
        }
    }
    if (event.code === "KeyI") markers.visible = !markers.visible;
    if (event.code === "KeyG") {
        feetIK = !feetIK;
        avatar.setGround(feetIK ? traversal.ground : null);
    }
});
addEventListener("keyup", (event) => keys.delete(event.code));

// Click a block's top to jump onto it.
const pointer = new THREE.Vector2();
const picker = new THREE.Raycaster();
let down: { x: number; y: number } | null = null;
renderer.domElement.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
    pointer.set(
        (e.clientX / innerWidth) * 2 - 1,
        -(e.clientY / innerHeight) * 2 + 1
    );
    picker.setFromCamera(pointer, camera);
    const hit = picker.intersectObjects(blocks.slice(1))[0];
    if (!hit || !hit.face || hit.face.normal.y < 0.9) return;
    if (traversal.mode !== "walk") return;
    const from = avatar.root.position;
    if (hit.point.distanceTo(from) > 4.5) return;
    traversal.jumpTo(hit.point, { x: from.x, y: from.y, z: from.z });
});

function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

/** Put the visitor somewhere, facing `heading` (0 faces -z, like the walker). */
function place(x: number, z: number, heading = 0) {
    walker.place({ x, z, rotation: heading });
    traversal.place(x, z);
}
const at = params.get("at")?.split(",").map(Number);
if (at && at.length >= 2 && at.every(Number.isFinite))
    place(at[0], at[1], at[2] ?? 0);

const clock = new THREE.Clock();
// ?slow=0.25 plays everything at a quarter speed, to watch a climb closely.
const timeScale = Math.min(1, Math.max(0.05, Number(params.get("slow")) || 1));
const show = (m: THREE.Mesh, p: { x: number; y: number; z: number } | null) => {
    m.visible = !!p;
    if (p) m.position.set(p.x, p.y, p.z);
};
function frame() {
    const seconds = Math.min(0.1, clock.getDelta()) * timeScale;
    const input = controls.read(seconds);
    const out = move(seconds, input);
    applyTraversal(avatar, out, seconds);
    if (!out.driving) {
        const motion = walkerMotion(walker.state, input);
        avatar.motion = showClip ? { emote: "GENERATED" } : motion;
    }
    physics.advance(seconds);
    sync.update();
    avatar.drive(seconds);
    // The camera follows the drawn body, eased so steps don't jolt it.
    const pose = cameraPose(follow, avatar.root.position, innerWidth);
    applyCameraPose(camera, pose);
    sun.position.set(
        avatar.root.position.x + 8,
        14,
        avatar.root.position.z + 6
    );
    sun.target.position.copy(avatar.root.position);
    show(dots.leftHand, out.hands.left);
    show(dots.rightHand, out.hands.right);
    show(dots.leftFoot, out.feet.left);
    show(dots.rightFoot, out.feet.right);
    status(
        `${out.mode}${avatar.kind === "vrm" ? "" : " · loading avatar"}` +
            `${feetIK ? "" : " · feet IK off"}`
    );
    renderer.render(scene, camera);
    (window as any).lab = { out, avatar, traversal, walker, place };
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
