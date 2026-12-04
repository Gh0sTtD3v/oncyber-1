/**
 * Motion matching beside today's lobby: the same keys drive both. On the
 * left, the lobby's clips and rig (createAvatar); on the right, the same
 * VRM played from a motion database (src/match.ts) built by
 * match/build.ts into lab/clips/match.bin.
 *
 * `npm run lab` in games/kits/avatar, then /match.html. ?vrm=Summer_L1.vrm
 * picks the avatar, ?only=match hides the lobby one, ?slow=0.25 slows time.
 */
import * as THREE from "three/webgpu";
import {
    createAvatar,
    loadVRM,
    lobbyMotionSource,
    walkerMotion,
} from "@oncyber/avatar-kit";
import locomotionUrl from "@oncyber/avatar-kit/motion/locomotion.json?url";
import coreUrl from "@oncyber/avatar-kit/motion/lobby-core.lcp?url";
import airUrl from "@oncyber/avatar-kit/motion/lobby-air.lcp?url";
import {
    applyCameraPose,
    bindControls,
    cameraPose,
    createFollowCamera,
    createWalker,
} from "@oncyber/kit-locomotion";
import { MotionMatcher, applyToVrm, readDatabase } from "../src/match.ts";

const params = new URLSearchParams(location.search);
const HEIGHT = 1.75;
const GAP = 0.9;
const WALK = Number(params.get("speed")) || 1.35;
const only = params.get("only");

const renderer = new THREE.WebGPURenderer({ antialias: true });
await renderer.init();
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9bccd);
scene.add(new THREE.HemisphereLight(0xe6edff, 0x51483d, 1.7));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(6, 12, 8);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);

// A floor with a 50 cm grid, so slides and step lengths read at a glance.
const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: 0x8d949c, roughness: 1 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const grid = new THREE.GridHelper(80, 160, 0x5d646c, 0x737a82);
grid.position.y = 0.002;
scene.add(grid);

const follow = createFollowCamera({ scale: HEIGHT / 1.8 });
if (params.has("yaw")) follow.yaw = follow.targetYaw = +params.get("yaw")!;
if (params.has("pitch"))
    follow.pitch = follow.targetPitch = +params.get("pitch")!;
follow.distance *= Number(params.get("zoom")) || 1.4;
const controls = bindControls({ view: renderer.domElement, camera: follow });

// Today: the lobby's avatar on the locomotion kit's walker.
const today = createAvatar({ height: HEIGHT });
const walker = createWalker({ x: -GAP, z: 0 }, { scale: HEIGHT / 1.8 });
if (only !== "match") scene.add(today.root);

// Matched: a plain VRM, its bones set from the database each frame.
const matchedRoot = new THREE.Group();
scene.add(matchedRoot);
let matcher: MotionMatcher | null = null;
let matchedVrm: any = null;
let restHips = new THREE.Vector3();
const marks = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.03, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0xff5a36 })
    );
    scene.add(m);
    return m;
});

const vrmFile = params.get("vrm") || "Summer_L1.vrm";
const bytes = () =>
    fetch(`/${vrmFile}`).then((r) => {
        if (!r.ok) throw new Error(`${vrmFile}: ${r.status}`);
        return r.arrayBuffer();
    });
const [lobbyVrm, clips, vrm, dbBytes] = await Promise.all([
    bytes().then((b) => loadVRM(b)),
    lobbyMotionSource({ basic: locomotionUrl, packs: [coreUrl, airUrl] })(),
    bytes().then((b) => loadVRM(b)),
    fetch(params.get("db") || "/clips/match.bin").then((r) => {
        if (!r.ok) throw new Error(`match.bin: ${r.status}`);
        return r.arrayBuffer();
    }),
]);
today.attach(lobbyVrm);
today.addClips(clips);
matchedVrm = vrm;
// Same size as the lobby's avatar.
vrm.scene.updateMatrixWorld(true);
const box = new THREE.Box3().setFromObject(vrm.scene);
const scale = HEIGHT / (box.max.y - box.min.y);
vrm.scene.scale.setScalar(scale);
matchedRoot.add(vrm.scene);
const hipsNode = vrm.humanoid.getNormalizedBoneNode("hips");
restHips = hipsNode.position.clone();
vrm.scene.updateMatrixWorld(true);
const toeY = Math.min(
    ...["leftToes", "rightToes", "leftFoot", "rightFoot"]
        .map((n) => vrm.humanoid.getNormalizedBoneNode(n))
        .filter(Boolean)
        .map((n: THREE.Object3D) => n.getWorldPosition(new THREE.Vector3()).y)
);
const hipHeightWorld = hipsNode.getWorldPosition(new THREE.Vector3()).y - toeY;
const db = readDatabase(dbBytes);
matcher = new MotionMatcher(db, { hipHeight: hipHeightWorld });
matcher.place(GAP, 0, Math.PI);
const worldMatcherScale = scale;

function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

const toWorld = (yaw: number, x: number, z: number) => ({
    x: Math.cos(yaw) * x + Math.sin(yaw) * z,
    z: -Math.sin(yaw) * x + Math.cos(yaw) * z,
});
const timeScale = Math.min(1, Math.max(0.05, Number(params.get("slow")) || 1));
const clock = new THREE.Clock();
const mode = document.getElementById("mode")!;
function frame() {
    const seconds = Math.min(0.1, clock.getDelta()) * timeScale;
    const input = controls.read(seconds);
    // Today.
    const shown = walker.advance(seconds, input);
    today.root.position.set(shown.x, 0, shown.z);
    today.root.rotation.set(0, shown.rotation + Math.PI, 0);
    today.motion = walkerMotion(walker.state, input);
    today.drive(seconds);
    // Matched: the same ask, as a world velocity.
    const intent = toWorld(input.yaw, input.strafe, input.forward);
    const amount = Math.min(1, Math.hypot(intent.x, intent.z));
    const k = amount > 0 ? (WALK * amount) / Math.hypot(intent.x, intent.z) : 0;
    const ask = { x: intent.x * k, z: intent.z * k };
    if (matcher) {
        matcher.update(seconds, ask);
        applyToVrm(matcher, matchedVrm, restHips, scale);
        matchedRoot.position.copy(matcher.position);
        matchedRoot.rotation.set(0, matcher.yaw, 0);
        matchedVrm.update?.(seconds);
        matcher
            .predict(ask)
            .forEach((p, i) => marks[i].position.set(p.x, 0.03, p.z));
    }
    const target =
        only === "match"
            ? matchedRoot.position
            : today.root.position
                  .clone()
                  .add(matchedRoot.position)
                  .multiplyScalar(0.5);
    applyCameraPose(camera, cameraPose(follow, target, innerWidth));
    mode.textContent =
        `left: today's lobby · right: motion matching\n` +
        (matcher
            ? `${matcher.where()} · cost ${matcher.lastCost.toFixed(
                  2
              )} · searches ${matcher.searches}`
            : "loading");
    renderer.render(scene, camera);
    (window as any).lab = {
        matcher,
        walker,
        today,
        matchedRoot,
        scale: worldMatcherScale,
    };
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
