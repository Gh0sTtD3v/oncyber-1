import { creditInks, creditsToDraw, shapeFeed } from "./exchangeFeed";

const market = {
    market: {
        collections: {
            credits: {
                floor: 0.00289,
                listed: 3909,
                stats: {
                    total: { num_owners: 10221, sales: 132795, volume: 3197.5 },
                },
                rows: [
                    {
                        id: 2,
                        amount: 0.004,
                        eth: 0.004,
                        rating: 400,
                        end: 1800000000,
                    },
                    {
                        id: 1,
                        amount: 0.0033,
                        eth: 0.0033,
                        rating: 580.4,
                        end: 1800000000,
                    },
                    { id: "bad", eth: 1, rating: 1 },
                ],
                events: [
                    { id: 85113, time: 1796041763, amount: 0.0026 },
                    { id: 9, time: 1796040000, amount: 0.003 },
                ],
            },
            statements: {
                floor: 0.3197,
                listed: 21,
                rows: [{ id: 554, eth: 0.75, rating: 50000.8 }],
            },
        },
        bars: {
            listings: [{ id: 712, eth: 0.0072 }],
            events: [{ id: 1158, time: 1796028335, amount: 0.0072 }],
        },
    },
};
const chain = {
    poolPrice: { ethPerBalance: 0.0000055, block: "26528445" },
    ethUSD: 1644.6,
    supply: {
        block: "26528368",
        checkedAt: 1796046030143,
        parts: [
            { key: "credits", percent: 56.82 },
            { key: "statements", percent: 8.71 },
            { key: "balance", percent: 34.47 },
        ],
        creditCount: 73514,
        creditBurnCount: 48640,
        statementCount: 125,
        lockedStatementCount: 448,
        balanceReleased: "185291414478",
        barsMinted: 3034,
    },
    activity: {
        rows: [
            {
                type: "BUY",
                kind: "balance",
                time: 1796042639000,
                quantity: "1082.17",
                amount: "0.006",
            },
        ],
    },
};

describe("exchange feed", () => {
    it("shapes the exchange's files into what the screens draw", () => {
        const feed = shapeFeed(market, chain, {
            holders: { count: 39123, top10: 0.28 },
        });
        expect(feed.credits.listings.map((r) => r.id)).toEqual([1, 2]);
        expect(feed.credits.listings[0].perPoint).toBeCloseTo(0.0033 / 580.4);
        expect(feed.credits.lastSale).toBe(0.0026);
        expect(feed.supply.balanceReleased).toBeCloseTo(18529141.4478);
        expect(feed.supply.released).toBe(34.47);
        expect(feed.holders.count).toBe(39123);
        expect(feed.bars.floor).toBe(0.0072);
        expect(feed.activity[0]).toMatchObject({
            type: "Buy",
            label: "1,082 $BALANCE",
        });
        expect(feed.activity.map((a) => a.kind)).toEqual([
            "balance",
            "credits",
            "credits",
            "bars",
        ]);
        expect(creditsToDraw(feed)).toEqual([1, 2, 85113, 9]);
    });

    it("keeps going when a file is missing or strange", () => {
        const feed = shapeFeed(null, "x", undefined);
        expect(feed.credits.listings).toEqual([]);
        expect(feed.activity).toEqual([]);
    });

    it("reads a Credit's inks and nothing else", () => {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" shape-rendering="crispEdges"><rect width="320" height="320" fill="#ffffff"/>' +
            '<rect x="080" y="080" width="160" height="160" fill="#ffffff"/>' +
            '<rect x="100" y="080" width="020" height="020" fill="#0F0008"/>' +
            '<rect x="220" y="220" width="020" height="020" fill="#ffd100"/></svg>';
        const inks = creditInks(svg);
        expect(inks).toHaveLength(384);
        expect(inks.slice(6, 12)).toBe("0f0008");
        expect(inks.slice(63 * 6)).toBe("ffd100");
        expect(creditInks("<svg viewBox='0 0 10 10'/>")).toBeNull();
        expect(
            creditInks('<svg viewBox="0 0 320 320"><script/></svg>')
        ).toBeNull();
    });
});
