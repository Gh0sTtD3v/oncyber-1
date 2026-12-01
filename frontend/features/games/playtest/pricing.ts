/**
 * What the play tester costs, in credits (one credit is one US cent;
 * features/credits/ledger.ts). Play tests on the creator's own machine are
 * free. Oncyber's cloud runs them for credits, and the AI reviewer costs
 * credits wherever the play test ran. Docs: docs/games/playtest.md.
 *
 * The prices are set from what a run costs Oncyber (a cloud browser by the
 * minute, the model by the picture) with room for a margin; change them
 * here only, the site quotes from this file.
 */
export const PRICES = {
    /** Starting a cloud run: the queue, the browser's start, storage. */
    cloudRun: 3,
    /** One screen, one started minute of a cloud browser. */
    cloudMinute: 2,
    /** The AI reviewer, per request. */
    review: 3,
    /** The AI reviewer, per screenshot it looks at. */
    reviewShot: 2,
} as const;

/** The most screenshots one review looks at. */
export const MAX_REVIEW_SHOTS = 8;

export interface QuoteInput {
    cloud: boolean;
    /** Screens: 1 or 2. */
    profiles: number;
    /** Seconds of play per screen, loading included. */
    seconds: number;
    /** Screenshots for the AI reviewer; 0 for no review. */
    reviewShots: number;
}

export interface Quote {
    credits: number;
    cloud: number;
    review: number;
    minutes: number;
    shots: number;
}

export function quote(input: QuoteInput): Quote {
    const profiles = Math.max(1, Math.min(2, Math.floor(input.profiles) || 1));
    const minutes = input.cloud
        ? Math.max(1, Math.ceil(Math.max(0, input.seconds) / 60)) * profiles
        : 0;
    const cloud = input.cloud
        ? PRICES.cloudRun + minutes * PRICES.cloudMinute
        : 0;
    const shots = Math.max(
        0,
        Math.min(MAX_REVIEW_SHOTS, Math.floor(input.reviewShots) || 0)
    );
    const review = shots ? PRICES.review + shots * PRICES.reviewShot : 0;
    return { credits: cloud + review, cloud, review, minutes, shots };
}
