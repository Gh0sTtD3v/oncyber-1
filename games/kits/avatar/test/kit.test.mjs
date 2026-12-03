import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import {
    createAvatarKit,
    createAvatar,
    createNameTag,
    loadVRM,
} from "../src/index.ts";

const file = (path) => new URL(path, import.meta.url);
const bytes = () => {
    const b = readFileSync(file("./fixtures/square.vrm"));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const locomotion = JSON.parse(
    readFileSync(file("../motion/locomotion.json"), "utf8")
);
const emotes = JSON.parse(readFileSync(file("../motion/emotes.json"), "utf8"));

// A canvas good enough for sprites in Node.
const canvas = (width, height) => ({
    width,
    height,
    getContext: () =>
        new Proxy(
            { measureText: (s) => ({ width: s.length * 28 }) },
            { get: (t, k) => t[k] ?? (() => {}), set: () => true }
        ),
});
const footY = (avatar) =>
    avatar.vrm.humanoid
        .getRawBoneNode("leftFoot")
        .getWorldPosition(new THREE.Vector3()).y;
const hipsY = (avatar) =>
    avatar.vrm.humanoid
        .getRawBoneNode("hips")
        .getWorldPosition(new THREE.Vector3()).y;
const settle = (avatar, crouch = 0, frames = 40) => {
    for (let i = 0; i < frames; i++) avatar.drive(1 / 30, crouch);
    avatar.root.updateMatrixWorld(true);
};

test("the kit's motion files are the lobby's", () => {
    execFileSync(process.execPath, [
        file("../scripts/sync-motion.mjs").pathname,
        "--check",
    ]);
});

test("an Oncyber avatar loads, is scaled to the game's height and plays lobby clips", async () => {
    const avatar = createAvatar({ height: 1.75 });
    assert.equal(avatar.kind, "stand-in");
    avatar.addClips(locomotion); // before the avatar arrives
    avatar.attach(await loadVRM(bytes()));
    assert.equal(avatar.kind, "vrm");
    avatar.root.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(avatar.holder);
    assert.ok(
        Math.abs(size.max.y - size.min.y - 1.75) < 0.02 &&
            Math.abs(size.min.y) < 0.02
    );
    for (const name of ["IDLE", "WALK", "RUN", "JUMP", "WAVING"])
        assert.ok(avatar.hasClip(name), name);
    const arm = avatar.vrm.humanoid.getNormalizedBoneNode("leftUpperArm");
    settle(avatar);
    assert.equal(avatar.playing, "IDLE");
    assert.ok(
        arm.quaternion.angleTo(new THREE.Quaternion()) > 0.5,
        "idle lowers the arms from the T-pose"
    );
    const idleHips = hipsY(avatar);
    assert.ok(
        idleHips > 0.6 && idleHips < 1.2,
        `hips stay at hip height (${idleHips})`
    );
    avatar.motion = { speed: 4.5 };
    settle(avatar);
    assert.equal(avatar.playing, "RUN");
    avatar.motion = { emote: "HIPHOP" };
    settle(avatar);
    assert.equal(
        avatar.playing,
        "IDLE",
        "an emote that isn't loaded leaves the avatar standing"
    );
    avatar.addClips(emotes);
    settle(avatar);
    assert.equal(avatar.playing, "HIPHOP");
    avatar.rest();
    assert.ok(arm.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
    avatar.manual = true;
    avatar.drive(1 / 30);
    assert.ok(
        arm.quaternion.angleTo(new THREE.Quaternion()) < 1e-6,
        "a game posing the rig itself is left alone"
    );
    avatar.dispose();
});

test("the crouch lowers the hips and keeps the feet on the floor", async () => {
    const avatar = createAvatar({ height: 1.75 });
    avatar.attach(await loadVRM(bytes()));
    avatar.addClips(locomotion);
    settle(avatar);
    const standing = { hips: hipsY(avatar), foot: footY(avatar) };
    settle(avatar, 1);
    assert.ok(standing.hips - hipsY(avatar) > 0.25, "hips come down");
    assert.ok(
        Math.abs(footY(avatar) - standing.foot) < 0.04,
        `feet stay put (${footY(avatar)} vs ${standing.foot})`
    );
    settle(avatar, 0);
    assert.ok(
        Math.abs(hipsY(avatar) - standing.hips) < 0.03,
        "and stands back up"
    );
});

test("an avatar put on while standing on a platform stands on it, not sunk into it", async () => {
    const low = createAvatar({ height: 1.75 });
    low.attach(await loadVRM(bytes()));
    low.addClips(locomotion);
    settle(low);
    const high = createAvatar({ height: 1.75 });
    high.root.position.y = 1.36;
    high.attach(await loadVRM(bytes()));
    high.addClips(locomotion);
    settle(high);
    assert.ok(
        Math.abs(footY(high) - 1.36 - footY(low)) < 0.02,
        `feet on the platform (${footY(high) - 1.36} vs ${footY(low)})`
    );
    low.dispose();
    high.dispose();
});

test("an update of no time leaves the pose alone (a paused game does not sink the avatar)", async () => {
    const avatar = createAvatar({ height: 1.75 });
    avatar.attach(await loadVRM(bytes()));
    avatar.addClips(locomotion);
    avatar.motion = { air: true, speed: 2 };
    settle(avatar);
    const before = hipsY(avatar);
    for (let i = 0; i < 20; i++) avatar.drive(0);
    avatar.root.updateMatrixWorld(true);
    assert.ok(
        Math.abs(hipsY(avatar) - before) < 0.005,
        `hips moved ${hipsY(avatar) - before} m over 20 empty updates`
    );
    avatar.dispose();
});

test("name tag: shows the name, and the talking indicator only while talking", () => {
    const tag = createNameTag("Ada", { canvas });
    const [label, icon] = tag.object.children;
    assert.equal(tag.name, "Ada");
    assert.ok(label.scale.x > label.scale.y);
    assert.equal(icon.visible, false);
    tag.setTalking(true);
    assert.equal(icon.visible, true);
    const before = icon.scale.x;
    tag.update(0.1);
    assert.notEqual(icon.scale.x, before, "it pulses");
    tag.setTalking(false);
    assert.equal(icon.visible, false);
    tag.setName("A much longer name than before");
    assert.equal(tag.name, "A much longer name than ");
    tag.dispose();
});

function kitFor(overrides = {}) {
    let clock = 10;
    const asked = [];
    const kit = createAvatarKit({
        services: {
            identity: { avatar: "/me.vrm" },
            avatar: async (ref) => {
                asked.push(ref);
                if (ref.includes("broken")) throw new Error("AVATAR_HTTP_404");
                return bytes();
            },
        },
        motion: async () => locomotion,
        emotes: async () => emotes,
        canvas,
        now: () => clock,
        onError() {},
        ...overrides,
    });
    const scene = new THREE.Scene();
    scene.add(kit.self.root, kit.group);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    camera.position.set(0, 2.3, 4.8);
    camera.lookAt(0, 1.25, 0);
    // Stand-in for a renderer: three calls onBeforeRender on each mesh it draws.
    const render = () =>
        scene.traverseVisible((o) => o.isMesh && o.onBeforeRender());
    const frame = (seconds = 1 / 30) => {
        clock += seconds;
        kit.update(seconds, camera);
        scene.updateMatrixWorld(true);
        render();
    };
    return { kit, scene, camera, frame, asked, tick: (s) => (clock += s) };
}
const idle = () => new Promise((r) => setTimeout(r, 30));

test("kit: the visitor and another player are drawn as their avatars", async () => {
    const { kit, frame, asked } = kitFor();
    assert.equal(await kit.loadSelf(), true);
    kit.setPeers([
        {
            id: "p2",
            name: "Player 2",
            vrm: "/p2.vrm",
            x: 1.5,
            y: 0,
            z: 0,
            h: 0,
            a: 0,
            talking: true,
        },
        {
            id: "p3",
            name: "Player 3",
            vrm: "/broken.vrm",
            x: -1.5,
            y: 0,
            z: 0,
            h: 0,
            a: 1,
        },
        { id: "", name: "nobody" },
    ]);
    assert.equal(kit.others.size, 2);
    await idle();
    for (let i = 0; i < 20; i++) frame();
    const facts = kit.inspect();
    assert.deepEqual(asked.sort(), ["/broken.vrm", "/me.vrm", "/p2.vrm"]);
    assert.equal(facts.avatarSelf, "vrm");
    assert.equal(facts.avatarSelfInFrame, true);
    assert.equal(facts.avatarOthers, 2);
    assert.equal(
        facts.avatarOthersDrawn,
        2,
        "a player whose avatar fails still appears, as a stand-in"
    );
    assert.equal(facts.avatarOthersVrm, 1);
    assert.equal(facts.avatarTalking, 1);
    const p2 = kit.others.get("p2");
    assert.equal(p2.tag.name, "Player 2");
    assert.ok(Math.abs(p2.avatar.root.position.x - 1.5) < 1e-6);
    assert.equal(kit.others.get("p3").avatar.playing, "WALK");
    // Someone leaves.
    kit.setPeers([
        {
            id: "p2",
            name: "Player 2",
            vrm: "/p2.vrm",
            x: 1.5,
            y: 0,
            z: 0,
            h: 0,
            a: 8 + 6,
        },
    ]);
    for (let i = 0; i < 12; i++) frame();
    await idle(); // the emote clips load the first time someone plays one
    for (let i = 0; i < 30; i++) frame();
    assert.equal(kit.inspect().avatarOthers, 1);
    assert.equal(p2.avatar.playing, "HIPHOP", "another player's emote plays");
    kit.dispose();
    assert.equal(kit.group.parent, null);
});

test("kit: wear() swaps the visitor's avatar in place, clips and all", async () => {
    const { kit, frame, asked } = kitFor();
    assert.equal(await kit.loadSelf(), true);
    kit.self.root.position.set(3, 0, -2);
    kit.self.motion = { speed: 1 };
    for (let i = 0; i < 20; i++) frame();
    const first = kit.self.vrm;
    assert.equal(kit.self.playing, "WALK");
    assert.equal(kit.inspect().avatarSelfChanges, 0);

    // The visitor chose another avatar in the page's picker.
    assert.equal(await kit.wear("/second.vrm"), true);
    // (Compared with ===: a failed assertion would print the whole scene.)
    assert.ok(kit.self.vrm !== first, "a new body");
    assert.ok(first.scene.parent === null, "the old one left the scene");
    assert.equal(kit.self.kind, "vrm");
    assert.deepEqual(
        kit.self.root.position.toArray(),
        [3, 0, -2],
        "where the old one stood"
    );
    for (let i = 0; i < 20; i++) frame();
    assert.equal(kit.self.playing, "WALK", "doing what the old one did");
    const facts = kit.inspect();
    assert.equal(facts.avatarSelf, "vrm");
    assert.equal(facts.avatarSelfInFrame, true, "the new one is drawn");
    assert.equal(facts.avatarSelfChanges, 1);
    // An emote learnt before the change still plays after it.
    kit.emote("HIPHOP");
    await idle();
    assert.equal(await kit.wear("/third.vrm"), true);
    for (let i = 0; i < 30; i++) frame();
    assert.equal(kit.self.playing, "HIPHOP");

    // The same avatar again is nothing to do; one that fails leaves the
    // visitor as they were; of two choices in a row the last one wins.
    assert.equal(await kit.wear("/third.vrm"), true);
    assert.equal(kit.inspect().avatarSelfChanges, 2);
    const worn = kit.self.vrm;
    assert.equal(await kit.wear("/broken.vrm"), false);
    assert.ok(kit.self.vrm === worn, "still wearing the last one");
    assert.equal(await kit.wear(""), false);
    const [early, late] = await Promise.all([
        kit.wear("/fourth.vrm"),
        kit.wear("/fifth.vrm"),
    ]);
    assert.deepEqual([early, late], [false, true]);
    assert.equal(kit.inspect().avatarSelfChanges, 3);
    assert.deepEqual(asked, [
        "/me.vrm",
        "/second.vrm",
        "/third.vrm",
        "/broken.vrm",
        "/fourth.vrm",
        "/fifth.vrm",
    ]);
    kit.dispose();
});

test("kit: another player who changes avatar is redrawn as the new one", async () => {
    const { kit, frame, asked } = kitFor();
    const peer = (vrm) => [
        { id: "p2", name: "Player 2", vrm, x: 1, y: 0, z: 0, h: 0, a: 0 },
    ];
    kit.setPeers(peer("/p2.vrm"));
    await idle();
    for (let i = 0; i < 10; i++) frame();
    const p2 = kit.others.get("p2");
    const first = p2.avatar.vrm;
    assert.ok(first);
    // The same avatar announced again is not fetched again.
    kit.setPeers(peer("/p2.vrm"));
    await idle();
    assert.deepEqual(asked, ["/p2.vrm"]);
    kit.setPeers(peer("/p2-new.vrm"));
    await idle();
    for (let i = 0; i < 10; i++) frame();
    assert.deepEqual(asked, ["/p2.vrm", "/p2-new.vrm"]);
    assert.ok(p2.avatar.vrm !== first, "a new body");
    assert.ok(first.scene.parent === null, "the old one left the scene");
    assert.equal(kit.inspect().avatarOthersVrm, 1);
    kit.dispose();
});

test("kit: arrival frame, then standing after entered; emotes ride the pose", async () => {
    const { kit, frame, camera } = kitFor();
    await kit.loadSelf();
    kit.arrival.stage({
        cameraOffset: { x: 0, y: 2, z: -4 },
        cameraTargetOffset: { x: 0, y: 1.2, z: 0 },
        avatarRotation: 0,
        avatarHeight: 1.8,
        fov: 55,
    });
    for (let i = 0; i < 5; i++) frame();
    let facts = kit.inspect();
    assert.equal(facts.avatarArrival, "crouched");
    assert.equal(facts.avatarFacingCamera, true);
    assert.equal(facts.avatarHandsEmpty, true);
    assert.equal(facts.avatarSelfInFrame, true);
    kit.self.root.rotation.y = Math.PI;
    assert.equal(
        kit.inspect().avatarFacingCamera,
        false,
        "back to the camera is not the arrival pose"
    );
    kit.self.root.rotation.y = 0;
    camera.position.set(0, 2, -30);
    camera.lookAt(0, 2, -60);
    frame();
    assert.equal(
        kit.inspect().avatarSelfInFrame,
        false,
        "behind the camera is not in the frame"
    );
    kit.arrival.enter();
    for (let i = 0; i < 30; i++) frame();
    facts = kit.inspect();
    assert.equal(facts.avatarArrival, "standing");
    kit.emote("MOONWALK");
    await idle();
    for (let i = 0; i < 30; i++) frame();
    assert.equal(kit.self.playing, "MOONWALK");
    assert.equal(kit.inspect().avatarEmote, "MOONWALK");
    assert.deepEqual(kit.pose({ x: 1, y: 0, z: 2 }, 0.5), {
        x: 1,
        y: 0,
        z: 2,
        h: 0.5,
        a: 15,
    });
    kit.emote("");
    assert.equal(kit.pose({ x: 0, y: 0, z: 0 }, 0).a, 0);
    kit.dispose();
});

test("kit: no avatar service or no avatar leaves a stand-in, not a crash", async () => {
    const { kit, frame } = kitFor({ services: { identity: {} } });
    assert.equal(await kit.loadSelf(), false);
    kit.setPeers([{ id: "p2", vrm: "/p2.vrm", x: 0, y: 0, z: -2, h: 0, a: 0 }]);
    await idle();
    for (let i = 0; i < 12; i++) frame();
    const facts = kit.inspect();
    assert.equal(facts.avatarSelf, "stand-in");
    assert.equal(facts.avatarOthersDrawn, 1);
    assert.equal(facts.avatarOthersVrm, 0);
    kit.dispose();
});

test("with the lobby's packs, the lobby's own motion clock and finishing pass drive the avatar", async () => {
    const { decodeLobbyMotion, walkerMotion } = await import("../src/index.ts");
    const packs = ["lobby-core.lcp", "lobby-air.lcp"].map((name) =>
        readFileSync(file(`../motion/${name}`))
    );
    const avatar = createAvatar({ height: 1.75 });
    avatar.attach(await loadVRM(bytes()));
    avatar.addClips({ ...locomotion, ...decodeLobbyMotion(packs) });
    for (let i = 0; i < 200 && !avatar.lobbyMotion; i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(avatar.lobbyMotion, "the lobby clock prepares this rig");
    const state = {
        vx: 0,
        vz: 0,
        vy: 0,
        rotation: 0,
        jumpCount: 0,
        floor: true,
    };
    const seen = new Set();
    for (let frame = 0; frame < 150; frame++) {
        // Forward from rest, then a hard left turn while running.
        const input = { strafe: frame > 90 ? -1 : 0, forward: -1, yaw: 0 };
        state.vz = Math.max(-4.5, state.vz - 0.15);
        if (frame > 90) state.vx = Math.max(-3, state.vx - 0.2);
        state.rotation += frame > 90 ? 0.03 : 0;
        avatar.root.rotation.y = state.rotation;
        avatar.motion = walkerMotion(state, input);
        avatar.drive(1 / 60);
        seen.add(avatar.playing);
        avatar.root.updateMatrixWorld(true);
        assert.ok(
            Number.isFinite(hipsY(avatar)) && Number.isFinite(footY(avatar))
        );
    }
    assert.ok(seen.has("RUN") || seen.has("SPRINT"), [...seen].join(","));
    assert.ok(
        [...seen].some(
            (name) => name !== "IDLE" && name !== "WALK" && name !== "RUN"
        ),
        `the clock adds lobby-only clips (starts, turns): ${[...seen].join(
            ","
        )}`
    );
    // An emote still plays from the kit's own clips.
    avatar.addClips(emotes);
    avatar.motion = { emote: "HIPHOP" };
    for (let i = 0; i < 40; i++) avatar.drive(1 / 30);
    assert.equal(avatar.playing, "HIPHOP");
    avatar.dispose();
});

test("walkerMotion gives the lobby clock the walker's travel and steering", async () => {
    const { walkerMotion } = await import("../src/index.ts");
    const m = walkerMotion(
        { vx: 0, vz: -3, vy: 0, rotation: 0, jumpCount: 0, floor: true },
        { strafe: -1, forward: 0, yaw: 0 }
    );
    assert.equal(m.grounded, true);
    assert.equal(m.stopping, false);
    assert.ok(Math.abs(m.headingError) < 1e-9);
    assert.ok(Math.abs(m.turnIntent - Math.PI / 2) < 1e-9);
    const still = walkerMotion(
        { vx: 0, vz: 0, vy: 0, rotation: 0, jumpCount: 0, floor: true },
        { strafe: 0, forward: 0, yaw: 0 }
    );
    assert.equal(still.stopping, true);
    assert.equal(still.turnIntent, 0);
});

test("kit: intent carries look, reach and hold to another player's avatar", async () => {
    const a = kitFor();
    const b = kitFor();
    assert.equal(await a.kit.loadSelf(), true);
    b.kit.setPeers([{ id: "a", vrm: "/a.vrm", x: 0, y: 0, z: 0, h: 0, a: 0 }]);
    for (let i = 0; i < 5; i++) {
        await idle();
        b.frame();
    }
    const racket = new THREE.Object3D();
    racket.userData.netId = "racket";
    a.kit.self.hold("right", racket);
    a.kit.self.lookAt(new THREE.Vector3(2, 1.6, 2));
    a.frame();
    const packet = a.kit.intent();
    assert.ok(packet, "first packet");
    assert.equal(a.kit.intent(), null, "nothing new");
    // Through JSON, as the room would carry it.
    const theirs = new THREE.Object3D();
    const applied = b.kit.applyIntent(
        "a",
        JSON.parse(JSON.stringify(packet)),
        (id) => (id === "racket" ? theirs : null)
    );
    assert.equal(applied, true);
    const other = b.kit.others.get("a").avatar;
    assert.equal(other.held("right"), theirs);
    assert.deepEqual(other.looking.toArray(), [2, 1.6, 2]);
    assert.equal(b.kit.applyIntent("nobody", packet), false);
    assert.equal(b.kit.applyIntent("a", { k: "other" }), false);
});

test("a move added before the motion set is sized like the rest, and the same name again replaces it", async () => {
    const avatar = createAvatar({ height: 1.75 });
    // A made move first (hips in the lobby's centimetres), the body next,
    // the lobby's clips last: the order a game gets them in.
    const still = (name, lean) => ({
        name,
        duration: 1,
        tracks: [
            {
                name: "mixamorigHips.position",
                times: [0, 1],
                values: [0, 96.7448, 0, 0, 96.7448, 0],
            },
            {
                name: "mixamorigSpine.quaternion",
                times: [0, 1],
                values: [lean, 0, 0, Math.sqrt(1 - lean * lean)].concat([
                    lean,
                    0,
                    0,
                    Math.sqrt(1 - lean * lean),
                ]),
            },
        ],
    });
    avatar.addClips({ BOWL: still("BOWL", 0.2) });
    avatar.attach(await loadVRM(bytes()));
    avatar.addClips(locomotion);
    avatar.motion = { emote: "BOWL" };
    settle(avatar);
    assert.equal(avatar.playing, "BOWL");
    const hips = hipsY(avatar);
    assert.ok(hips > 0.6 && hips < 1.2, `hips at hip height (${hips})`);
    const spine = avatar.vrm.humanoid.getNormalizedBoneNode("spine");
    const before = spine.quaternion.angleTo(new THREE.Quaternion());
    avatar.addClips({ BOWL: still("BOWL", 0.5) });
    settle(avatar);
    assert.equal(avatar.playing, "BOWL");
    assert.ok(
        spine.quaternion.angleTo(new THREE.Quaternion()) > before + 0.3,
        "the new clip plays under the old name"
    );
    avatar.dispose();
});

test("with the lobby's packs, a made move still moves the body (one mixer slot per bone)", async () => {
    const { decodeLobbyMotion, kimodoClip } = await import("../src/index.ts");
    const { readNpz } = await import("../src/kimodo.ts");
    const packs = ["lobby-core.lcp", "lobby-air.lcp"].map((name) =>
        readFileSync(file(`../motion/${name}`))
    );
    const fx = readFileSync(file("./fixtures/kimodo/run-leap.npz"));
    const clip = kimodoClip(
        readNpz(fx.buffer.slice(fx.byteOffset, fx.byteOffset + fx.byteLength)),
        { name: "SHOT" }
    ).clip;
    const hand = (avatar) =>
        avatar.vrm.humanoid
            .getRawBoneNode("rightHand")
            .getWorldPosition(new THREE.Vector3());
    const path = async (withLobby) => {
        const avatar = createAvatar({ height: 1.75 });
        avatar.attach(await loadVRM(bytes()));
        avatar.addClips(
            withLobby
                ? { ...locomotion, ...decodeLobbyMotion(packs) }
                : locomotion
        );
        for (let i = 0; withLobby && i < 200 && !avatar.lobbyMotion; i++)
            await new Promise((resolve) => setTimeout(resolve, 5));
        assert.equal(avatar.lobbyMotion, withLobby);
        settle(avatar);
        avatar.addClips({ SHOT: clip });
        avatar.motion = { emote: "SHOT" };
        const out = [];
        for (let i = 0; i < 110; i++) {
            avatar.drive(1 / 60);
            avatar.root.updateMatrixWorld(true);
            if (i >= 50 && i % 10 === 0) out.push(hand(avatar));
        }
        avatar.dispose();
        return out;
    };
    const basic = await path(false);
    const lobby = await path(true);
    // Once blended in, the hand is where the move alone puts it.
    lobby.forEach((p, i) =>
        assert.ok(
            p.distanceTo(basic[i]) < 0.03,
            `sample ${i}: ${p.distanceTo(basic[i]).toFixed(2)} m from the move`
        )
    );
    assert.ok(lobby[0].distanceTo(lobby[3]) > 0.1, "and it is moving");
});

test("kneel lowers the hips under a move and leaves its feet where the move puts them", async () => {
    const { kimodoClip } = await import("../src/index.ts");
    const { readNpz } = await import("../src/kimodo.ts");
    const fx = readFileSync(file("./fixtures/kimodo/run-leap.npz"));
    const clip = kimodoClip(
        readNpz(fx.buffer.slice(fx.byteOffset, fx.byteOffset + fx.byteLength)),
        { name: "SHOT" }
    ).clip;
    const foot = (avatar, side) =>
        avatar.vrm.humanoid
            .getRawBoneNode(`${side}Foot`)
            .getWorldPosition(new THREE.Vector3());
    const play = async (kneel) => {
        const avatar = createAvatar({ height: 1.75 });
        avatar.attach(await loadVRM(bytes()));
        avatar.addClips(locomotion);
        settle(avatar);
        avatar.addClips({ SHOT: clip });
        avatar.motion = { emote: "SHOT" };
        const out = [];
        for (let i = 0; i < 110; i++) {
            avatar.kneel = i >= 30 ? kneel : 0;
            avatar.drive(1 / 60);
            avatar.root.updateMatrixWorld(true);
            if (i >= 40 && i % 10 === 0)
                out.push({
                    hips: hipsY(avatar),
                    left: foot(avatar, "left"),
                    right: foot(avatar, "right"),
                });
        }
        avatar.dispose();
        return out;
    };
    const as = await play(0);
    const low = await play(0.5);
    low.forEach((p, i) => {
        assert.ok(as[i].hips - p.hips > 0.1, `sample ${i}: hips come down`);
        for (const side of ["left", "right"])
            assert.ok(
                p[side].distanceTo(as[i][side]) < 0.02,
                `sample ${i}: ${side} foot ${p[side]
                    .distanceTo(as[i][side])
                    .toFixed(3)} m from where the move puts it`
            );
    });
});

test("a made move that ends hands the body back without a snap", async () => {
    const { decodeLobbyMotion, kimodoClip } = await import("../src/index.ts");
    const { readNpz } = await import("../src/kimodo.ts");
    const packs = ["lobby-core.lcp", "lobby-air.lcp"].map((name) =>
        readFileSync(file(`../motion/${name}`))
    );
    const fx = readFileSync(file("./fixtures/kimodo/run-leap.npz"));
    const clip = kimodoClip(
        readNpz(fx.buffer.slice(fx.byteOffset, fx.byteOffset + fx.byteLength)),
        { name: "SHOT" }
    ).clip;
    const avatar = createAvatar({ height: 1.75 });
    avatar.attach(await loadVRM(bytes()));
    avatar.addClips({ ...locomotion, ...decodeLobbyMotion(packs) });
    for (let i = 0; i < 200 && !avatar.lobbyMotion; i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
    settle(avatar);
    avatar.addClips({ SHOT: clip });
    const hand = () =>
        avatar.vrm.humanoid
            .getRawBoneNode("rightHand")
            .getWorldPosition(new THREE.Vector3());
    // Let go mid-move (a stroke let go after its follow-through), then
    // to three frames from its end: played on while it fades, it would
    // run off its end and start again.
    for (const before of [12, 3]) {
        avatar.motion = { speed: 0 };
        for (let i = 0; i < 90; i++) avatar.drive(1 / 60);
        avatar.motion = { emote: "SHOT" };
        const frames = Math.floor(clip.duration * 60) - before;
        const steps = [];
        let last = null;
        const step = () => {
            avatar.drive(1 / 60);
            avatar.root.updateMatrixWorld(true);
            const now = hand();
            if (last) steps.push(now.distanceTo(last));
            last = now;
        };
        for (let i = 0; i < frames; i++) step();
        const moving = steps.slice(-3);
        avatar.motion = { speed: 0 };
        for (let i = 0; i < 60; i++) step();
        const after = steps.slice(frames - 1);
        // Never faster than the move was going, and no frame-to-frame
        // jolt: the hand slows, it doesn't stop dead or leap.
        const fastest = Math.max(...moving);
        assert.ok(
            Math.max(...after) < Math.max(0.02, fastest * 1.1),
            `${before} from the end: the hand moved ${Math.max(
                ...after
            ).toFixed(3)} m in a frame (the move ${fastest.toFixed(3)})`
        );
        let jolt = 0;
        for (let i = frames - 3; i < steps.length; i++)
            jolt = Math.max(jolt, Math.abs(steps[i] - steps[i - 1]));
        if (before > 6)
            assert.ok(jolt < 0.02, `${before} from the end: jolt ${jolt}`);
    }
    avatar.dispose();
});

test("an emote's blend eases in and out: its first frame is its gentlest, never its biggest", async () => {
    const { easeToward } = await import("../src/rig.ts");
    const state = { x: 1, v: 0 };
    const steps = [];
    for (let i = 0; i < 90; i++) {
        const before = state.x;
        easeToward(state, 0, 7, 1 / 60);
        steps.push(before - state.x);
    }
    const biggest = Math.max(...steps);
    // An exponential step's first frame is its biggest: every joint jolts.
    assert.ok(steps[0] < biggest / 5, `${steps[0]} vs ${biggest}`);
    // It gets there, never past.
    assert.ok(steps.every((s) => s >= -1e-9));
    assert.ok(state.x < 0.01, `${state.x}`);
    // Already moving, it carries on from that speed.
    const moving = easeToward({ x: 1, v: -2 }, 0, 7, 1 / 60);
    assert.ok(1 - moving.x > 0.025);
});

test("without the lobby's clock, the idle eases in as an emote lets go: no jolt that frame", async () => {
    const { kimodoClip } = await import("../src/index.ts");
    const { readNpz } = await import("../src/kimodo.ts");
    const fx = readFileSync(file("./fixtures/kimodo/run-leap.npz"));
    const clip = kimodoClip(
        readNpz(fx.buffer.slice(fx.byteOffset, fx.byteOffset + fx.byteLength)),
        { name: "SHOT" }
    ).clip;
    const avatar = createAvatar({ height: 1.75 });
    avatar.attach(await loadVRM(bytes()));
    avatar.addClips(locomotion);
    settle(avatar);
    avatar.addClips({ SHOT: clip });
    const parts = ["rightHand", "leftFoot", "rightFoot"];
    const at = () =>
        parts.map((n) =>
            avatar.vrm.humanoid
                .getRawBoneNode(n)
                .getWorldPosition(new THREE.Vector3())
        );
    avatar.motion = { emote: "SHOT" };
    const frames = Math.floor(clip.duration * 60) - 25;
    const steps = [];
    let last = null;
    const step = () => {
        avatar.drive(1 / 60);
        avatar.root.updateMatrixWorld(true);
        const now = at();
        if (last) steps.push(now.map((p, i) => p.distanceTo(last[i])));
        last = now;
    };
    for (let i = 0; i < frames; i++) step();
    avatar.motion = { speed: 0, grounded: true, stopping: true };
    for (let i = 0; i < 30; i++) step();
    // Frame to frame, how much faster or slower each part moved.
    let jolt = 0;
    for (let i = frames - 1; i < frames + 5; i++)
        for (let j = 0; j < parts.length; j++)
            jolt = Math.max(jolt, Math.abs(steps[i][j] - steps[i - 1][j]));
    assert.ok(jolt < 0.015, `jolt ${jolt.toFixed(3)} m a frame`);
    avatar.dispose();
});
