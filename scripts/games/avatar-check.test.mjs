import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserForTests } from "./test/browser.mjs";
import {
    avatarStage,
    idleProblems,
    pickerProblems,
    sentDoubleJump,
    walkingKeys,
} from "./avatar-check.mjs";
import { poseCode } from "../../games/kits/avatar/src/motion.ts";

const world = {
    format: "world",
    arrival: { walkable: true },
    locomotion: "lobby",
    runtime: {
        input: {
            jump: { keyboard: ["Space"] },
            camera: { keyboard: ["KeyQ"] },
        },
    },
};

test("walkable worlds are tested with their own bindings", () => {
    assert.deepEqual(walkingKeys(world), { camera: "KeyQ", jump: "Space" });
    assert.deepEqual(walkingKeys({ ...world, format: "match" }), {});
    assert.deepEqual(walkingKeys({ ...world, arrival: {} }), {});
    assert.deepEqual(walkingKeys({ ...world, runtime: {} }), {});
    const custom = { ...world, locomotion: "own" };
    assert.deepEqual(walkingKeys(custom), { camera: "KeyQ" });
    assert.deepEqual(walkingKeys({ ...world, avatars: { motion: "own" } }), {
        camera: "KeyQ",
    });
    assert.deepEqual(
        walkingKeys({ ...custom, avatars: { doubleJump: true } }),
        {
            camera: "KeyQ",
            jump: "Space",
        }
    );
});

test("the first jump and its flip must be visible to peers on separate presses before landing", () => {
    const launch = poseCode({ air: true, jumps: 1, vy: 4 });
    const fall = poseCode({ air: true, jumps: 1, vy: -5 });
    const flip = poseCode({ air: true, jumps: 2, vy: -5 });
    assert.deepEqual([launch, fall, flip], [3, 6, 5]);
    assert.equal(sentDoubleJump([launch, flip], 1), true);
    assert.equal(sentDoubleJump([0, launch, fall, flip, 0], 3), true);
    assert.equal(sentDoubleJump([launch, fall, 0], 1), false);
    assert.equal(sentDoubleJump([launch, 0, flip], 1), false);
    assert.equal(sentDoubleJump([launch, flip], 2), false);
    assert.equal(sentDoubleJump([launch, flip], 0), false);
    assert.equal(sentDoubleJump([0, flip], 1), false);
    assert.equal(sentDoubleJump([], 0), false);
});

const standing = {
    avatarSelf: "vrm",
    avatarMotion: "page",
    avatarArrival: "standing",
    avatarPlaying: "IDLE_CC0",
    avatarClips: [
        "IDLE",
        "IDLE_CC0",
        "IDLE_ONCYBER",
        "DOUBLE_JUMP",
        "DROP_IDLE",
    ],
};
test("the ready idle comes first, then either relaxed idle with the supplied lobby variants", () => {
    const check = (entered, motion) =>
        idleProblems(world, { entered, motion }, standing.avatarClips);
    for (const avatarPlaying of ["IDLE_CC0", "IDLE", "IDLE_ONCYBER"])
        assert.deepEqual(check(standing, { ...standing, avatarPlaying }), []);
    assert.match(
        check({ ...standing, avatarPlaying: "IDLE" }, standing)[0],
        /first standing idle/
    );
    assert.match(
        check(standing, { ...standing, avatarPlaying: "WALK" })[0],
        /standing idle/
    );
    assert.match(
        check(standing, { ...standing, avatarClips: ["IDLE", "IDLE_CC0"] })[0],
        /IDLE_ONCYBER.*DOUBLE_JUMP.*DROP_IDLE/
    );
    const old = { ...standing, avatarPlaying: "IDLE", avatarClips: ["IDLE"] };
    assert.deepEqual(
        idleProblems(world, { entered: old }, old.avatarClips),
        []
    );
});

test("the idle check only applies to a standing lobby walker reporting clip facts", () => {
    const inactive = { ...standing, avatarPlaying: "SITTING", avatarClips: [] };
    for (const partial of [
        { avatarPlaying: undefined, avatarClips: undefined },
        { avatarArrival: "rising" },
        { avatarArrival: "crouched" },
        { avatarEmote: "SITTING" },
        { seated: true },
        { poseCode: 1 },
        { avatarSelf: "stand-in" },
    ]) {
        const entered = { ...inactive, ...partial };
        assert.deepEqual(
            idleProblems(world, { entered }, standing.avatarClips),
            []
        );
    }
    for (const partial of [
        { format: "match" },
        { locomotion: "own" },
        { arrival: { walkable: false } },
    ])
        assert.deepEqual(
            idleProblems(
                { ...world, ...partial },
                { entered: inactive },
                standing.avatarClips
            ),
            []
        );
});

const { chromium, skip } = browserForTests();

test(
    "browser: the avatar stage presses both keys in the game frame and observes its room poses",
    { skip },
    async (t) => {
        const dir = mkdtempSync(join(tmpdir(), "avatar-check-"));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        writeFileSync(
            join(dir, "index.html"),
            `<!doctype html><script>
        const send = (kind, fields) => parent.postMessage({ type: "oncyber:game:" + kind, ...fields }, "*");
        let walkingCamera = "first-person", jumps = 0;
        addEventListener("message", ({ data }) => {
            if (data.type === "oncyber:game:identity") send("ready");
            if (data.type === "oncyber:inspect") parent.postMessage({
                type: "oncyber:inspect-result", nonce: data.nonce, inspect: { walkingCamera }
            }, "*");
        });
        addEventListener("keydown", event => {
            if (event.repeat) return;
            if (event.code === "KeyQ")
                walkingCamera = walkingCamera === "first-person" ? "follow" : "first-person";
            if (event.code === "Space")
                send("pose", { x: 0, y: ++jumps, z: 0, h: 0, a: jumps === 1 ? 3 : 5 });
        });
        send("hello");
    </script>`
        );
        const why = "This fixture only sends movement and camera state.";
        const report = await avatarStage({
            id: "walk",
            source: dir,
            out: dir,
            chromium,
            manifest: {
                ...world,
                avatars: {
                    others: "other",
                    why,
                    arrival: "none",
                    arrivalWhy: why,
                    motion: "own",
                    motionWhy: why,
                    doubleJump: true,
                },
            },
        });
        assert.deepEqual(report.findings, []);
        assert.deepEqual(report.facts.camera.views, [
            "first-person",
            "follow",
            "first-person",
        ]);
        assert.deepEqual(report.facts.jump.poses, [3, 5]);
    }
);

test("the picker leaves the soundtrack, clock and walking view alone", () => {
    const before = {
        audioSuspended: false,
        hostPhase: "entered",
        walkingCamera: "follow",
    };
    assert.deepEqual(
        pickerProblems(before, { ...before, hostInputPaused: true }),
        []
    );
    for (const patch of [
        { audioSuspended: true },
        { hostPhase: "suspended" },
        { walkingCamera: "first-person" },
    ])
        assert.equal(pickerProblems(before, { ...before, ...patch }).length, 1);
});
