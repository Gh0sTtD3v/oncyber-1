import { resize } from "@utils/urlUtils";
import { usableMediaUrl } from "@utils/media/recovery";

export interface RecoveryIdentity {
    chain: string;
    contract: string;
    token: string;
}

/** Lookups running at once. The recovery route itself refuses past 8. */
const CONCURRENCY = 3;

const answers = new Map<string, Promise<string>>();
const waiting: (() => void)[] = [];
let running = 0;

async function slot<T>(work: () => Promise<T>): Promise<T> {
    if (running >= CONCURRENCY)
        await new Promise<void>((resolve) => waiting.push(resolve));
    running += 1;
    try {
        return await work();
    } finally {
        running -= 1;
        waiting.shift()?.();
    }
}

/**
 * A live thumbnail for an NFT whose saved image URLs all point at dead hosts,
 * looked up once per page through /api/artwork-media (cached by the CDN for a
 * day). Resolves to "" when there is none.
 */
export function recoverThumbnail(
    identity: RecoveryIdentity,
    width = 256,
    fetcher: (url: string) => Promise<Response> = (url) => fetch(url)
): Promise<string> {
    const query = new URLSearchParams({
        chain: identity.chain,
        contract: identity.contract,
        token: identity.token,
    }).toString();
    let answer = answers.get(query);
    if (!answer) {
        answer = slot(async () => {
            try {
                const response = await fetcher(`/api/artwork-media?${query}`);
                if (!response.ok) return "";
                const media = await response.json();
                const url = usableMediaUrl(media?.image);
                return url ? resize(url, width) : "";
            } catch {
                return "";
            }
        });
        answers.set(query, answer);
        // A failed lookup may work on the next visit.
        void answer.then((url) => {
            if (!url) answers.delete(query);
        });
    }
    return answer;
}
