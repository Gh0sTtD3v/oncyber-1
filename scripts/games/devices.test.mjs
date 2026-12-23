import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { describeDevices } from "../../games/runtime/src/devices.ts";
import { deviceResults, gamepadScenario, phoneFrameScale } from "./devices.mjs";

const passed = () => ({ status: "passed", findings: [] });
const failed = (code) => ({
    status: "failed",
    findings: [{ code, message: "the action did not reach the game" }],
});
const jump = { jump: { gamepad: "button-a", touch: "button" } };
const press = { type: "action", action: "jump" };
const release = { ...press, value: 0 };
const log = { jump: { device: "gamepad", value: 0, count: 2 } };

test("correct only an iframe sized twice by the emulated device scale", () => {
    const phone = { width: 412, height: 839 };
    const frame = { width: 157, height: 320, dpr: 2.625 };
    assert.equal(phoneFrameScale(phone, frame), 2.625);
    assert.equal(phoneFrameScale(phone, { ...phone, dpr: 2.625 }), 1);
    assert.equal(phoneFrameScale(phone, { ...frame, height: 839 }), 1);
});

test("a valid gamepad binding does not excuse another unknown one", () => {
    const described = describeDevices({
        devices: ["gamepad"],
        runtime: { input: { ...jump, use: { gamepad: "button-z" } } },
    });
    const { blocking } = deviceResults(described, { gamepad: passed() });
    assert.match(blocking[0].message, /GAMEPAD_BINDING_UNKNOWN/);
});

test("a passive or release-only scenario never demonstrates gamepad support", () => {
    for (const steps of [[{ type: "assert" }], [release]]) {
        const findings = gamepadScenario(steps, new Set(["jump"]), log);
        assert.equal(findings[0].code, "GAMEPAD_NO_ACTION");
    }
});

test("each nonzero action must drive the pad and reach the gamepad controls", () => {
    const steps = [press, release];
    const pressed = new Set(["jump"]);
    for (const findings of [
        gamepadScenario(steps, new Set(), log),
        gamepadScenario(steps, pressed, undefined),
        gamepadScenario(steps, pressed, {
            jump: { device: "touch", count: 2 },
        }),
        gamepadScenario(steps, pressed, {
            jump: { device: "gamepad", count: 0 },
        }),
    ]) {
        assert.equal(findings[0].code, "GAMEPAD_INPUT_MISSING");
        assert.match(findings[0].message, /jump/);
    }
    assert.deepEqual(gamepadScenario(steps, pressed, log), []);

    const axis = { type: "action", action: "lookX", value: -0.5 };
    const missing = gamepadScenario([...steps, axis], pressed, log);
    assert.match(missing[0].message, /lookX/);
    assert.doesNotMatch(missing[0].message, /jump/);
    pressed.add("lookX");
    assert.deepEqual(
        gamepadScenario([...steps, axis], pressed, {
            ...log,
            lookX: { device: "gamepad", value: -0.5, count: 1 },
        }),
        []
    );
});

test("both claimed profiles must pass their browser visits", () => {
    const described = describeDevices(
        { devices: ["phone", "gamepad"], runtime: { input: jump } },
        ["jump"]
    );
    const result = deviceResults(described, {
        phone: failed("CONTROL_DEAD"),
        gamepad: failed("PROFILE_CRASHED"),
    });
    assert.deepEqual(
        result.blocking.map((f) => f.code),
        ["PHONE_FAILED", "GAMEPAD_FAILED"]
    );
    assert.match(result.blocking[1].message, /PROFILE_CRASHED/);
});

test("a claimed controller needs a valid binding even on a passive visit", () => {
    for (const input of [{}, { jump: { gamepad: "button-z" } }]) {
        const described = describeDevices({
            devices: ["gamepad"],
            runtime: { input },
        });
        const result = deviceResults(described, {
            phone: passed(),
            gamepad: passed(),
        });
        assert.equal(result.report.profiles.gamepad.status, "failed");
        assert.equal(result.blocking[0].code, "GAMEPAD_FAILED");
        assert.match(result.blocking[0].message, /NO_GAMEPAD_BINDINGS/);
    }
});

test("skipping a claimed gamepad visit cannot qualify a release", () => {
    const described = describeDevices({
        devices: ["desktop", "gamepad"],
        runtime: { input: jump },
    });
    const { blocking } = deviceResults(described, { phone: passed() });
    assert.equal(blocking[0].code, "GAMEPAD_FAILED");
    assert.match(blocking[0].message, /no report/);
});

test("a successful browser report cannot hide a missing scenario binding", () => {
    const input = { ...jump, interact: { keyboard: ["KeyE"] } };
    const described = describeDevices(
        { devices: ["gamepad"], runtime: { input } },
        ["jump", "interact"]
    );
    const result = deviceResults(described, {
        phone: passed(),
        gamepad: passed(),
    });
    assert.match(
        result.blocking[0].message,
        /GAMEPAD_ACTIONS_UNREACHABLE.*interact/
    );
});

test("unclaimed profiles are advice even when bindings or visits fail", () => {
    const described = describeDevices({
        devices: ["desktop"],
        runtime: { input: { ...jump, use: { gamepad: "button-z" } } },
    });
    const result = deviceResults(described, {
        phone: failed("NO_TOUCH_CONTROLS"),
        gamepad: failed("CONTROL_DEAD"),
    });
    assert.deepEqual(result.blocking, []);
    assert.equal(result.report.profiles.gamepad.claimed, false);
    assert.equal(result.report.notes[0].code, "GAMEPAD_BINDING_UNKNOWN");
    assert.match(result.lines.join("\n"), /gamepad\s+failed \(not claimed/);
    assert.deepEqual(
        deviceResults(described, { phone: passed() }).blocking,
        []
    );
});

for (const starter of ["lantern-tag", "cli/starter/experience"]) {
    test(`${starter} binds every scenario action to a controller`, () => {
        const read = (name) =>
            JSON.parse(
                readFileSync(
                    new URL(
                        `../../games/${starter}/${name}.json`,
                        import.meta.url
                    ),
                    "utf8"
                )
            );
        const { steps } = read("scenario");
        const actions = steps
            .filter((step) => step.type === "action")
            .map((step) => step.action);
        const described = describeDevices(read("game"), actions);
        assert.ok(described.declared.includes("gamepad"));
        assert.ok(
            steps.some((s) => s.type === "action" && (s.value ?? 1) !== 0)
        );
        for (const action of actions)
            assert.ok(described.gamepad.includes(action), action);
        const { blocking } = deviceResults(described, {
            phone: passed(),
            gamepad: passed(),
        });
        assert.deepEqual(blocking, []);
    });
}
