import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MToonMaterial } from "@pixiv/three-vrm";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import * as THREE from "three";
import {
    createAvatarKit,
    createAvatar,
    createNameTag,
    othersProblems,
    retargetClip,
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
        "--experimental-strip-types",
        file("../scripts/sync-motion.mjs").pathname,
        "--check",
    ]);
});

test("VRM avatars use node materials on request and keep the legacy default", async () => {
    // Switch the fixture's VRM 0 shader in its GLB JSON chunk. Pad the
    // shorter JSON to keep the binary geometry at its original offset.
    const buffer = Buffer.from(bytes());
    const json = buffer.subarray(20, 20 + buffer.readUInt32LE(12));
    const gltf = JSON.parse(json.toString());
    for (const material of gltf.extensions.VRM.materialProperties)
        material.shader = "VRM/MToon";
    json.fill(32).set(Buffer.from(JSON.stringify(gltf)));
    for (const mtoonMaterialType of [undefined, MToonNodeMaterial]) {
        const vrm = await loadVRM(buffer.buffer, { mtoonMaterialType });
        const materials = [];
        vrm.scene.traverse((o) => {
            if (o.isMesh) materials.push(...[].concat(o.material));
        });
        const expected = mtoonMaterialType ?? MToonMaterial;
        assert.ok(materials.length);
        assert.ok(materials.every((material) => material instanceof expected));
        vrm.dispose();
    }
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
    assert.equal(avatar.playing, "IDLE_CC0");
    assert.ok(
        arm.quaternion.angleTo(new THREE.Quaternion()) > 0.5,
        "idle lowers the arms from the T-pose"
    );
    const idleHips = hipsY(avatar);
    assert.ok(
        idleHips > 0.6 && idleHips < 1.2,
        `hips stay at hip height (${idleHips})`
    );
    avatar.motion = { speed: 3.2 };
    settle(avatar);
    assert.equal(avatar.playing, "RUN");
    avatar.motion = { speed: 4.5 };
    settle(avatar);
    assert.equal(avatar.playing, "SPRINT");
    avatar.motion = { emote: "HIPHOP" };
    settle(avatar);
    assert.equal(
        avatar.playing,
        "IDLE_CC0",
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

test("one depth-tested pill expands from the centre and returns to rest", () => {
    const tag = createNameTag("Ada", { canvas });
    assert.equal(tag.object.children.length, 1);
    const [label] = tag.object.children;
    const width = label.scale.x;
    const texture = label.material.map;
    assert.equal(tag.name, "Ada");
    assert.equal(label.material.depthTest, true);
    assert.equal(label.material.depthWrite, false);
    assert.equal(label.center.x, 0.5);
    assert.equal(tag.wave.width, 0);
    const idle = texture.version;
    tag.update(1);
    assert.equal(texture.version, idle, "no uploads while silent");
    tag.setTalking(true);
    tag.update(0.09);
    assert.equal(tag.wave.opacity, 0, "make space before showing bars");
    assert.ok(label.scale.x > width);
    const halfway = label.scale.x;
    tag.update(0.09);
    assert.ok(label.scale.x > halfway);
    assert.equal(tag.wave.opacity, 1);
    assert.equal(tag.wave.bars.length, 3);
    assert.equal(label.material.map, texture);
    const previous = tag.wave.bars[1].half;
    tag.setTalking(false);
    tag.update(0.12);
    assert.notEqual(tag.wave.bars[1].half, previous);
    assert.equal(tag.wave.opacity, 1, "hold across word breaks");
    tag.update(0.17);
    assert.ok(Math.abs(label.scale.x - halfway) < 1e-8);
    tag.setTalking(true);
    tag.update(0.01);
    assert.ok(label.scale.x > halfway && tag.wave.opacity < 1);
    tag.setName("A much longer name than before");
    assert.equal(tag.name, "A much longer name than ");
    assert.notEqual(label.material.map, texture);
    tag.setName("Ada");
    tag.setTalking(false);
    tag.update(0.5);
    assert.equal(tag.wave.width, 0);
    assert.equal(label.scale.x, width);
    tag.dispose();
});

test("custom renderers get the same timing and bar geometry without sprites", () => {
    const sprite = createNameTag("Ada", { canvas });
    const custom = createNameTag("Ada", { nameTagMode: "custom" });
    assert.equal(custom.object.children.length, 0);
    for (const [talk, seconds] of [
        [true, 0.1],
        [true, 0.12],
        [false, 0.3],
        [true, 0.1],
        [false, 1],
    ]) {
        for (const tag of [sprite, custom]) {
            tag.setTalking(talk);
            tag.update(seconds);
        }
        assert.deepEqual(custom.wave, sprite.wave);
    }
    sprite.dispose();
    custom.dispose();
});

test("a custom peer tag follows the kit clock and the speaking peer check", () => {
    const { kit, frame } = kitFor({ nameTagMode: "custom" });
    kit.setPeers([{ id: "p", name: "Ada", talking: true }]);
    const tag = kit.others.get("p").tag;
    assert.equal(tag.object.children.length, 0);
    frame(0.2);
    assert.equal(tag.wave.opacity, 1);
    const facts = { ...kit.inspect(), avatarOthersDrawn: 1 };
    assert.deepEqual(othersProblems(facts, 1, 0, 1), []);
    assert.match(
        othersProblems({ ...facts, avatarVoiceWaves: 0 }, 1, 0, 1)[0],
        /wave/
    );
    kit.setPeers([{ id: "p", name: "Ada", talking: false }]);
    frame(0.5);
    assert.equal(tag.wave.opacity, 0);
    assert.equal(kit.inspect().avatarVoiceWaves, 0);
    kit.dispose();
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
    const p3 = kit.others.get("p3");
    assert.equal(
        p3.avatar.playing,
        "IDLE",
        "a single old pose must not walk in place"
    );
    for (let i = 1; i <= 12; i++) {
        kit.setPeers([
            { id: "p2", name: "Player 2", vrm: "/p2.vrm", x: 1.5 },
            {
                id: "p3",
                name: "Player 3",
                vrm: "/broken.vrm",
                x: -1.5 + i * 0.16,
                a: 1,
            },
        ]);
        for (let j = 0; j < 3; j++) frame();
    }
    assert.equal(p3.avatar.playing, "WALK");
    assert.equal(p3.avatar.root.getObjectByName("stand-in")?.visible, true);
    assert.equal(p3.tag.name, "Player 3");
    assert.equal(p3.tag.object.visible, true);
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

test("picker previews a posed replacement while no frames or movement advance", async () => {
    const previews = [];
    const { kit, frame, scene } = kitFor({
        onWear() {
            scene.updateMatrixWorld(true);
            const avatar = kit.self;
            previews.push({
                vrm: avatar.vrm,
                clip: avatar.playing,
                hips: hipsY(avatar),
                arm: avatar.vrm.humanoid
                    .getNormalizedBoneNode("leftUpperArm")
                    .quaternion.clone(),
                changes: kit.inspect().avatarSelfChanges,
            });
        },
    });
    await kit.loadSelf();
    const avatar = kit.self;
    avatar.root.position.y = 18;
    avatar.motion = { speed: 1.6 };
    for (let i = 0; i < 20; i++) frame();
    const arm = avatar.vrm.humanoid
        .getNormalizedBoneNode("leftUpperArm")
        .quaternion.clone();
    const hips = hipsY(avatar);
    const previous = avatar.vrm;
    assert.equal(previews.length, 0, "initial loading is not a picker change");
    // No frame() or kit.update() while the host keeps the menu open.
    assert.equal(await kit.wear("/new.vrm"), true);
    assert.equal(previews.length, 1);
    assert.ok(previews[0].vrm !== previous && previews[0].vrm === avatar.vrm);
    assert.equal(previews[0].clip, "WALK");
    assert.equal(previews[0].changes, 1);
    assert.ok(
        Math.abs(previews[0].hips - hips) < 1e-5,
        "same place on the roof"
    );
    assert.ok(
        previews[0].arm.angleTo(arm) < 0.001,
        "same pose without a T-pose frame"
    );

    // A slower request must not overwrite the visitor choosing their old
    // avatar again, or redraw a failed or superseded choice.
    const pending = kit.wear("/pending.vrm");
    assert.equal(await kit.wear("/new.vrm"), true);
    assert.equal(await pending, false);
    assert.equal(await kit.wear("/broken.vrm"), false);
    assert.equal(previews.length, 1);
    assert.equal(await kit.wear("/another.vrm"), true);
    assert.equal(previews.length, 2);
    kit.dispose();
    assert.equal(await kit.wear("/late.vrm"), false);
    assert.equal(previews.length, 2);
});

test("picker previews the first VRM from a stand-in without a T-pose", async () => {
    let angle = 0;
    const { kit, frame } = kitFor({
        services: { identity: {}, avatar: async () => bytes() },
        onWear() {
            angle = kit.self.vrm.humanoid
                .getNormalizedBoneNode("leftUpperArm")
                .quaternion.angleTo(new THREE.Quaternion());
        },
    });
    await kit.loadSelf();
    frame();
    assert.equal(kit.self.kind, "stand-in");
    await kit.wear("/first.vrm");
    assert.ok(angle > 0.5);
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

test("kit: the page's clips are played first; the game's only stand in", async () => {
    const service = {
        identity: { avatar: "/me.vrm" },
        avatar: async () => bytes(),
    };
    // The page hands the lobby's clips over: the game's own are never asked for.
    const sets = [];
    let own = 0;
    const paged = kitFor({
        services: {
            ...service,
            motion: async (set) => {
                sets.push(set);
                return set === "emotes" ? emotes : locomotion;
            },
        },
        motion: async () => (own++, { IDLE: locomotion.IDLE }),
        emotes: undefined,
    });
    assert.equal(paged.kit.inspect().avatarMotion, "none");
    assert.equal(await paged.kit.loadSelf(), true);
    assert.equal(paged.kit.inspect().avatarMotion, "page");
    assert.equal(own, 0);
    assert.ok(paged.kit.self.hasClip("RUN"));
    // Emotes come from the page too, the first time one plays.
    paged.kit.emote("HIPHOP");
    await idle();
    assert.deepEqual(sets, ["locomotion", "emotes"]);
    assert.ok(paged.kit.self.hasClip("HIPHOP"));
    paged.kit.dispose();

    // A page that hands none over (or fails): the game's stand-ins.
    for (const motion of [
        async () => null,
        async () => {
            throw new Error("MOTION_UNAVAILABLE");
        },
    ]) {
        const alone = kitFor({ services: { ...service, motion } });
        assert.equal(await alone.kit.loadSelf(), true);
        assert.equal(alone.kit.inspect().avatarMotion, "game");
        assert.ok(alone.kit.self.hasClip("WALK"));
        alone.kit.dispose();
    }
    // Neither: the avatar still loads, with nothing to play.
    const bare = kitFor({ motion: undefined, emotes: undefined });
    assert.equal(await bare.kit.loadSelf(), true);
    assert.equal(bare.kit.inspect().avatarMotion, "none");
    bare.kit.dispose();
});

test("air: a second jump plays the lobby's double jump, a long drop falls", async () => {
    const { clipWeights, poseCode, readPoseCode, LOCOMOTION } = await import(
        "../src/motion.ts"
    );
    assert.deepEqual(clipWeights({ air: true }), { JUMP: 1 });
    assert.deepEqual(clipWeights({ air: true, jumps: 2 }), { DOUBLE_JUMP: 1 });
    assert.deepEqual(clipWeights({ air: true, vy: -6 }), { FALL: 1 });
    // The wire carries them, so others see the flip too.
    assert.deepEqual(
        clipWeights(readPoseCode(poseCode({ air: true, jumps: 2 }))),
        {
            DOUBLE_JUMP: 1,
        }
    );
    assert.deepEqual(
        clipWeights(readPoseCode(poseCode({ air: true, vy: -6 }))),
        {
            FALL: 1,
        }
    );
    // And the clips ship with the kit, synced from the lobby.
    const shipped = JSON.parse(
        readFileSync(
            new URL("../motion/locomotion.json", import.meta.url),
            "utf8"
        )
    );
    for (const name of LOCOMOTION) assert.ok(shipped[name], name);
});

test("the lobby flip plays once per launch on the local and remote VRM", async () => {
    const { kit, frame } = kitFor();
    await kit.loadSelf();
    const send = (motion) => {
        kit.self.motion = motion;
        const pose = kit.pose({ x: 0, y: motion.air ? 1 : 0, z: 0 }, 0);
        kit.setPeers([{ id: "other", vrm: "/other.vrm", ...pose }]);
        return pose.a;
    };
    send({});
    await idle();
    const peer = kit.others.get("other").avatar;
    assert.equal(peer.kind, "vrm");
    for (let cycle = 0; cycle < 2; cycle++) {
        assert.equal(send({ air: true, jumps: 1, vy: 5 }), 3);
        for (let i = 0; i < 7; i++) frame();
        assert.equal(kit.self.playing, "JUMP");
        assert.equal(send({ air: true, jumps: 2, vy: 5 }), 5);
        // The remote player is drawn a little behind the actual launch.
        const flipped = new Set();
        for (let i = 0; i < 22; i++) {
            frame();
            for (const avatar of [kit.self, peer])
                if (
                    avatar.playing === "DOUBLE_JUMP" &&
                    footY(avatar) > hipsY(avatar)
                )
                    flipped.add(avatar);
        }
        assert.equal(flipped.size, 2, "both sets of feet rise above the hips");
        for (let i = 0; i < 12; i++) frame();
        for (const avatar of [kit.self, peer])
            assert.equal(avatar.playing, "FALL");
        assert.equal(send({}), 0);
        for (let i = 0; i < 12; i++) frame();
    }
    kit.dispose();
});

test("stand-ins and rigs with only a plain jump turn once around their center", async () => {
    const avatar = createAvatar();
    for (const vrm of [false, true]) {
        if (vrm) {
            avatar.attach(await loadVRM(bytes()));
            avatar.addClips({ IDLE: locomotion.IDLE, JUMP: locomotion.JUMP });
        }
        const body = avatar.holder ?? avatar.root.getObjectByName("stand-in");
        const base = body.position.y;
        avatar.motion = { air: true, jumps: 2 };
        settle(avatar, 0, 10);
        assert.ok(Math.abs(body.rotation.x - Math.PI) < 0.3);
        assert.ok(Math.abs(body.position.y + base - avatar.height) < 0.03);
        settle(avatar, 0, 18);
        assert.equal(body.rotation.x, 0);
        assert.equal(body.position.y, base);
        avatar.motion = {};
        settle(avatar, 0, 1);
    }
    avatar.dispose();
});

test("the ready idle carries the lobby hand poses onto rigs with fingers", () => {
    const bones = new Map();
    const humanoid = {
        getNormalizedBoneNode(name) {
            if (!name) return null;
            const node = new THREE.Bone();
            bones.set(name, node);
            return node;
        },
    };
    const clip = retargetClip(
        locomotion.IDLE_CC0,
        { humanoid },
        { x: 0, z: 0, height: 1 },
        97
    );
    assert.equal(clip.tracks.length, locomotion.IDLE_CC0.tracks.length);
    for (const name of [
        "leftThumbMetacarpal",
        "rightIndexIntermediate",
        "leftLittleDistal",
    ])
        assert.ok(
            clip.tracks.some(
                (track) => track.name === bones.get(name).uuid + ".quaternion"
            )
        );
});

test("the ready idle relaxes after confirmed rest and returns after moving", async () => {
    for (const [phase, target] of [
        [0, "IDLE"],
        [0.75, "IDLE_ONCYBER"],
    ]) {
        const avatar = createAvatar({ phase });
        avatar.attach(await loadVRM(bytes()));
        avatar.addClips(locomotion);
        settle(avatar, 1, 195);
        assert.equal(
            avatar.playing,
            "IDLE_CC0",
            "the arrival crouch does not count as rest"
        );
        // A new rest after an action draws from the next deterministic stance.
        avatar.dispose();
        const standing = createAvatar({ phase });
        standing.attach(await loadVRM(bytes()));
        standing.addClips(locomotion);
        settle(standing, 0, Math.round((4 + phase * 2) * 30));
        assert.equal(standing.playing, "IDLE_CC0");
        settle(standing, 0, 28);
        assert.equal(standing.playing, target);
        standing.motion = { speed: 1.6 };
        settle(standing, 0, 6);
        assert.equal(standing.playing, "WALK");
        standing.motion = {};
        settle(standing, 0, 8);
        assert.equal(standing.playing, "IDLE_CC0");
        standing.dispose();
    }
});

test("the worn VRM plays the launch and landing selected for its gait", async () => {
    const { kit, frame } = kitFor();
    await kit.loadSelf();
    for (const [speed, band] of [
        [0, "IDLE"],
        [1.6, "WALKING"],
        [3.2, "RUNNING"],
        [4.5, "SPRINTING"],
    ]) {
        kit.self.motion = { speed, air: true, jumps: 1, vy: 5 };
        for (let i = 0; i < 5; i++) frame();
        assert.equal(
            kit.inspect().avatarPlaying,
            speed ? "JUMP_" + band : "JUMP"
        );
        kit.self.motion = { speed };
        for (let i = 0; i < 4; i++) frame();
        assert.equal(kit.inspect().avatarPlaying, "DROP_" + band);
        for (let i = 0; i < 22; i++) frame();
    }
    assert.ok(kit.inspect().avatarClips.includes("IDLE_CC0"));
    kit.dispose();
});

test("a legacy set still uses its original idle, gait and jump", async () => {
    const avatar = createAvatar();
    avatar.attach(await loadVRM(bytes()));
    const { IDLE, WALK, RUN, JUMP } = locomotion;
    avatar.addClips({ IDLE, WALK, RUN, JUMP });
    settle(avatar, 0, 210);
    assert.equal(avatar.playing, "IDLE");
    avatar.motion = { speed: 4.5 };
    settle(avatar);
    assert.equal(avatar.playing, "RUN");
    avatar.motion = { speed: 4.5, air: true, jumps: 1 };
    settle(avatar, 0, 5);
    assert.equal(avatar.playing, "JUMP");
    avatar.dispose();
});

test("unbound animation bones cannot lift a static export off its fitted floor", () => {
    const scene = new THREE.Group();
    const hips = new THREE.Bone();
    const foot = new THREE.Bone();
    hips.position.y = 1;
    foot.position.y = -1;
    hips.add(foot);
    scene.add(hips, new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.75, 0.3)));
    const bones = { hips, leftFoot: foot };
    const avatar = createAvatar();
    avatar.attach({
        scene,
        humanoid: { getNormalizedBoneNode: (name) => bones[name] ?? null },
        update() {},
    });
    avatar.addClips(locomotion);
    const base = avatar.holder.position.y;
    settle(avatar);
    assert.notEqual(hips.position.y, 1);
    assert.equal(avatar.holder.position.y, base);
    settle(avatar, 0, 240);
    assert.equal(avatar.holder.position.y, base);
    avatar.dispose();
});

test("a ground-level hips node keeps its zero origin through the long idle", () => {
    const scene = new THREE.Group();
    const hips = new THREE.Bone();
    const pelvis = new THREE.Bone();
    const foot = new THREE.Bone();
    pelvis.position.y = 1;
    foot.position.y = -1;
    scene.add(hips);
    hips.add(pelvis);
    pelvis.add(foot);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.75, 0.3));
    body.position.y = 0.875;
    hips.add(body);
    const bones = { hips, leftFoot: foot };
    const avatar = createAvatar();
    avatar.attach({
        scene,
        humanoid: { getNormalizedBoneNode: (name) => bones[name] ?? null },
        update() {},
    });
    avatar.addClips(locomotion);
    settle(avatar);
    assert.equal(hips.position.y, 0);
    settle(avatar, 0, 240);
    assert.equal(avatar.playing, "IDLE");
    assert.equal(hips.position.y, 0);
    assert.ok(Math.abs(foot.getWorldPosition(new THREE.Vector3()).y) < 0.001);
    avatar.dispose();
});

test("ready, both long idles and their blends keep the shoes on the fitted floor", async () => {
    for (const [phase, relaxed] of [
        [0, "IDLE"],
        [0.62, "IDLE_ONCYBER"],
    ]) {
        const avatar = createAvatar({ height: 1.75, phase });
        avatar.root.position.set(4, 8.75, 3);
        avatar.root.rotation.y = 1.4;
        avatar.addClips(locomotion);
        avatar.attach(await loadVRM(bytes()));
        const origin = avatar.root.position.clone();
        const base = avatar.holder.position.y;
        const bounds = new THREE.Box3();
        for (let step = 0; step < 120; step++) {
            avatar.drive(0.1);
            avatar.root.updateMatrixWorld(true);
            const gap =
                bounds.setFromObject(avatar.vrm.scene, true).min.y - origin.y;
            assert.ok(Math.abs(gap) < 0.009, `${avatar.playing} gap ${gap}`);
            assert.deepEqual(avatar.root.position, origin);
        }
        assert.equal(avatar.playing, relaxed);
        avatar.motion = { air: true, jumps: 1, vy: 4 };
        avatar.drive(1 / 60);
        assert.equal(avatar.holder.position.y, base);
        avatar.dispose();
    }
});

test("an older model cannot replace a more recent choice while fitting", async () => {
    const pending = Promise.withResolvers();
    const decoding = Promise.withResolvers();
    const { kit } = kitFor({
        services: {
            identity: { avatar: "" },
            avatar: async (ref) => ref,
        },
        load: async (ref) => {
            if (ref === "/slow.vrm") {
                decoding.resolve();
                await pending.promise;
            }
            const vrm = await loadVRM(bytes());
            vrm.scene.name = ref;
            return vrm;
        },
    });
    const choose = (vrm) =>
        kit.setPeers([
            { id: "p2", name: "Player", vrm, x: 1, y: 0, z: 0, h: 0, a: 0 },
        ]);
    choose("/slow.vrm");
    await decoding.promise;
    choose("/last.vrm");
    const body = kit.others.get("p2").avatar;
    await idle();
    assert.equal(body.vrm?.scene.name, "/last.vrm");
    pending.resolve();
    await idle();
    assert.equal(body.vrm?.scene.name, "/last.vrm");
    kit.dispose();
});

test("two avatar kits keep a loaded VRM facing the displayed stride and stop on silence", async () => {
    const sender = kitFor().kit;
    const { kit, frame } = kitFor({ heading: Math.PI });
    const send = (x, h, ms) => {
        sender.self.motion = { speed: 3.2 };
        kit.setPeers([
            {
                id: "v",
                vrm: "/v.vrm",
                ...sender.pose({ x, y: 0, z: 0 }, h),
                moveMs: ms & 65535,
            },
        ]);
    };
    send(0, -Math.PI / 2, 65000);
    await idle();
    const peer = kit.others.get("v").avatar;
    assert.equal(peer.kind, "vrm");
    const forward = new THREE.Vector3();
    let x = 0,
        steps = 0;
    for (let f = 1; f <= 160; f++) {
        if (f <= 120 && f % 6 === 0)
            send(
                (3.2 * Math.min(f, 120 - f)) / 30,
                f <= 66 ? -Math.PI / 2 : Math.PI / 2,
                65000 + (f / 6) * 200
            );
        frame();
        const dx = peer.root.position.x - x;
        x = peer.root.position.x;
        if (
            f > 12 &&
            f < 120 &&
            Math.abs(dx) > 0.005 &&
            peer.motion.speed > 0
        ) {
            assert.ok(dx * peer.root.getWorldDirection(forward).x >= -0.001);
            steps++;
        }
    }
    assert.ok(steps > 90);
    assert.equal(peer.motion.speed, 0);
    assert.match(peer.playing, /^IDLE/);
    assert.equal(x, 0);
    kit.setPeers([]);
    assert.equal(kit.others.size, 0);
    kit.dispose();
    sender.dispose();
});
