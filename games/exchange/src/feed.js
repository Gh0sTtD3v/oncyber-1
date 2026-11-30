// The exchange's live data, as the site serves it (/api/exchange/feed,
// frontend/features/exchange/exchangeFeed.ts). In the site, the page reads
// it every 30 seconds and passes it on (game.json `page.data`): `push`.
// Standalone, `?feed=<url>` reads a running site's route itself. Until
// either arrives, a made-up sample keeps the hall drawn, and the screens
// say it is a sample.

const EVERY = 30;

export function createFeed({ url, onFeed, sample }) {
    let wait = 0,
        busy = false,
        failures = 0,
        live = false,
        stopped = false;
    async function read() {
        busy = true;
        try {
            const response = await fetch(url, { cache: "no-store" });
            if (!response.ok) throw new Error(`feed ${response.status}`);
            const feed = await response.json();
            if (feed?.version !== 1) throw new Error("feed version");
            failures = 0;
            live = true;
            if (!stopped) onFeed(feed, true);
        } catch (error) {
            failures++;
            console.warn("[exchange] feed", error?.message ?? error);
            if (!live && !stopped && sample) onFeed(sample(), false);
        } finally {
            busy = false;
        }
    }
    return {
        get live() {
            return live;
        },
        start: () => (url ? read() : Promise.resolve()),
        /** A feed the page passed on. */
        push(feed) {
            if (feed?.version !== 1 || stopped) return;
            live = true;
            onFeed(feed, true);
        },
        /** Nothing live yet: draw the sample. */
        fallback() {
            if (!live && !stopped && sample) onFeed(sample(), false);
        },
        update(seconds) {
            if (!url) return;
            wait += seconds;
            const every = failures
                ? Math.min(120, EVERY * 2 ** failures)
                : EVERY;
            if (!busy && wait >= every) {
                wait = 0;
                void read();
            }
        },
        dispose() {
            stopped = true;
        },
    };
}

/** A made-up market with the exchange's shape, for working offline. */
export function sampleFeed(now = Date.now()) {
    let seed = 8;
    const random = () =>
        ((seed = (seed * 16807) % 2147483647) % 100000) / 100000;
    const inks = ["00b5e2", "e4007c", "ffd100", "e40000", "111111", "0f0008"];
    const art = {};
    const listings = [];
    for (let i = 0; i < 60; i++) {
        const id = 1000 + Math.floor(random() * 120000);
        const rating = 300 + random() * 500;
        const eth = 0.0029 + random() * 0.003;
        listings.push({
            id,
            eth,
            rating,
            perPoint: eth / rating,
            end: Math.round(now / 1000 + random() * 90 * 86400),
            palette: "",
        });
        let cells = "";
        const two = [inks[i % 6], inks[(i * 3 + 1) % 6]];
        for (let c = 0; c < 64; c++)
            cells += random() < 0.15 ? "ffffff" : two[random() < 0.5 ? 0 : 1];
        art[id] = cells;
    }
    listings.sort((a, b) => a.perPoint - b.perPoint);
    const activity = [];
    for (let i = 0; i < 30; i++) {
        const kind = ["balance", "credits", "credits", "bars"][i % 4];
        activity.push({
            time: now - i * 23 * 60_000,
            type: kind === "balance" ? (i % 3 ? "Buy" : "Sell") : "Sale",
            kind,
            label:
                kind === "balance"
                    ? `${Math.round(500 + random() * 90000).toLocaleString(
                          "en-US"
                      )} $BALANCE`
                    : kind === "bars"
                    ? `Bar #${Math.round(random() * 3000)}`
                    : `Credit #${listings[i].id}`,
            eth:
                kind === "balance" ? random() * 0.6 : 0.0026 + random() * 0.002,
        });
    }
    return {
        version: 1,
        sample: true,
        at: now,
        block: "26528445",
        ethUSD: 1648,
        balanceEth: 0.00000553,
        supply: {
            credits: 56.8,
            statements: 8.7,
            released: 34.5,
            balanceReleased: 18529141,
            balanceMax: 53750000,
            creditsLeft: 73514,
            creditsBurned: 48640,
            statementsKept: 125,
            statementsWithdrawn: 448,
            barsMinted: 3034,
        },
        holders: { count: 39123, top10: 0.281 },
        credits: {
            floor: 0.00289,
            listed: 3909,
            lastSale: 0.0026,
            owners: 10221,
            sales: 132795,
            volume: 3197.6,
            listings,
        },
        statements: {
            floor: 0.3197,
            listed: 21,
            listings: Array.from({ length: 21 }, (_, i) => ({
                id: 500 + i * 7,
                eth: 0.3197 + i * 0.04,
                rating: 40000 + i * 900,
            })),
        },
        bars: {
            floor: 0.0072,
            listed: 81,
            listings: Array.from({ length: 30 }, (_, i) => ({
                id: 700 + i * 13,
                eth: 0.0072 + i * 0.0004,
            })),
        },
        activity,
        art,
    };
}
