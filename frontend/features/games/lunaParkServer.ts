import type { GameFrame } from "./publish/gameRelease";
import type { GameEntry } from "./catalog";
import { gameKillSwitch, killSwitchForRelease } from "./health/gameDisabled";

export type ParkHeaders = Record<string, string | string[] | undefined>;

// Deployment-only. Both the page and the asset API require the same alias.
// Only the two named branch builds may use this pack, never a PR or production.
const branch = "dev";
const host = "oncyber-git-" + branch + "-oncyber.vercel.app";
const origin = "https://" + host;
const park = "luna-luna-1987";
const release = "80db03e81496da92";

export function parkDeployment(headers?: ParkHeaders) {
    const deployment = process.env.VERCEL_DEPLOYMENT_ID;
    if (
        !deployment ||
        !/^dpl_[a-zA-Z0-9]{10,64}$/.test(deployment) ||
        process.env.VERCEL !== "1" ||
        process.env.GAMES_PREVIEW === "0" ||
        process.env.NEXT_PUBLIC_GAMES_PREVIEW !== "1" ||
        process.env.VERCEL_ENV !== "preview" ||
        process.env.VERCEL_TARGET_ENV !== "preview" ||
        process.env.VERCEL_GIT_REPO_OWNER !== "oncyberio" ||
        process.env.VERCEL_GIT_REPO_SLUG !== "oncyber" ||
        process.env.VERCEL_GIT_COMMIT_REF !== branch ||
        process.env.VERCEL_BRANCH_URL !== host ||
        process.env.VERCEL_GIT_PULL_REQUEST_ID ||
        headers?.host !== host ||
        (headers.origin !== undefined &&
            headers.origin !== "null" &&
            headers.origin !== origin) ||
        (headers["x-forwarded-host"] !== undefined &&
            headers["x-forwarded-host"] !== host) ||
        headers["x-forwarded-proto"] !== "https"
    )
        return null;
    const root = "/api/luna-park/" + deployment + "/" + release + "/";
    return { deployment, release, root, origin };
}

// The published listing still has to exist. Preserve explicit requests for a
// retained version, the old park, editing and the registered game's pause.
export function previewPark(
    game: GameEntry,
    frame: GameFrame,
    headers?: ParkHeaders
): { game: GameEntry; frame: GameFrame } | null {
    if (
        game.id !== park ||
        !game.registered ||
        frame.source !== "hosted" ||
        !frame.release ||
        frame.preview !== undefined ||
        killSwitchForRelease(gameKillSwitch(park), frame.release).paused
    )
        return null;
    const build = parkDeployment(headers);
    if (!build) return null;
    // Double dashes are reserved from game registration. The native public
    // and party rooms still use Arena's supported social and party grammar.
    const branchRoom = park + "--" + branch + "-" + release;
    const best = { scope: "visitor", stateVersion: 1, maxBytes: 128 } as const;
    // A visitor's record against each opponent at the chess and checkers
    // tables. Theirs alone, like the bests.
    const boards = {
        scope: "visitor",
        stateVersion: 1,
        maxBytes: 8192,
    } as const;
    // What the visitor chose under Settings in More (graphics, exposure...).
    const settings = {
        scope: "visitor",
        stateVersion: 1,
        maxBytes: 512,
    } as const;
    return {
        game: {
            ...game,
            room: null,
            socialRoom: "oncyber-" + branchRoom + "-social-v1",
            together: true,
            relay: false,
            saved: {
                cans: best,
                river: best,
                inflatable: best,
                boards,
                settings,
            },
        },
        // Build from scratch. Never inherit checkout or live-release grants.
        frame: {
            source: "branch",
            src: build.root + "index.html",
            branchRoom,
            // Saves outlive a release: the room is new with each build, a
            // visitor's bests and records are not.
            savedNamespace: park + "--" + branch,
            release,
        },
    };
}
