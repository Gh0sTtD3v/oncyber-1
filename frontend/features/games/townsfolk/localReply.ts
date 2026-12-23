import type { Worker } from "./address";
import { parkBrief, type ParkTurn } from "./parkCast";

// Chrome exposes the Prompt API only on supported devices. Do not offer a
// download, retain sessions or send a guest's conversation across the network.
interface LocalModel {
    availability(): Promise<string>;
    create(options: {
        signal: AbortSignal;
        initialPrompts: { role: string; content: string }[];
    }): Promise<{
        prompt(text: string, options: { signal: AbortSignal }): Promise<string>;
        destroy(): void;
    }>;
}

export async function localReply(
    person: Worker,
    turns: ParkTurn[],
    activity: string,
    cancelled: AbortSignal,
    model = (window as Window & { LanguageModel?: LocalModel }).LanguageModel
) {
    const last = turns.at(-1);
    if (!model || cancelled.aborted || last?.from !== "visitor") return;
    const stop = new AbortController();
    const abort = () => stop.abort();
    cancelled.addEventListener("abort", abort, { once: true });
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
            abort();
            resolve(undefined);
        }, 5500);
    });
    async function ask(engine: LocalModel) {
        const { signal } = stop;
        if ((await engine.availability()) !== "available" || signal.aborted)
            return;
        const initialPrompts = [
            { role: "system", content: parkBrief(person, activity) },
            ...turns.slice(-7, -1).map((turn) => ({
                role: turn.from === "visitor" ? "user" : "assistant",
                content: turn.text.slice(0, 400),
            })),
        ];
        const session = await engine.create({ signal, initialPrompts });
        try {
            if (signal.aborted) return;
            const response = await session.prompt(last!.text, { signal });
            if (!signal.aborted)
                return response
                    .replace(/\*[^*]{0,80}\*/g, "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .slice(0, 400);
        } finally {
            session.destroy();
        }
    }
    try {
        return await Promise.race([ask(model), timeout]);
    } catch {
        // A device can be busy or unable to run the visitor's language.
        return;
    } finally {
        clearTimeout(timer!);
        cancelled.removeEventListener("abort", abort);
    }
}
