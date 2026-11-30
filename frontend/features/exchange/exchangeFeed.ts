/**
 * The exchange world's live data (games/exchange): Jack Butcher's exchange
 * at jack.art/exchange publishes its market as public JSON, read by the
 * site and boiled down here to what the hall's screens draw. Pure: the
 * route (pages/api/exchange/feed.ts) fetches, this shapes.
 *
 * The exchange's own page refuses to be framed and its JSON carries no
 * CORS header, so the world cannot read it directly: the site reads it,
 * once for everyone, and serves this smaller copy.
 */

export const EXCHANGE_ORIGIN = "https://jack.art";
export const EXCHANGE_SOURCES = {
    market: "/exchange/ledger-data.json?scope=market&cache=2",
    chain: "/exchange/ledger-chain.json?cache=2",
    holders: "/exchange/holders.json",
} as const;
/** A Credit's picture: an 8 by 8 grid of inks. */
export const creditArtPath = (id: number) => `/exchange/credit/${id}.svg`;

/** The most rows of each list the screens show. */
const LISTINGS = 60;
const ACTIVITY = 40;

export interface CreditListing {
    id: number;
    eth: number;
    rating: number;
    /** Price per rating point, in ETH. */
    perPoint: number;
    /** Ends, unix seconds. */
    end: number;
    palette: string;
}

export interface ExchangeFeed {
    version: 1;
    /** When the exchange last read the chain, ms. */
    at: number;
    block: string;
    ethUSD: number;
    /** ETH for one Balance, in the pool. */
    balanceEth: number;
    supply: {
        /** Where the Balance is, in percent. */
        credits: number;
        statements: number;
        released: number;
        /** Balance released so far, and the most there can be. */
        balanceReleased: number;
        balanceMax: number;
        creditsLeft: number;
        creditsBurned: number;
        statementsKept: number;
        statementsWithdrawn: number;
        barsMinted: number;
    };
    holders: { count: number; top10: number };
    credits: {
        floor: number;
        listed: number;
        lastSale: number | null;
        owners: number;
        sales: number;
        volume: number;
        listings: CreditListing[];
    };
    statements: {
        floor: number;
        listed: number;
        listings: { id: number; eth: number; rating: number }[];
    };
    bars: {
        floor: number | null;
        listed: number;
        listings: { id: number; eth: number }[];
    };
    activity: {
        time: number;
        type: string;
        kind: string;
        label: string;
        eth: number | null;
    }[];
    /** Credit id -> 64 inks, row by row, as 384 hex digits ("" for blank). */
    art: Record<string, string>;
}

const num = (value: unknown): number | null => {
    const n = typeof value === "string" ? Number(value) : value;
    return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const obj = (value: unknown): Record<string, any> =>
    value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, any>)
        : {};
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** Balance's token has 4 decimals in the supply's units. */
const BALANCE_UNITS = 1e4;

/** Shape the exchange's three files into the feed (without art). */
export function shapeFeed(
    marketFile: unknown,
    chainFile: unknown,
    holdersFile: unknown
): Omit<ExchangeFeed, "art"> {
    const market = obj(obj(marketFile).market);
    const credits = obj(obj(market.collections).credits);
    const statements = obj(obj(market.collections).statements);
    const bars = obj(market.bars);
    const chain = obj(chainFile);
    const supply = obj(chain.supply);
    const holders = obj(obj(holdersFile).holders);
    const parts: Record<string, number> = {};
    for (const part of list(supply.parts))
        if (typeof part?.key === "string")
            parts[part.key] = num(part.percent) ?? 0;
    const balanceEth = num(obj(chain.poolPrice).ethPerBalance) ?? 0;

    const creditRows: CreditListing[] = list(credits.rows)
        .map((row) => {
            const eth = num(row?.eth);
            const rating = num(row?.rating);
            const id = num(row?.id);
            if (eth === null || !rating || id === null) return null;
            return {
                id,
                eth,
                rating,
                perPoint: eth / rating,
                end: num(row.end) ?? 0,
                palette: typeof row.palette === "string" ? row.palette : "",
            };
        })
        .filter(Boolean)
        .sort((a, b) => a.perPoint - b.perPoint)
        .slice(0, LISTINGS);
    const creditEvents = list(credits.events);
    const stats = obj(obj(credits.stats).total);

    const statementRows = list(statements.rows)
        .map((row) => ({
            id: num(row?.id),
            eth: num(row?.eth),
            rating: num(row?.rating) ?? 0,
        }))
        .filter((row) => row.id !== null && row.eth !== null)
        .sort((a, b) => a.eth - b.eth)
        .slice(0, LISTINGS) as { id: number; eth: number; rating: number }[];

    const barRows = list(bars.listings)
        .map((row) => ({ id: num(row?.id), eth: num(row?.eth) }))
        .filter((row) => row.id !== null && row.eth !== null)
        .sort((a, b) => a.eth - b.eth)
        .slice(0, LISTINGS) as { id: number; eth: number }[];

    // One feed of activity: Balance trades from the chain, Credit and Bar
    // sales from the market, newest first.
    const activity: ExchangeFeed["activity"] = [];
    for (const row of list(obj(chain.activity).rows)) {
        const time = num(row?.time);
        if (time === null) continue;
        const quantity = num(row.quantity);
        const type = String(row.type ?? "").toUpperCase();
        activity.push({
            time,
            type: type === "BUY" ? "Buy" : type === "SELL" ? "Sell" : "Trade",
            kind: String(row.kind ?? "balance"),
            label:
                row.kind === "balance" && quantity !== null
                    ? `${formatCount(quantity)} $BALANCE`
                    : String(row.kind ?? ""),
            eth: num(row.amount),
        });
    }
    for (const row of creditEvents) {
        const time = num(row?.time);
        const id = num(row?.id);
        if (time === null || id === null) continue;
        activity.push({
            time: time * 1000,
            type: "Sale",
            kind: "credits",
            label: `Credit #${id}`,
            eth: num(row.amount),
        });
    }
    for (const row of list(bars.events)) {
        const time = num(row?.time);
        const id = num(row?.id);
        if (time === null || id === null) continue;
        activity.push({
            time: time * 1000,
            type: "Sale",
            kind: "bars",
            label: `Bar #${id}`,
            eth: num(row.amount),
        });
    }
    activity.sort((a, b) => b.time - a.time);

    const lastSale = creditEvents
        .map((e) => ({ time: num(e?.time) ?? 0, amount: num(e?.amount) }))
        .sort((a, b) => b.time - a.time)[0];

    return {
        version: 1,
        at: num(supply.checkedAt) ?? Date.now(),
        block: String(supply.block ?? obj(chain.poolPrice).block ?? ""),
        ethUSD: num(chain.ethUSD) ?? 0,
        balanceEth,
        supply: {
            credits: parts.credits ?? 0,
            statements: parts.statements ?? 0,
            released: parts.balance ?? 0,
            balanceReleased: (num(supply.balanceReleased) ?? 0) / BALANCE_UNITS,
            balanceMax: 53_750_000,
            creditsLeft: num(supply.creditCount) ?? 0,
            creditsBurned: num(supply.creditBurnCount) ?? 0,
            statementsKept: num(supply.statementCount) ?? 0,
            statementsWithdrawn: num(supply.lockedStatementCount) ?? 0,
            barsMinted: num(supply.barsMinted) ?? 0,
        },
        holders: {
            count: num(holders.count) ?? 0,
            top10: num(holders.top10) ?? 0,
        },
        credits: {
            floor: num(credits.floor) ?? 0,
            listed: num(credits.listed) ?? creditRows.length,
            lastSale: lastSale?.amount ?? null,
            owners: num(stats.num_owners) ?? 0,
            sales: num(stats.sales) ?? 0,
            volume: num(stats.volume) ?? 0,
            listings: creditRows,
        },
        statements: {
            floor: num(statements.floor) ?? statementRows[0]?.eth ?? 0,
            listed: num(statements.listed) ?? statementRows.length,
            listings: statementRows,
        },
        bars: {
            floor: barRows[0]?.eth ?? null,
            listed: list(bars.listings).length,
            listings: barRows,
        },
        activity: activity.slice(0, ACTIVITY),
    };
}

/** The Credits whose pictures the screens need: the cheapest listed and the latest sold. */
export function creditsToDraw(feed: Omit<ExchangeFeed, "art">): number[] {
    const ids = new Set<number>();
    for (const row of feed.credits.listings.slice(0, 48)) ids.add(row.id);
    for (const row of feed.activity)
        if (row.kind === "credits") {
            const id = Number(row.label.replace(/^Credit #/, ""));
            if (Number.isInteger(id)) ids.add(id);
        }
    return [...ids].slice(0, 64);
}

const RECT =
    /<rect\s+x="(\d{1,4})"\s+y="(\d{1,4})"\s+width="0*20"\s+height="0*20"\s+fill="#([0-9a-fA-F]{6})"\s*\/>/g;

/**
 * A Credit's SVG as 64 inks: its 20-unit cells inside the 160-unit square
 * at (80, 80) of a 320 viewBox. A cell it leaves out is blank (white).
 * Null when it doesn't look like a Credit.
 */
export function creditInks(svg: string): string | null {
    if (typeof svg !== "string" || svg.length > 64_000) return null;
    if (!svg.includes('viewBox="0 0 320 320"')) return null;
    const cells = new Array(64).fill("ffffff");
    let found = 0;
    for (const match of svg.matchAll(RECT)) {
        const x = (Number(match[1]) - 80) / 20;
        const y = (Number(match[2]) - 80) / 20;
        if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
        if (x < 0 || x > 7 || y < 0 || y > 7) continue;
        cells[y * 8 + x] = match[3].toLowerCase();
        found++;
    }
    return found ? cells.join("") : null;
}

export function formatCount(value: number) {
    return value >= 100
        ? Math.round(value).toLocaleString("en-US")
        : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}
