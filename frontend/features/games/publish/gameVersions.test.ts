/** @jest-environment node */
import {
    bookOf,
    changeGame,
    checkBranch,
    snapshot,
    stageSchema,
    stagedGame,
    versionList,
    type Stage,
} from "./gameVersions";
import type { PublishedGame, PublishedRelease } from "./publishedGames";
const now = new Date("2026-01-01");
const asset = (n: number): PublishedRelease => ({
    backend: "local",
    release: n.toString(16).padStart(16, "0"),
    bytes: 123,
    files: 3,
    publishedAt: now.toISOString(),
    check: "self-reported",
    renderer: "webgpu",
    gameplay: "passed",
    uiSeparation: "passed",
    gamepad: "unclaimed",
});
const initial: PublishedGame = {
    id: "my-game",
    owner: "owner",
    current: asset(1).release,
    releases: [asset(1)],
    entry: { title: "First", devices: ["desktop"] } as any,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    status: "listed",
    together: true,
};
function push(game: PublishedGame, n: number, branch = "main") {
    const base = bookOf(game);
    const input: Stage = {
        parent: base.heads[branch] ?? 1,
        expected: base.heads[branch] ?? null,
        branch,
        baseRelease: asset(base.heads[branch] ?? 1).release,
        parts: ["1".repeat(64)],
        message: "Another update",
    };
    return stagedGame(
        game,
        {
            ...game,
            current: asset(n).release,
            releases: [...game.releases, asset(n)].slice(-20),
        },
        input,
        now
    ).record;
}
test("unverified previews cannot go live, but old live games remain recoverable", () => {
    const preview = push(initial, 2);
    preview.releases = preview.releases.map(
        ({ renderer, gameplay, uiSeparation, gamepad, ...build }) => build
    );
    const change = { id: preview.id, revision: 2, generation: 1 };
    for (const action of ["promote", "republish"] as const) {
        const game: PublishedGame = {
            ...preview,
            status: action === "republish" ? "unpublished" : "listed",
        };
        expect(() =>
            changeGame(game, { ...change, action }, snapshot(game), now)
        ).toThrow(/WebGPU/);
    }
    preview.releases[1] = asset(2);
    const live = changeGame(
        preview,
        { ...change, action: "promote" },
        snapshot({ ...preview, current: asset(2).release }),
        now
    );
    const restored = changeGame(
        live,
        { id: live.id, revision: 1, generation: 2, action: "rollback" },
        snapshot(preview),
        now
    );
    expect(restored.current).toBe(initial.current);
});

test.each(["promote", "republish"] as const)(
    "%s requires gameplay and the target revision's UI and controller checks",
    (action) => {
        const preview = push(initial, 2);
        if (action === "republish") preview.status = "unpublished";
        const build = preview.releases[1];
        const data = snapshot({ ...preview, current: build.release });
        data.entry = { ...data.entry, devices: ["gamepad"] };
        const change = () =>
            changeGame(
                preview,
                { id: preview.id, revision: 2, generation: 1, action },
                data,
                now
            );
        delete build.gameplay;
        expect(change).toThrow(/gameplay/);
        build.gameplay = "passed";
        delete build.uiSeparation;
        expect(change).toThrow(/UI separation/);
        build.uiSeparation = "passed";
        delete data.uiSeparation;
        expect(change).toThrow(/UI separation/);
        data.uiSeparation = "passed";
        // Rechecking identical files with a controller cannot qualify this
        // revision, nor can dropping the claim invalidate its own pass.
        build.gamepad = "passed";
        expect(change).toThrow(/gamepad/);
        delete data.gamepad;
        expect(change).toThrow(/gamepad/);
        data.gamepad = "passed";
        delete build.gamepad;
        expect(change).toThrow(/gamepad/);
        build.gamepad = "unclaimed";
        expect(change().entry.devices).toEqual(["gamepad"]);
    }
);

test("history rotates without evicting live, pinned or branch builds", () => {
    let game = push(initial, 2, "demo");
    game = push(game, 3);
    game = changeGame(
        game,
        { id: game.id, revision: 3, action: "pin", generation: 2 },
        snapshot(game),
        now
    );
    for (let n = 4; n <= 40; n++) game = push(game, n);
    const book = versionList(game);
    expect(book.rows.length).toBe(20);
    expect(book.heads).toEqual({ main: 40, demo: 2 });
    expect(book.rows.map((r) => r.number)).toEqual(
        expect.arrayContaining([1, 2, 3, 40])
    );
    expect(book.rows.some((r) => r.number === 4)).toBe(false);
    expect(game.current).toEqual(asset(1).release);
    expect(game.releases).toHaveLength(20);
    for (const row of book.rows)
        expect(game.releases.map((r) => r.release)).toContain(row.release);
    game = changeGame(
        game,
        {
            id: game.id,
            revision: 2,
            action: "drop",
            branch: "demo",
            generation: book.generation,
        },
        snapshot(game),
        now
    );
    expect(bookOf(game).heads).toEqual({ main: 40 });
});
test("the server rejects forged parents, oversized manifests and unsafe names", () => {
    const input = {
        branch: "main",
        message: "ice",
        parent: 1,
        baseRelease: asset(1).release,
        expected: 1,
        parts: ["b".repeat(64)],
    };
    const validated = stageSchema.parse(input);
    checkBranch(initial, validated);
    expect(() =>
        checkBranch(initial, { ...validated, baseRelease: asset(9).release })
    ).toThrow(/changed/);
    for (const branch of [
        "live",
        "../file",
        "__proto__",
        "constructor",
        "main/name",
    ])
        expect(stageSchema.safeParse({ ...input, branch }).success).toBe(false);
    expect(
        stageSchema.safeParse({
            ...input,
            parts: Array(193).fill(input.parts[0]),
        }).success
    ).toBe(false);
});
test("a reviewed sibling cannot displace newer live work until merged, even with a fresh history token", () => {
    let game = push(initial, 2);
    const fork = (n: number, branch: string, parent: number, merge?: number) =>
        stagedGame(
            game,
            {
                ...game,
                current: asset(n).release,
                releases: [...game.releases, asset(n)],
            },
            {
                branch,
                parent,
                merge,
                expected: bookOf(game).heads[branch] ?? null,
                baseRelease: asset(parent).release,
                parts: ["b".repeat(64)],
                message: branch,
            },
            now
        ).record;
    const change = (
        revision: number,
        action: "promote" | "rollback" = "promote"
    ) =>
        changeGame(
            game,
            {
                id: game.id,
                revision,
                action,
                generation: bookOf(game).generation,
            },
            snapshot(game),
            now
        );
    game = fork(3, "music", 2);
    game = fork(4, "flowers", 2);
    game = change(3);
    expect(() => change(4)).toThrow(/merge live/);
    expect(() => change(4, "rollback")).toThrow(/previous live/);
    expect(bookOf(game).live).toBe(3);
    game = fork(5, "flowers", 4, 3);
    game = change(5);
    expect(bookOf(game).live).toBe(5);
    game = change(3, "rollback");
    expect(bookOf(game).heads).toEqual({ main: 2, music: 3, flowers: 5 });
    expect(bookOf(game).live).toBe(3);
});
test("retained ancestors still protect promotions after intermediate builds rotate out", () => {
    let game = push(initial, 2);
    game = changeGame(
        game,
        { id: game.id, revision: 2, generation: 1, action: "promote" },
        snapshot(game),
        now
    );
    for (let n = 3; n <= 40; n++) game = push(game, n);
    expect(bookOf(game).rows[0].ancestors).toContain(2);
    expect(bookOf(game).rows[0].ancestors.length).toBeLessThanOrEqual(20);
    game = changeGame(
        game,
        {
            id: game.id,
            revision: 40,
            generation: bookOf(game).generation,
            action: "promote",
        },
        snapshot(game),
        now
    );
    expect(bookOf(game).live).toBe(40);
});
test("an unrelated change cannot quietly drop the promoted commerce contract", () => {
    const second = push(initial, 2);
    second.versions!.rows[0].hostFeatures = ["commerce", "moments"];
    const live = changeGame(
        second,
        { action: "promote", id: initial.id, revision: 2, generation: 1 },
        snapshot(second),
        now
    );
    const third = push(live, 3);
    const promote = () =>
        changeGame(
            third,
            { action: "promote", id: initial.id, revision: 3, generation: 3 },
            snapshot(third),
            now
        );
    expect(versionList(third).rows[0].missingFeatures).toEqual([
        "commerce",
        "moments",
    ]);
    expect(promote).toThrow(/commerce, moments/);
    third.versions!.rows[0].hostFeatures = ["moments"];
    expect(promote).toThrow(/commerce/);
    third.versions!.rows[0].hostFeatures = ["commerce", "moments"];
    expect(promote().current).toBe(asset(3).release);
});
