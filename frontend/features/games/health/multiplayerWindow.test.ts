import {
    observeMultiplayer,
    type MultiplayerWindow,
} from "./multiplayerWindow";
import { capturePreviewHealth } from "./previewHealth";

function visit() {
    let now = 0;
    const sent: MultiplayerWindow[] = [];
    const observer = observeMultiplayer(
        "social",
        (w) => sent.push(w),
        () => now
    );
    const at = (ms: number) => {
        now = ms;
        return observer;
    };
    const pose = (time: number, moveMs?: number, fresh = true, players = 2) =>
        at(time).sample([{ id: "private-peer", moveMs, fresh }], players);
    return { sent, at, pose };
}

test("one summary of active movement, wrapping uint16, stationary heartbeat, variable room size", () => {
    const { pose, sent } = visit();
    pose(0, 65500);
    pose(100, 64);
    pose(120, 64, false);
    pose(400, 164); // 300ms locally, 100ms on the server
    pose(600, 364, true, 13); // 5 Hz under load is not a delivery stall
    pose(29_999, 364, false);
    expect(sent).toEqual([]);
    pose(30_000, 364, false);
    expect(sent).toEqual([
        {
            kind: "multiplayer",
            roomType: "social",
            occupancy: "13+",
            intervals: 3,
            lateIntervals: 1,
            variationP95Ms: 200,
            drops: 0,
            recoveries: 0,
            recoveryMaxMs: null,
        },
    ]);
});

test("no invented samples after silence, a missing stamp, a duplicate, departure or hidden tab", () => {
    const { pose, at, sent } = visit();
    pose(0, 0);
    pose(5000, 4);
    pose(5050, 40000);
    pose(5100, 40000);
    pose(5200);
    pose(5300, 40100);
    at(5400).sample([], 1);
    pose(5450, 40200);
    pose(30000, 40200, false);
    expect(sent[0]).toMatchObject({ intervals: 0, variationP95Ms: null });
    pose(30100, 40300);
    at(30200).reset();
    pose(30300, 40400);
    pose(60300, 40400, false);
    expect(sent[1]).toMatchObject({ intervals: 0, variationP95Ms: null });
});

test("retry loops count as one interruption and a recovery can cross windows", () => {
    const { pose, at, sent } = visit();
    at(0).connection("connecting");
    at(5).connection("connected");
    pose(100, 0);
    at(29_500).connection("connecting");
    at(30_000).connection("connecting");
    at(30_100).sample([], 0);
    at(30_500).connection("connected");
    pose(30_510, 100);
    pose(60_500, 100, false);
    expect(sent).toEqual([
        expect.objectContaining({
            drops: 1,
            recoveries: 0,
            recoveryMaxMs: null,
        }),
        expect.objectContaining({
            drops: 0,
            recoveries: 1,
            recoveryMaxMs: 1000,
            intervals: 0,
        }),
    ]);
});

test("no solo traffic, bounded samples, only the nearest 32", () => {
    const { at, sent } = visit();
    at(0).sample([], 1);
    at(40000).sample([], 1);
    expect(sent).toEqual([]);
    const peers = Array.from({ length: 180 }, (_, i) => ({
        id: String(i),
        moveMs: 4,
        fresh: true,
    }));
    at(41_000).sample(peers, 181);
    at(41_200).sample(
        peers.map((p) => ({ ...p, moveMs: 204 })),
        181
    );
    for (let n = 1; n <= 22; n++) at(41000 + 30000 * n).sample(peers, 181);
    expect(sent).toHaveLength(20);
    expect(sent[0].intervals).toBe(32);
});

test("dev-only personless capture omits account metadata and exception text", async () => {
    const old = process.env;
    const original = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({});
    try {
        process.env = {
            ...old,
            NEXT_PUBLIC_VERCEL_ENV: "production",
            NEXT_PUBLIC_GAME_HEALTH_KEY: "mock",
        };
        const e = {
            kind: "error",
            afterReady: true,
            game: "park",
            release: "test",
            device: "desktop",
            where: "private-path",
            message: "private-content",
        } as const;
        capturePreviewHealth(e, "test-visit");
        expect(global.fetch).not.toHaveBeenCalled();
        process.env.NEXT_PUBLIC_VERCEL_ENV = "preview";
        capturePreviewHealth(e, "test-visit");
        const [url, init] = (global.fetch as unknown as jest.Mock).mock
            .calls[0];
        expect(url).toBe("/ingest/i/v0/e");
        expect(init).toMatchObject({
            credentials: "omit",
            referrerPolicy: "no-referrer",
        });
        expect(init.body).not.toContain("private");
        expect(JSON.parse(init.body)).toMatchObject({
            event: "game health",
            properties: {
                $process_person_profile: false,
                $geoip_disable: true,
                distinct_id: "test-visit",
                gameEnvironment: "dev",
                kind: "error",
            },
        });
    } finally {
        global.fetch = original;
        process.env = old;
    }
});
