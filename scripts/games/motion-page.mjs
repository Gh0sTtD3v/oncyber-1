// The check's page hands a game the lobby's own animation clips, as the
// site's page does (frontend/features/games/motion): it says so in the
// identity it sends (`motion: true`) and answers each `motion` request with
// the set asked for. The clips are the avatar kit's copies of the lobby's
// files (games/kits/avatar/motion, kept in step by `npm run motion` there),
// served by the check's own server: the game's frame fetches nothing.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MOTION = join(root, "games/kits/avatar/motion");
const SETS = ["locomotion", "emotes"];

/** What the page adds to its `identity` message: it hands clips over. */
export const MOTION_OFFER = "motion: true";

/**
 * Injected as source into a check page: `lobbyMotion(event, frame)` answers
 * a game's `motion` request. A set the server does not have answers null,
 * and the game plays its stand-ins.
 */
export const motionHarness = `function lobbyMotion(event, frame) {
    const type = event.data && event.data.type;
    if (typeof type !== "string" || !type.endsWith(":motion")) return;
    const { set, nonce } = event.data;
    const answer = (clips) => frame.contentWindow.postMessage({ type, set, nonce, clips }, "*");
    if (!${JSON.stringify(SETS)}.includes(set)) return answer(null);
    fetch("/__check/motion/" + set + ".json").then((r) => (r.ok ? r.json() : null)).then(answer, () => answer(null));
}`;

/** Serves `/__check/motion/<set>.json`; true when the request was this one's. */
export function serveMotion(url, res) {
    const match = /^\/__check\/motion\/([a-z]+)\.json$/.exec(url.pathname);
    if (!match) return false;
    const path = join(MOTION, `${match[1]}.json`);
    if (!SETS.includes(match[1]) || !existsSync(path)) {
        res.writeHead(404);
        res.end();
        return true;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(readFileSync(path));
    return true;
}
