/**
 * Sewn clothes: garments drafted as sewing patterns and draped on the
 * figure by a cloth simulator (see README.md). Two steps run here, either
 * side of the simulator:
 *
 *   body <dir> [cell] [arm degrees] [nohead]
 *       the figure's body as the simulator wants it, and its measurements;
 *       with `nohead`, its head drawn in to a stub on the neck, for
 *       draping a hood: on a head a hood stays up, and with nothing
 *       there it falls and lies down the back as a hood does when worn
 *   wear <outfit id> <drapes dir> <outfit .glb>
 *       an outfit of outfits.json, its garments draped in <drapes dir>,
 *       as a file the figure wears
 *
 * Bundled and run by ../sewn.ts; not run directly.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { loadFigure } from "../clothes/figure";
import { measure, writeBody } from "./body";
import { closedSkin, lowerArms } from "./pose";
import OUTFITS from "./outfits.json";
import { wear, type SewnOutfit } from "./wear";

declare const process: { argv: string[]; env: Record<string, string> };

const ROOT = process.env.CLOTHES_ROOT;
const FIGURE = path.join(ROOT, "frontend/public/models/figure_male.vrm");
const [command, ...args] = process.argv.slice(2);
const figure = await loadFigure(FIGURE);

if (command === "body") {
    const out = args[0];
    const cell = Number(args[1] || 0.006);
    const degrees = Number(args[2] || 0);
    mkdirSync(out, { recursive: true });
    const standing = closedSkin(figure, cell);
    const closed = lowerArms(standing, degrees);
    if (args[3] === "nohead") {
        const head = figure.bone("head");
        const [cx, top, cz] = figure.joint("head");
        const P = closed.positions;
        for (let v = 0; v < P.length / 3; v++) {
            let share = 0;
            for (let k = 0; k < 4; k++)
                if (closed.joints[v * 4 + k] === head)
                    share += closed.weights[v * 4 + k];
            if (share <= 0) continue;
            // Wholly the head's: in to a low dome on the neck; shared
            // with the neck: part of the way, so the skin stays whole.
            const to = [
                cx + (P[v * 3] - cx) * 0.55,
                top + (P[v * 3 + 1] - top) * 0.12,
                cz + (P[v * 3 + 2] - cz) * 0.55,
            ];
            for (let k = 0; k < 3; k++)
                P[v * 3 + k] += (to[k] - P[v * 3 + k]) * share;
        }
    }
    console.log(
        `closed skin: ${closed.positions.length / 3} vertices, ${
            closed.indices.length / 3
        } triangles`
    );
    // Girths are taken with the arms out; only their angle changes.
    const level = measure(standing).body.arm_pose_angle;
    const m = writeBody(closed, out, "figure", standing, level + degrees);
    console.log(JSON.stringify(m.body));
} else if (command === "wear") {
    const outfit = (OUTFITS as unknown as Record<string, SewnOutfit>)[args[0]];
    if (!outfit) throw new Error(`No sewn outfit called ${args[0]}`);
    await wear({
        figure,
        figureFile: FIGURE,
        outfit,
        drapes: args[1],
        out: args[2],
    });
} else {
    throw new Error(
        "sewn: body <dir> ... or wear <outfit> <drapes dir> <.glb>"
    );
}
