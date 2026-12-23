// Name tags behind walls, a stage of `pnpm games:check` (docs/games/good-game.md,
// "Avatars"). A tag over someone's head that draws through walls tells the
// player who is in the next room: it reads as a bug, and in a game it gives
// away hiding places. The avatar kit's tags hide behind what stands in
// front of them; this finds tags a game made with the depth test off.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** A name, label or tag, close to a material that skips the depth test. */
const NEAR = 240;
const TAG =
    /\b(?:name[-_ ]?tag|nametag|name[-_ ]?plate|nameplate|label|tag)\b/i;
const NO_DEPTH = /depthTest\s*[:=]\s*(?:false|!1|0)\b/g;
const KIT_OPT_IN = /throughWalls\s*:\s*(?:true|!0)/;

/** What in `text` looks like a name tag drawn through walls, or null. */
export function tagThroughWallsIn(text) {
    for (const match of text.matchAll(NO_DEPTH)) {
        const around = text.slice(
            Math.max(0, match.index - NEAR),
            match.index + match[0].length + NEAR
        );
        if (TAG.test(around)) return around.replace(/\s+/g, " ").slice(0, 120);
    }
    const opt = text.match(KIT_OPT_IN);
    return opt ? opt[0] : null;
}

/**
 * Files in the build that draw name tags through walls. A game whose
 * person wants tags seen through walls (team-mates in a match, say) says
 * why in game.json: `avatars.tagsThroughWalls`, in a sentence.
 */
export function scanTagsThroughWalls(out, manifest = {}) {
    const findings = [];
    const asked = manifest.avatars?.tagsThroughWalls;
    if (typeof asked === "string" && asked.trim().length >= 12) return findings;
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) walk(path);
            else if (/\.m?js$/.test(entry.name)) {
                const found = tagThroughWallsIn(readFileSync(path, "utf8"));
                if (found)
                    findings.push({
                        code: "TAGS_THROUGH_WALLS",
                        message: `${path.slice(
                            out.length + 1
                        )} draws name tags through walls (${found}): use the avatar kit's createNameTag, which hides them behind what stands in front (docs/games/good-game.md). If the game's person asked for it, say why in game.json "avatars.tagsThroughWalls"`,
                    });
            }
        }
    };
    walk(out);
    return findings;
}
