/**
 * The tools an AI character gets, the same whether a visitor talks to it
 * or messages it: play one of its animations, and walk somewhere. Also the
 * checks on what the model asks for, so a bad call is answered with why.
 *
 * Pure, safe on the server and in the browser.
 */
import { VOICE_ANIMATIONS } from "./voice/voiceRules";

export const MOVE_KINDS = ["visitor", "artwork", "wander", "home", "stop"];

export const ANIMATION_TOOL = "play_animation";
export const MOVE_TOOL = "move";

export function animationTool() {
    return {
        type: "function",
        name: ANIMATION_TOOL,
        description: "Play one of the character's body animations.",
        parameters: {
            type: "object",
            properties: {
                animation: {
                    type: "string",
                    enum: Object.keys(VOICE_ANIMATIONS),
                },
            },
            required: ["animation"],
        },
    };
}

/** `titles`: the artworks it may walk to, listed to the model. */
export function moveTool(titles: string[]) {
    const choices = titles.filter(Boolean);
    return {
        type: "function",
        name: MOVE_TOOL,
        description:
            "Walk somewhere in the space: to the visitor talking to you, " +
            "to an artwork (by its title), around nearby, back to your " +
            "own spot, or stop where you are.",
        parameters: {
            type: "object",
            properties: {
                to: { type: "string", enum: MOVE_KINDS },
                ...(choices.length
                    ? {
                          artwork: {
                              type: "string",
                              enum: choices,
                              description: "With to: artwork.",
                          },
                      }
                    : {}),
            },
            required: ["to"],
        },
    };
}

/** Something the character does in the world, asked for by the model. */
export type AvatarAction =
    | { type: "move"; to: string; artwork?: string }
    | { type: "animation"; animation: string };

/**
 * A tool call checked: the action to carry out, or why not (told back to
 * the model). `titles` are the artworks it may walk to.
 */
export function checkToolCall(
    name: string,
    args: any,
    titles: string[]
): { action: AvatarAction } | { error: string } {
    if (name === ANIMATION_TOOL) {
        const animation = args?.animation;
        return typeof animation === "string" &&
            Object.prototype.hasOwnProperty.call(VOICE_ANIMATIONS, animation)
            ? { action: { type: "animation", animation } }
            : { error: "Not an animation you have" };
    }
    if (name === MOVE_TOOL) {
        const to = args?.to;
        if (typeof to !== "string" || !MOVE_KINDS.includes(to))
            return { error: "Not a place to walk to" };
        if (to !== "artwork") return { action: { type: "move", to } };
        const wanted = String(args?.artwork ?? "")
            .trim()
            .toLowerCase();
        const title = titles.find((t) => t.toLowerCase() === wanted);
        return title
            ? { action: { type: "move", to, artwork: title } }
            : { error: "No artwork with that title" };
    }
    return { error: "Not available" };
}

/** The actions in a reply that the page will carry out, checked again. */
export function readActions(raw: unknown, titles?: string[]): AvatarAction[] {
    if (!Array.isArray(raw)) return [];
    const out: AvatarAction[] = [];
    for (const it of raw.slice(0, 4)) {
        const name =
            it?.type === "move"
                ? MOVE_TOOL
                : it?.type === "animation"
                ? ANIMATION_TOOL
                : "";
        // Titles are checked again where the walk is planned.
        const checked = checkToolCall(
            name,
            it,
            titles ?? [String(it?.artwork ?? "")].filter(Boolean)
        );
        if ("action" in checked) out.push(checked.action);
    }
    return out;
}
