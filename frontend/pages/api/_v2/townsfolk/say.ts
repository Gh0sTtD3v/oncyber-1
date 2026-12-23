import { z } from "zod";
import { proc } from "@utils/rpc/server";
import { parkWorker, parkLine } from "@features/games/townsfolk/parkCast";
import { PERSONAS, writtenLine } from "@features/cafeTerrace/townsfolk";
import {
    askTownsperson,
    recordLine,
    reserveLine,
} from "@utils/townsfolk/server";

/**
 * A townsperson's answer to the visitor. Falls back to the townsperson's
 * own lines when no model is set up, today's lines are used, or the model
 * does not answer, so the conversation never stops with an error.
 */
export const say = proc({
    auth: true,
    schema: z.object({
        cast: z.string().max(40),
        activity: z.string().max(16).optional(),
        turns: z
            .array(
                z.object({
                    from: z.enum(["visitor", "townsperson"]),
                    text: z.string().max(500),
                })
            )
            .min(1)
            .max(20),
    }),
    async handler({ cast, turns, activity }) {
        const attendant = parkWorker(cast);
        const persona =
            attendant ??
            (Object.hasOwn(PERSONAS, cast) ? PERSONAS[cast] : undefined);
        if (!persona) return { text: "", written: true };
        const written = () => ({
            text: attendant
                ? parkLine(attendant, turns, activity)
                : writtenLine(persona, turns.length),
            written: true,
        });
        if (!process.env.OPENROUTER_API_KEY) return written();
        if (!(await reserveLine(this.userId).catch(() => false)))
            return written();
        try {
            const { text, gesture, usage } = await askTownsperson(
                persona,
                turns,
                fetch,
                process.env,
                activity
            );
            await recordLine(this.userId, usage, !!text);
            return text ? { text, gesture, written: false } : written();
        } catch (error) {
            console.warn("[townsfolk]", (error as Error).message);
            return written();
        }
    },
});
