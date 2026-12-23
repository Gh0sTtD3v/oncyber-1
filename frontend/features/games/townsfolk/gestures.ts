/**
 * What a park worker does with their body while saying a line. The model
 * picks one from this fixed set by starting its reply with a tag such as
 * "[shrug]"; written and guide lines get one from their words. The page
 * sends it to the park with the speaking cue (`character-cue`), and the
 * park plays it on top of the worker's talking pose.
 */
export const GESTURES = [
    "wave",
    "point",
    "shrug",
    "nod",
    "shake",
    "laugh",
    "think",
    "bow",
    "welcome",
    "thumbs",
] as const;

export type Gesture = (typeof GESTURES)[number];

export type GestureCue = {
    gesture?: Gesture;
    /** The stop number ("03") a pointing worker points toward. */
    toward?: string;
};

export const isGesture = (value: unknown): value is Gesture =>
    typeof value === "string" && GESTURES.includes(value as Gesture);

/** The model's instruction, added to a park worker's brief. */
export const GESTURE_BRIEF =
    "Begin every reply with exactly one gesture tag that fits what you say, then the words: " +
    "[wave] hello or goodbye, [point] giving directions or showing a place, [shrug] not knowing or a mild 'who knows', " +
    "[nod] agreeing, [shake] disagreeing or saying no, [laugh] something funny, [think] considering a question, " +
    "[bow] thanks or a polite welcome, [welcome] open arms for a big welcome or the whole park, [thumbs] encouragement or praise, " +
    "or [talk] for anything else. Example: [point] Walk past the concert shell, the boats are on the left. " +
    "Never use any other tag, and never put a tag anywhere but the very start.";

const TAG = /\[\s*([a-z]+)\s*\]/gi;

/** Takes the gesture tag off a model reply; any other tags go too. */
export function readGestureTag(raw: string): {
    text: string;
    gesture?: Gesture;
} {
    let gesture: Gesture | undefined;
    const text = raw.replace(TAG, (_, word: string) => {
        const name = word.toLowerCase();
        if (!gesture && isGesture(name)) gesture = name;
        return " ";
    });
    return { text: text.replace(/\s+/g, " ").trim(), gesture };
}

const rules: [RegExp, Gesture][] = [
    [
        /\b(i don[’']?t know|not sure|no idea|i[’']?d be guessing|outside my patch|can[’']?t say|who knows)\b/,
        "shrug",
    ],
    [/\b(ha(ha)+|hah|funny|joke|kidding|laugh)\b/, "laugh"],
    [/\b(thank(s| you)?|danke|my pleasure|you[’']?re welcome)\b/, "bow"],
    [/\b(welcome to|luna luna|the whole park)\b/, "welcome"],
    [
        /\b(look for|walk (past|to|into|between|down)|take the|turn (left|right)|on the (left|right)|beyond|just past|by the|beside|at the far end|stop \d\d|over there|this way|follow)\b/,
        "point",
    ],
    [
        /^(moin|hello|hi|hey|hallo|good (morning|evening|afternoon)|bye|goodbye|tschüss|see you)\b/,
        "wave",
    ],
    [
        /\b(good luck|well done|enjoy|have fun|great choice|you[’']?ll love)\b/,
        "thumbs",
    ],
    [/^(hmm|let me think|good question|well,)/, "think"],
    [/^(yes|yeah|ja|of course|sure|exactly|right|indeed|absolutely)\b/, "nod"],
    [/^(no|nein|not really|i[’']?m afraid not|sadly not)\b/, "shake"],
];

/** A gesture for a written line, from its words; none means plain talk. */
export function lineGesture(line: string): Gesture | undefined {
    const text = line.toLowerCase().trim();
    for (const [pattern, gesture] of rules)
        if (pattern.test(text)) return gesture;
    return undefined;
}

/**
 * The cue for a line: the model's own gesture if it gave one, else one from
 * the words. A pointing worker points toward the stop the line names.
 */
export function gestureCue(
    line: string,
    given: Gesture | undefined,
    stopOf: (text: string) => string | undefined
): GestureCue {
    const gesture = given ?? lineGesture(line);
    if (!gesture) return {};
    const toward = gesture === "point" ? stopOf(line) : undefined;
    return toward ? { gesture, toward } : { gesture };
}
