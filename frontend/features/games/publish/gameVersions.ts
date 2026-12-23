import { z } from "zod";
import type { HostFeature } from "./gameRelease";
import {
    PUBLISH_ID,
    PUBLISH_KEEP_RELEASES,
    RELEASE_ID,
    PublishRefused,
    requirePublishCheck,
    type PublishedGame,
    type PublishedRelease,
    type PublishBegin,
} from "./publishedGames";

// The file hash identifies a *build*. Several editable revisions can produce
// that same build. Revision numbers are never reused, even after rollback.
const num = z.number().int().positive().safe();
const branch = z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/)
    .refine((s) => !["live", "constructor", "prototype"].includes(s));
export const stageSchema = z
    .object({
        branch,
        parent: num,
        expected: num.nullable(),
        baseRelease: z.string().regex(RELEASE_ID),
        merge: num.optional(),
        message: z.string().trim().min(1).max(160),
        parts: z
            .array(z.string().regex(/^[a-f0-9]{64}$/))
            .min(1)
            .max(192),
    })
    .strict();
// A compatibility declaration only. It doesn't authorize any service.
export function hostFeatures(
    manifest: PublishBegin["manifest"]
): HostFeature[] {
    if (manifest.hostFeatures === undefined) return [];
    const result = z
        .array(z.enum(["commerce", "moments"]))
        .max(2)
        .safeParse(manifest.hostFeatures);
    if (!result.success)
        throw new PublishRefused("Invalid hostFeatures in game.json.");
    return [...new Set(result.data)];
}
export type Stage = z.infer<typeof stageSchema>;
export type VersionBegin = PublishBegin & { version?: Stage };
export const changeSchema = z
    .object({
        id: z.string().regex(PUBLISH_ID),
        revision: num,
        generation: z.number().int().nonnegative().safe(),
        action: z.enum([
            "promote",
            "rollback",
            "republish",
            "pin",
            "unpin",
            "drop",
        ]),
        branch: branch.optional(),
    })
    .strict();
export type Change = z.infer<typeof changeSchema>;
export type Revision = {
    number: number;
    release: string;
    branch: string;
    parent?: number;
    merge?: number;
    message: string;
    created: string;
    source: boolean;
    pinned?: boolean;
    ancestors: number[];
    wasLive?: boolean;
    hostFeatures?: HostFeature[];
};
export type Book = {
    live: number;
    generation: number;
    heads: Record<string, number>;
    rows: Revision[];
};
export type Snapshot = Pick<PublishedGame, "entry" | "saved" | "together"> & {
    parts: string[];
    local?: boolean;
    // Identical files can come from different source or device declarations.
    uiSeparation?: PublishedRelease["uiSeparation"];
    gamepad?: PublishedRelease["gamepad"];
};
export function snapshot(game: PublishedGame, parts: string[] = []): Snapshot {
    const build = game.releases.find((r) => r.release === game.current);
    return {
        entry: game.entry,
        ...(build?.uiSeparation ? { uiSeparation: build.uiSeparation } : {}),
        ...(build?.gamepad ? { gamepad: build.gamepad } : {}),
        ...(game.saved ? { saved: game.saved } : {}),
        ...(game.together ? { together: true } : {}),
        parts,
    };
}
export function bookOf(game: PublishedGame): Book {
    return (
        game.versions ?? {
            live: 1,
            generation: 0,
            heads: { main: 1 },
            rows: [
                {
                    number: 1,
                    release: game.current,
                    branch: "main",
                    message: "Original published build",
                    created:
                        game.releases.find((r) => r.release === game.current)
                            ?.publishedAt ?? game.updatedAt,
                    source: false,
                    ancestors: [],
                    wasLive: true,
                },
            ],
        }
    );
}
export function findRevision(book: Book, number: number) {
    const row = book.rows.find((r) => r.number === number);
    if (!row)
        throw new PublishRefused(
            "This version is unavailable. Refresh the history."
        );
    return row;
}
export function checkBranch(game: PublishedGame, input: Stage) {
    const book = bookOf(game);
    const parent = findRevision(book, input.parent);
    const head = Object.hasOwn(book.heads, input.branch)
        ? book.heads[input.branch]
        : null;
    if (
        head !== input.expected ||
        (head !== null && head !== parent.number) ||
        parent.release !== input.baseRelease
    )
        throw new PublishRefused(
            "The branch changed. Run oncyber sync or push to a new branch."
        );
    if (head === null && Object.keys(book.heads).length >= 10)
        throw new PublishRefused(
            "Remove a branch before creating another one."
        );
    if (input.merge !== undefined) {
        const other = findRevision(book, input.merge);
        if (!other.source || !parent.source || other.number === parent.number)
            throw new PublishRefused(
                "Choose a different revision with editable source."
            );
    }
}
export function stagedGame(
    game: PublishedGame,
    built: PublishedGame,
    input: Stage,
    now: Date,
    features: HostFeature[] = []
) {
    checkBranch(game, input);
    const book = bookOf(game);
    const number = book.rows[0].number + 1;
    // Keep ancestry across rotation even when intermediate revisions expire.
    // Derive it from retained parents, never from a client's claimed history.
    const parents = [findRevision(book, input.parent)];
    if (input.merge) parents.push(findRevision(book, input.merge));
    const ancestors = book.rows
        .filter((r) =>
            parents.some(
                (p) => p.number === r.number || p.ancestors.includes(r.number)
            )
        )
        .map((r) => r.number);
    const row: Revision = {
        number,
        ancestors,
        hostFeatures: features,
        release: built.current,
        created: now.toISOString(),
        message: input.message,
        source: true,
        branch: input.branch,
        parent: input.parent,
        ...(input.merge ? { merge: input.merge } : {}),
    };
    const heads = { ...book.heads, [input.branch]: number };
    const keep = new Set([book.live, ...Object.values(heads)]);
    const rows = [row, ...book.rows];
    let dropped: Revision | undefined;
    if (rows.length > PUBLISH_KEEP_RELEASES) {
        const removable = [...rows]
            .reverse()
            .find((r) => !keep.has(r.number) && !r.pinned);
        if (!removable)
            throw new PublishRefused(
                "Unpin a version or remove a branch first."
            );
        dropped = removable;
        rows.splice(rows.indexOf(removable), 1);
    }
    // The old live release or a branch tip may have been the first one
    // evicted by the ordinary publish planner. Keep all referenced builds.
    const assets = new Map<string, PublishedRelease>();
    for (const item of [...game.releases, ...built.releases])
        assets.set(item.release, item);
    const retained = new Set(rows.map((r) => r.release));
    for (const key of [...assets.keys()]) {
        if (assets.size <= PUBLISH_KEEP_RELEASES) break;
        if (!retained.has(key)) assets.delete(key);
    }
    const record: PublishedGame = {
        ...game,
        releases: [...assets.values()],
        versions: {
            live: book.live,
            generation: book.generation + 1,
            heads,
            rows,
        },
    };
    return { record, row, dropped };
}

export function changeGame(
    game: PublishedGame,
    input: Change,
    data: Snapshot,
    now: Date
): PublishedGame {
    const book = bookOf(game);
    if (book.generation !== input.generation)
        throw new PublishRefused("History changed. Refresh and try again.");
    const row = findRevision(book, input.revision);
    const versions = { ...book, generation: book.generation + 1 };
    if (input.action === "drop") {
        if (
            !input.branch ||
            input.branch === "main" ||
            book.heads[input.branch] !== row.number
        )
            throw new PublishRefused(
                "Choose a current branch other than main."
            );
        versions.heads = { ...book.heads };
        delete versions.heads[input.branch];
    } else if (input.action === "pin" || input.action === "unpin") {
        const pinned = input.action === "pin";
        if (
            pinned &&
            !row.pinned &&
            book.rows.filter((r) => r.pinned).length >= 5
        )
            throw new PublishRefused(
                "Unpin one of the five protected versions first."
            );
        versions.rows = book.rows.map((r) =>
            r.number === row.number ? { ...r, pinned } : r
        );
    } else {
        const build = game.releases.find((r) => r.release === row.release);
        if (!build) throw new PublishRefused("Build no longer retained.");
        // Rechecking identical files cannot qualify a different revision's
        // source or controller bindings. Rollback restores only past live work.
        if (input.action !== "rollback")
            requirePublishCheck(
                {
                    ...build,
                    uiSeparation:
                        build.uiSeparation === "passed"
                            ? data.uiSeparation
                            : undefined,
                    gamepad: build.gamepad ? data.gamepad : undefined,
                },
                data.entry
            );
        if (input.action === "rollback") {
            if (!row.wasLive || row.number === book.live)
                throw new PublishRefused(
                    "Only a previous live version can be restored."
                );
        } else if (row.number !== book.live) {
            if (!Object.values(book.heads).includes(row.number))
                throw new PublishRefused(
                    "Choose a branch tip or explicitly roll back."
                );
            if (!row.ancestors.includes(book.live))
                throw new PublishRefused(
                    "Live has other edits. Run oncyber merge live and push a new preview first."
                );
            const lost = missingFeatures(book, row);
            if (lost.length)
                throw new PublishRefused(
                    "This version would remove live SDK support for " +
                        lost.join(", ") +
                        ". Restore the integration and push a new preview."
                );
        }
        if (input.action === "republish" && game.status !== "unpublished")
            throw new PublishRefused(
                "Only a taken-down game can be republished."
            );
        if (input.action !== "republish" && game.status === "unpublished")
            throw new PublishRefused(
                "This game was taken down. Republish it explicitly."
            );
        versions.live = row.number;
        versions.rows = book.rows.map((r) =>
            r.number === row.number ? { ...r, wasLive: true } : r
        );
        return {
            ...applySnapshot(game, row, data),
            ...(input.action === "republish"
                ? { status: "unlisted" as const }
                : {}),
            updatedAt: now.toISOString(),
            versions,
        };
    }
    return { ...game, versions };
}
export function applySnapshot(
    game: PublishedGame,
    row: Revision,
    data: Snapshot
): PublishedGame {
    const { saved, together, ...other } = game;
    return {
        ...other,
        current: row.release,
        entry: data.entry,
        ...(data.saved ? { saved: data.saved } : {}),
        ...(data.together ? { together: true } : {}),
    };
}
function missingFeatures(book: Book, row: Revision) {
    return (findRevision(book, book.live).hostFeatures ?? []).filter(
        (f) => !row.hostFeatures?.includes(f)
    );
}
export function versionList(game: PublishedGame) {
    const book = bookOf(game);
    return {
        ...book,
        id: game.id,
        status: game.status,
        owner: game.owner,
        active: !!game.versions,
        rows: book.rows.map((row) => {
            const file = game.releases.find((r) => r.release === row.release);
            return {
                ...row,
                missingFeatures: missingFeatures(book, row),
                bytes: file?.bytes ?? 0,
                url: `/games/${game.id}?version=${row.number}`,
                thumbnail: file?.thumbnail
                    ? `/api/games/releases/${game.id}/${row.release}/thumbnail.jpg`
                    : "",
            };
        }),
    };
}
