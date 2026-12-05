// @ts-check

import { IS_ABORT_ERROR } from "./abort.js";

/**
 * Loads a piece of a world that the world can open without: a custom
 * background, environment map or ground texture. Tries each link in order
 * and resolves null when none loads, so one dead link (old uploads on a
 * host that is gone) leaves that piece plain instead of failing the whole
 * world with "This world didn't load" or "The connection dropped".
 *
 * A cancelled load still throws, so leaving a world stops it as before.
 *
 * @template T
 * @param { (url: string) => Promise<T> } load
 * @param { Array<string | null | undefined> } urls
 * @param { string } [label] what is loading, for the console
 * @returns { Promise<T | null> }
 */
export async function loadOptionalMedia(load, urls, label = "media") {
    const tried = new Set();

    for (const url of urls) {
        if (!url || tried.has(url)) continue;

        tried.add(url);

        try {
            return await load(url);
        } catch (err) {
            if (IS_ABORT_ERROR(err)) throw err;

            console.warn(`[world] ${label} did not load, skipping`, url, err);
        }
    }

    return null;
}
