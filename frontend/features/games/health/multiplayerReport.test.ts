import {
    readGameHealthEvent,
    summarizeGameHealth,
    readFieldHealth,
} from "./gameHealthSummary";
import { healthFindings } from "./healthFindings";

const sample = {
    game: "ace",
    release: "r1",
    device: "desktop",
    kind: "multiplayer",
    roomType: "social",
    occupancy: "2-4",
    intervals: 100,
    lateIntervals: 1,
    variationP95Ms: 8,
    drops: 0,
    recoveries: 0,
    recoveryMaxMs: null,
} as const;
const windowEvent = (patch: Record<string, unknown> = {}) =>
    readGameHealthEvent({ ...sample, ...patch })!;

test("only bounded multiplayer measurements reach the report", () => {
    expect(windowEvent({ name: "guest", pose: [1, 2, 3] })).toEqual(sample);
    for (const patch of [
        { roomType: "other" },
        { occupancy: "guest" },
        { intervals: 1.5 },
        { lateIntervals: 101 },
        { drops: -1 },
        { recoveries: Infinity },
        { variationP95Ms: NaN },
    ])
        expect(windowEvent(patch)).toBeNull();
});

test("weight late delivery by intervals and keep missing timings unknown", () => {
    const drop = windowEvent({
        intervals: 0,
        lateIntervals: 0,
        variationP95Ms: null,
        drops: 1,
    });
    expect(summarizeGameHealth([drop], "ace")[0].multiplayer).toMatchObject({
        lateShare: null,
        medianWindowP95Ms: null,
        recoveryMaxMs: null,
    });
    const [release] = summarizeGameHealth(
        [
            drop,
            windowEvent({
                intervals: 1,
                recoveries: 1,
                recoveryMaxMs: 650,
                variationP95Ms: 217,
            }),
            windowEvent(),
            windowEvent({ variationP95Ms: 10 }),
        ],
        "ace"
    );
    expect(release.multiplayer).toEqual({
        windows: 4,
        measuredWindows: 3,
        intervals: 201,
        lateIntervals: 3,
        lateShare: 3 / 201,
        medianWindowP95Ms: 10,
        drops: 1,
        windowsWithDrops: 1,
        recoveries: 1,
        recoveryMaxMs: 650,
    });
    expect(release.failures).toEqual([]);
    expect(healthFindings(release)).toEqual([]);
});

test("only sustained evidence prompts action", () => {
    const flags = (
        count: number,
        intervals: number,
        lateIntervals: number,
        drops: number
    ) => {
        const rows = Array.from({ length: count }, (_, i) =>
            windowEvent({ intervals, lateIntervals, drops: i < drops ? 2 : 0 })
        );
        return healthFindings(summarizeGameHealth(rows, "ace")[0]).map(
            (f) => f.code
        );
    };
    expect(flags(19, 100, 15, 8)).toEqual([]);
    expect(flags(20, 10, 5, 3)).toEqual([]);
    expect(flags(20, 100, 5, 4)).toEqual([]);
    expect(flags(20, 100, 6, 5)).toEqual([
        "FIELD_MP_DELIVERY",
        "FIELD_MP_DROPS",
    ]);
});

test("filter by site and game before the cap, then decode numeric strings", async () => {
    const queries: string[] = [];
    const fetcher = (async (_url: string, options: RequestInit) => {
        const query = JSON.parse(String(options.body)).query.query;
        queries.push(query);
        const columns = query
            .split(" from events")[0]
            .match(/properties\.\w+/g);
        const row = (release: string) =>
            columns.map((name: string) => {
                const key = name.slice(
                    "properties.".length
                ) as keyof typeof sample;
                if (key === "release") return release;
                return sample[key] == null ? null : String(sample[key]);
            });
        return {
            ok: true,
            json: async () => ({ results: [row("latest"), row("older")] }),
        };
    }) as unknown as typeof fetch;
    const env = { POSTHOG_PERSONAL_API_KEY: "test", POSTHOG_PROJECT_ID: "42" };
    const { ace } = await readFieldHealth(
        ["ace", "bad'input"],
        { ...env, VERCEL_ENV: "preview" },
        fetcher
    );
    expect(queries[0]).toContain("gameEnvironment = 'dev'");
    expect(queries[0]).toContain("properties.game in ('ace')");
    expect(queries[0]).not.toContain("bad");
    expect(queries[0]).toContain("order by timestamp desc limit 20000");
    expect(ace.releases.map((r) => r.release)).toEqual(["latest", "older"]);
    expect(ace.releases[0].multiplayer).toMatchObject({
        lateShare: 0.01,
        medianWindowP95Ms: 8,
    });
    await readFieldHealth(["ace"], env, fetcher);
    expect(queries[1]).toContain(
        "coalesce(properties.gameEnvironment, 'production') = 'production'"
    );
});
