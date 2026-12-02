/**
 * The AI reviewer: looks at a play test's screenshots the way a player
 * would and names what a machine check can't see: text drawn into the
 * canvas that is hard to read, a HUD over the action, broken rendering,
 * nothing on screen saying what to do. Its answer adds warnings to the
 * report; it never blocks a publish. Docs: docs/games/playtest.md.
 */
import { MAX_REVIEW_SHOTS } from "./pricing";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "anthropic/claude-sonnet-4.5";

type Env = Record<string, string | undefined>;

export interface ReviewShot {
    name: string;
    profile: "desktop" | "phone";
    /** A JPEG or PNG as a data URL. */
    image: string;
}

export interface ReviewInput {
    game: string;
    shots: ReviewShot[];
    /** What the machine checks already found, one line each. */
    known: string[];
}

export interface ReviewFinding {
    shot: string;
    profile: string;
    message: string;
}

export const REVIEW_BRIEF = `You are a play tester for small web games. You get screenshots of one game, taken on a phone (portrait, touch) and on a desktop screen while a bot played it. Report only problems a player would notice:
- text that is hard to read: too small for the screen, low contrast with what is behind it, cut off, overlapping
- controls or buttons that are cut off, too small to tap on the phone, or covered by something
- the HUD or menus covering the action, or laid out badly for the screen's shape
- broken rendering: missing or stretched textures, black or empty areas, flickering surfaces, a camera inside a wall, the wrong aspect ratio
- a screen that doesn't say what to do next
Don't report taste, art style or things that look intended. Don't repeat problems already listed as known. If nothing is wrong, answer with no findings.
Answer with JSON only: {"findings":[{"shot":"<shot name>","profile":"phone|desktop","message":"<one sentence: what is wrong and where>"}]}. At most 8 findings.`;

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** Problems with a review request, as one sentence, or null. */
export function reviewInputProblem(input: ReviewInput): string | null {
    if (!input.shots.length) return "There are no screenshots to review.";
    if (input.shots.length > MAX_REVIEW_SHOTS)
        return `At most ${MAX_REVIEW_SHOTS} screenshots per review.`;
    for (const shot of input.shots) {
        if (!DATA_URL.test(shot.image))
            return `"${shot.name}" is not a JPEG, PNG or WebP picture.`;
        if (shot.image.length > 400_000)
            return `"${shot.name}" is too large; send it at 640 px wide.`;
    }
    return null;
}

/** The model's answer, read defensively. */
export function readReview(text: string, shots: ReviewShot[]): ReviewFinding[] {
    let body: any;
    try {
        const start = text.indexOf("{");
        body = JSON.parse(text.slice(start, text.lastIndexOf("}") + 1));
    } catch {
        return [];
    }
    const names = new Set(shots.map((s) => s.name));
    return (Array.isArray(body?.findings) ? body.findings : [])
        .filter(
            (f: any) => f && typeof f.message === "string" && f.message.trim()
        )
        .slice(0, 8)
        .map((f: any) => ({
            shot: names.has(f.shot) ? f.shot : "",
            profile:
                f.profile === "phone" || f.profile === "desktop"
                    ? f.profile
                    : "",
            message: String(f.message).trim().slice(0, 300),
        }));
}

export async function askReviewer(
    input: ReviewInput,
    fetcher: typeof fetch = fetch,
    env: Env = process.env
): Promise<{
    findings: ReviewFinding[];
    model: string;
    costUsd: number | null;
}> {
    if (!env.OPENROUTER_API_KEY) throw new Error("No AI model is set up here.");
    const model = env.PLAYTEST_MODEL || env.OPENROUTER_MODEL || DEFAULT_MODEL;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 55_000);
    const content: any[] = [
        {
            type: "text",
            text: `Game: ${input.game.slice(0, 60)}\nKnown problems:\n${
                input.known
                    .slice(0, 30)
                    .map((k) => `- ${k.slice(0, 200)}`)
                    .join("\n") || "- none"
            }`,
        },
    ];
    for (const shot of input.shots) {
        content.push({
            type: "text",
            text: `Shot "${shot.name}" on the ${shot.profile}:`,
        });
        content.push({ type: "image_url", image_url: { url: shot.image } });
    }
    try {
        const response = await fetcher(OPENROUTER_URL, {
            method: "POST",
            signal: stop.signal,
            headers: {
                Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
                "Content-Type": "application/json",
                "X-Title": "Oncyber play tester",
            },
            body: JSON.stringify({
                model,
                temperature: 0.2,
                max_tokens: 1500,
                usage: { include: true },
                messages: [
                    { role: "system", content: REVIEW_BRIEF },
                    { role: "user", content },
                ],
            }),
        });
        const body: any = await response.json().catch(() => null);
        if (!response.ok || !body?.choices?.length)
            throw new Error(`The model did not answer (${response.status}).`);
        return {
            findings: readReview(
                String(body.choices[0].message?.content || ""),
                input.shots
            ),
            model:
                typeof body.model === "string"
                    ? body.model.slice(0, 80)
                    : model,
            costUsd: Number.isFinite(Number(body.usage?.cost))
                ? Number(body.usage.cost)
                : null,
        };
    } catch (error) {
        throw new Error(
            stop.signal.aborted
                ? "The model took too long."
                : (error as Error).message
        );
    } finally {
        clearTimeout(timer);
    }
}
