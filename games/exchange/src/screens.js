// What each screen in the hall shows, drawn from the exchange's live data
// (`feed`, from the site's /api/exchange/feed) and the hall's shared state
// (`ui`, shared.js). The layout follows the exchange's own terminal at
// jack.art/exchange: the same names, the same numbers, one name per thing.
// `act` changes the shared state; `link` asks the page to open the
// exchange, OpenSea or Uniswap for the visitor.
// tokens-ok-file: drawn on canvases in 3D, in the exchange's colours.
import { INK, count, eth, pct, span, usd } from "./ui.js";
import { PAY, STATEMENT, priceStatement } from "./shared.js";

export const EXCHANGE_URL = "https://jack.art/exchange/";
const UNISWAP =
    "https://app.uniswap.org/swap?chain=ethereum&inputCurrency=ETH&outputCurrency=0x3620540c994433D7B4a628C46d2ED5F92572eA07";
const ASSEMBLE = "https://jack.art/credits/assemble";

const MARKETS = [
    ["credits", "Credits"],
    ["statements", "Statements"],
    ["pool", "$BALANCE"],
    ["bars", "Bars"],
];

/** The page around every screen, with a header. */
function page(g, W, H, number, title, sub) {
    g.fill(INK.page, 0, 0, W, H);
    g.mark(40, 34, 30);
    g.text(number, 88, 60, { size: 26, weight: 500, color: INK.muted });
    const w = g.text(title, 88 + g.width(number, 26, 500) + 14, 60, {
        size: 32,
        weight: 500,
    });
    if (sub)
        g.text(sub, 88 + g.width(number, 26, 500) + 14 + w + 18, 60, {
            size: 22,
            color: INK.muted,
        });
}

function waiting(g, W, H, feed) {
    if (feed) return false;
    g.text("Reading the exchange…", W / 2, H / 2, {
        size: 36,
        align: "center",
        color: INK.muted,
    });
    return true;
}

/** Who changed the shared screens last, at the foot of a screen. */
function note(g, ui, x, y, size = 20) {
    if (!ui.note) return;
    g.fill(INK.yellow, x, y - size * 0.7, size * 0.6, size * 0.6, 3);
    g.text(`${ui.by ? `${ui.by} ` : ""}${ui.note}`, x + size, y, {
        size,
        color: INK.muted,
        max: 900,
    });
}

// ------------------------------------------------------------ the board

export function drawBoard(g, { feed, ui, now, act }, W, H) {
    g.fill(INK.page, 0, 0, W, H);
    // Top bar.
    g.mark(48, 36, 44);
    g.text("Exchange", 110, 74, { size: 46, weight: 500 });
    g.text("Credits, Statements and $BALANCE on one floor", 330, 72, {
        size: 28,
        color: INK.muted,
    });
    const clock = new Date(now).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
    });
    g.text(clock, W - 48, 74, {
        size: 40,
        weight: 500,
        align: "right",
        mono: true,
    });
    if (feed) {
        const live = `Live  block ${count(Number(feed.block))}`;
        const lw = g.width(live, 28);
        const at = W - 48 - g.width(clock, 40, 500, true) - 40 - lw;
        g.fill(INK.up, at - 26, 54, 14, 14, 7);
        g.text(live, at, 72, { size: 28, color: INK.muted });
        g.text(`ETH ${usd(feed.ethUSD)}`, at - 60, 72, {
            size: 28,
            align: "right",
        });
    }
    if (waiting(g, W, H, feed)) return;

    // The four markets.
    const tiles = [
        [
            "credits",
            "Credits",
            "Pieces",
            `${eth(feed.credits.floor)} ETH`,
            `Floor · ${count(feed.credits.listed)} listed`,
        ],
        [
            "statements",
            "Statements",
            "Pages",
            `${eth(feed.statements.floor)} ETH`,
            `Floor · ${count(feed.statements.listed)} listed`,
        ],
        [
            "pool",
            "$BALANCE",
            "Pool",
            `${eth(feed.balanceEth)} ETH`,
            `${usd(feed.balanceEth * feed.ethUSD * 1000)} per 1,000`,
        ],
        [
            "bars",
            "Bars",
            "Objects",
            feed.bars.floor ? `${eth(feed.bars.floor)} ETH` : "–",
            `Floor · ${count(feed.bars.listed)} listed`,
        ],
    ];
    const tw = (W - 96 - 3 * 24) / 4;
    tiles.forEach(([id, name, sub, price, foot], i) => {
        const x = 48 + i * (tw + 24),
            y = 120;
        g.card(x, y, tw, 240);
        if (ui.tab === id) g.stroke(INK.text, x, y, tw, 240, 22, 4);
        g.text(name, x + 32, y + 62, { size: 40, weight: 500 });
        g.text(sub, x + 32, y + 100, { size: 26, color: INK.muted });
        g.text(price, x + 32, y + 176, { size: 58, weight: 500 });
        g.text(foot, x + 32, y + 216, { size: 26, color: INK.muted });
        g.region(x, y, tw, 240, () =>
            act({ tab: id, page: 0 }, `showed ${name}`)
        );
    });

    // Art or money: the three forms, with today's numbers.
    const y = 390,
        h = 220;
    const lw = W * 0.56;
    g.card(48, y, lw, h);
    g.text("Art or money?", 80, y + 66, { size: 44, weight: 500 });
    const s = feed.supply;
    const forms = [
        [
            "Credits",
            `${count(s.creditsLeft)} left`,
            "An artwork made from an $8 payment",
        ],
        [
            "Statements",
            `${count(s.statementsKept)} kept · ${count(
                s.statementsWithdrawn
            )} locked`,
            "Eighty Credits make one page",
        ],
        [
            "Balance",
            `${count(s.balanceReleased)} released`,
            "Lock a Statement and it releases Balance",
        ],
    ];
    const fw = (lw - 64) / 3;
    forms.forEach(([name, value, line], i) => {
        const x = 80 + i * fw;
        g.text(`0${i + 1}`, x, y + 118, {
            size: 22,
            color: INK.muted,
            mono: true,
        });
        g.text(name, x + 44, y + 118, { size: 30, weight: 500 });
        g.text(value, x, y + 160, { size: 26 });
        g.text(line, x, y + 194, { size: 21, color: INK.muted, max: fw - 24 });
        if (i < 2)
            g.text("→", x + fw - 40, y + 118, { size: 30, color: INK.muted });
    });

    // Where the Balance is.
    const rx = 48 + lw + 24,
        rw = W - rx - 48;
    g.card(rx, y, rw, h);
    g.text("Where the Balance is", rx + 32, y + 62, { size: 34, weight: 500 });
    g.text(`${count(feed.holders.count)} holders`, rx + rw - 32, y + 62, {
        size: 26,
        color: INK.muted,
        align: "right",
    });
    const parts = [
        [INK.cyan, "In Credits", s.credits],
        [INK.magenta, "In Statements", s.statements],
        [INK.yellow, "Released as Balance", s.released],
    ];
    const total = parts.reduce((a, p) => a + p[2], 0) || 1;
    let bx = rx + 32;
    const bw = rw - 64;
    for (const [color, , value] of parts) {
        const w = (bw * value) / total;
        g.fill(color, bx, y + 88, Math.max(0, w - 6), 26, 6);
        bx += w;
    }
    parts.forEach(([color, label, value], i) => {
        const x = rx + 32 + i * (bw / 3);
        g.fill(color, x, y + 148, 18, 18, 9);
        g.text(label, x + 28, y + 165, { size: 23, color: INK.muted });
        g.text(pct(value), x, y + 200, { size: 28, weight: 500 });
    });
}

// ------------------------------------------------------- the listings

const ROWS = 10;

export function drawListings(g, { feed, ui, now, act }, W, H) {
    page(g, W, H, "01", "Markets", "Listed now, cheapest per point first");
    if (waiting(g, W, H, feed)) return;
    g.tabs(MARKETS, ui.tab, 40, 96, 56, (id) => {
        const name = MARKETS.find((m) => m[0] === id)[1];
        act({ tab: id, page: 0 }, `showed ${name}`);
    });
    const x = 40,
        y = 170,
        w = W - 80,
        h = H - y - 40;
    g.card(x, y, w, h);
    const rows = rowsFor(feed, ui.tab);
    const pages = Math.max(1, Math.ceil(rows.length / ROWS));
    const pageNumber = Math.min(ui.page, pages - 1);
    const shown = rows.slice(pageNumber * ROWS, pageNumber * ROWS + ROWS);
    const columns = columnsFor(ui.tab, w);
    const rh = (h - 150) / ROWS;
    columns.forEach((c) =>
        g.text(c.label, x + c.at, y + 52, {
            size: 22,
            color: INK.muted,
            align: c.align || "left",
        })
    );
    shown.forEach((row, i) => {
        const ry = y + 72 + i * rh;
        const picked = ui.tab === "credits" && ui.selected === row.id;
        if (picked) g.fill(INK.page, x + 12, ry, w - 24, rh - 4, 12);
        columns.forEach((c) => {
            if (c.draw)
                return c.draw(g, row, x + c.at, ry, rh, { feed, ui, act });
            g.text(c.value(row, feed, now), x + c.at, ry + rh / 2 + 9, {
                size: 26,
                align: c.align || "left",
                mono: c.mono,
                weight: c.bold ? 500 : 400,
            });
        });
        if (ui.tab === "credits")
            g.region(x, ry, w - 130, rh, () =>
                act({ selected: row.id }, `picked Credit #${row.id}`)
            );
    });
    if (!shown.length)
        g.text("Nothing listed right now", x + w / 2, y + h / 2, {
            size: 28,
            color: INK.muted,
            align: "center",
        });
    // Pages.
    const foot = y + h - 34;
    g.text(`Page ${pageNumber + 1} of ${pages}`, x + 32, foot + 8, {
        size: 22,
        color: INK.muted,
    });
    g.button("Previous", x + w - 330, foot - 26, 150, 50, () =>
        act({ page: Math.max(0, pageNumber - 1) }, "turned the page")
    );
    g.button("Next", x + w - 166, foot - 26, 134, 50, () =>
        act({ page: Math.min(pages - 1, pageNumber + 1) }, "turned the page")
    );
    note(g, ui, x + 360, foot + 8);
}

function rowsFor(feed, tab) {
    if (tab === "credits") return feed.credits.listings;
    if (tab === "statements") return feed.statements.listings;
    if (tab === "bars") return feed.bars.listings;
    return feed.activity.filter((a) => a.kind === "balance");
}

function columnsFor(tab, w) {
    if (tab === "credits")
        return [
            {
                label: "Credit",
                at: 32,
                draw(g, row, x, y, h, { feed }) {
                    g.credit(feed.art[row.id], x, y + 4, h - 8, {
                        frame: true,
                    });
                    g.text(`#${row.id}`, x + h + 8, y + h / 2 + 9, {
                        size: 26,
                        weight: 500,
                    });
                },
            },
            {
                label: "Rating",
                at: w * 0.3,
                value: (r) => r.rating.toFixed(1),
                align: "right",
            },
            {
                label: "Price ETH",
                at: w * 0.44,
                value: (r) => eth(r.eth, 5),
                align: "right",
            },
            {
                label: "Per point",
                at: w * 0.6,
                value: (r) => eth(r.perPoint, 8),
                align: "right",
                bold: true,
            },
            {
                label: "vs Balance",
                at: w * 0.73,
                value: (r, feed) =>
                    feed.balanceEth
                        ? `${(r.perPoint / feed.balanceEth).toFixed(2)}×`
                        : "–",
                align: "right",
            },
            {
                label: "Ends",
                at: w * 0.83,
                value: (r, feed, now) =>
                    r.end ? span(r.end * 1000 - now) : "–",
                align: "right",
            },
            {
                label: "",
                at: w - 100,
                draw(g, row, x, y, h, { ui, act }) {
                    const inside = ui.basket.includes(row.id);
                    const full = !inside && ui.basket.length >= STATEMENT;
                    g.button(
                        inside ? "✓" : "+",
                        x,
                        y + (h - 48) / 2,
                        64,
                        48,
                        full
                            ? null
                            : () =>
                                  act(
                                      {
                                          basket: inside
                                              ? ui.basket.filter(
                                                    (id) => id !== row.id
                                                )
                                              : [...ui.basket, row.id],
                                      },
                                      inside
                                          ? `took Credit #${row.id} out`
                                          : `added Credit #${row.id}`
                                  ),
                        { dark: inside, size: 28 }
                    );
                },
            },
        ];
    if (tab === "statements")
        return [
            {
                label: "Statement",
                at: 32,
                value: (r) => `#${r.id}`,
                bold: true,
            },
            {
                label: "Rating",
                at: w * 0.4,
                value: (r) => count(r.rating),
                align: "right",
            },
            {
                label: "Price ETH",
                at: w * 0.6,
                value: (r) => eth(r.eth, 4),
                align: "right",
                bold: true,
            },
            {
                label: "vs Balance",
                at: w * 0.8,
                value: (r, feed) =>
                    feed.balanceEth && r.rating
                        ? `${(r.eth / (r.rating * feed.balanceEth)).toFixed(
                              2
                          )}×`
                        : "–",
                align: "right",
            },
        ];
    if (tab === "bars")
        return [
            {
                label: "Bar",
                at: 32,
                value: (r) => `#${count(r.id)}`,
                bold: true,
            },
            {
                label: "Holds",
                at: w * 0.4,
                value: (r) => `${count(r.id)} BALANCE`,
                align: "right",
            },
            {
                label: "Price ETH",
                at: w * 0.62,
                value: (r) => eth(r.eth, 5),
                align: "right",
                bold: true,
            },
            {
                label: "vs inside",
                at: w * 0.82,
                value: (r, feed) =>
                    feed.balanceEth
                        ? `${(r.eth / (r.id * feed.balanceEth)).toFixed(2)}×`
                        : "–",
                align: "right",
            },
        ];
    return [
        {
            label: "When",
            at: 32,
            value: (r, f, now) => `${span(now - r.time)} ago`,
        },
        {
            label: "",
            at: w * 0.2,
            draw(g, r, x, y, h) {
                g.text(r.type, x, y + h / 2 + 9, {
                    size: 26,
                    weight: 500,
                    color:
                        r.type === "Buy"
                            ? INK.up
                            : r.type === "Sell"
                            ? INK.down
                            : INK.text,
                });
            },
        },
        { label: "Amount", at: w * 0.35, value: (r) => r.label },
        {
            label: "ETH",
            at: w * 0.85,
            value: (r) => eth(r.eth),
            align: "right",
            bold: true,
        },
    ];
}

// ------------------------------------------------------- buy $BALANCE

export function drawBalance(g, { feed, ui, act, link }, W, H) {
    page(g, W, H, "03", "Balance", "Money that draws each wallet as art");
    if (waiting(g, W, H, feed)) return;
    const perEth = feed.balanceEth ? 1 / feed.balanceEth : 0;
    const x = 40,
        y = 110,
        w = W * 0.48,
        h = H - y - 40;
    g.card(x, y, w, h);
    g.text("Buy $BALANCE", x + 32, y + 62, { size: 34, weight: 500 });
    g.text(`1 ETH = ${count(perEth)} Balance`, x + w - 32, y + 62, {
        size: 22,
        color: INK.muted,
        align: "right",
    });
    g.fill(INK.page, x + 32, y + 96, w - 64, 96, 18);
    g.text("You pay", x + 60, y + 154, { size: 24, color: INK.muted });
    g.text(`${ui.pay} ETH`, x + w - 60, y + 160, {
        size: 44,
        weight: 500,
        align: "right",
    });
    g.fill(INK.page, x + 32, y + 204, w - 64, 96, 18);
    g.text("You get about", x + 60, y + 262, { size: 24, color: INK.muted });
    const amount = ui.pay * perEth;
    g.text(`${count(amount)} Balance`, x + w - 60, y + 268, {
        size: 44,
        weight: 500,
        align: "right",
    });
    const bw = (w - 64 - 3 * 12) / 4;
    PAY.forEach((value, i) =>
        g.button(
            String(value),
            x + 32 + i * (bw + 12),
            y + 322,
            bw,
            54,
            () => act({ pay: value }, `set ${value} ETH`),
            { active: ui.pay === value }
        )
    );
    g.button(
        "Swap on Uniswap ↗",
        x + 32,
        y + 396,
        w - 64,
        70,
        () => link(UNISWAP, "Uniswap"),
        { dark: true, size: 28 }
    );
    g.text(
        `About ${usd(
            ui.pay * feed.ethUSD
        )}. An estimate, before the fee and price impact.`,
        x + 32,
        y + 506,
        {
            size: 21,
            color: INK.muted,
            max: w - 64,
        }
    );
    g.text("The swap happens on Uniswap, in your wallet.", x + 32, y + 536, {
        size: 21,
        color: INK.muted,
    });
    note(g, ui, x + 32, y + h - 30);

    // Your wallet becomes the artwork: the amount in pixel numerals,
    // underlined in its inks.
    const ax = x + w + 24,
        aw = W - ax - 40;
    g.card(ax, y, aw, h);
    g.text("Collect", ax + 32, y + 62, { size: 34, weight: 500 });
    g.text("Your wallet becomes the artwork.", ax + 32, y + 102, {
        size: 24,
        color: INK.muted,
    });
    g.fill("#ffffff", ax + 32, y + 130, aw - 64, 360, 16);
    g.stroke(INK.line, ax + 32, y + 130, aw - 64, 360, 16, 2);
    pixelNumber(g, count(amount), ax + aw / 2, y + 300, aw - 140);
    g.text("Preview · colours illustrative", ax + 32, y + 530, {
        size: 21,
        color: INK.muted,
    });
    g.text(
        `${count(
            feed.holders.count
        )} wallets hold Balance, each drawn as its own artwork.`,
        ax + 32,
        y + 562,
        {
            size: 21,
            color: INK.muted,
            max: aw - 64,
        }
    );
    g.button(
        "Read the story ↗",
        ax + 32,
        y + h - 100,
        aw - 64,
        64,
        () => link(`${EXCHANGE_URL}story`, "the exchange's story"),
        { size: 26 }
    );
}

// A 3 by 5 pixel font for the Balance numerals.
const DIGITS = {
    0: "111101101101111",
    1: "010110010010111",
    2: "111001111100111",
    3: "111001111001111",
    4: "101101111001001",
    5: "111100111001111",
    6: "111100111101111",
    7: "111001010010010",
    8: "111101111101111",
    9: "111101111001111",
    ",": "000000000010100",
};

function pixelNumber(g, text, cx, cy, maxWidth) {
    const chars = [...text].filter((c) => DIGITS[c]);
    const units = chars.reduce((a, c) => a + (c === "," ? 2 : 4), 0) - 1;
    const cell = Math.max(4, Math.min(26, Math.floor(maxWidth / units)));
    let x = cx - (units * cell) / 2;
    const top = cy - 3.5 * cell;
    for (const c of chars) {
        const bits = DIGITS[c];
        const cols = c === "," ? 1 : 3;
        for (let r = 0; r < 5; r++)
            for (let k = 0; k < 3; k++)
                if (bits[r * 3 + k] === "1")
                    g.fill(
                        INK.black,
                        x + (k - (c === "," ? 1 : 0)) * cell,
                        top + r * cell,
                        cell - 1,
                        cell - 1
                    );
        x += (cols + 1) * cell;
    }
    // Underlined in its inks.
    const width = units * cell,
        left = cx - width / 2;
    [INK.cyan, INK.magenta, INK.yellow, INK.black].forEach((color, i) =>
        g.fill(
            color,
            left + (i * width) / 4,
            top + 6 * cell,
            width / 4 - 2,
            cell
        )
    );
}

// ------------------------------------------------- build a Statement

export function drawStatement(g, { feed, ui, act, link }, W, H) {
    page(
        g,
        W,
        H,
        "02",
        "Statements",
        "Eighty Credits make one page. Build one together."
    );
    if (waiting(g, W, H, feed)) return;
    const priced = priceStatement(
        ui.basket,
        feed.credits.listings,
        feed.balanceEth
    );
    // The page: ten across, eight down.
    const x = 40,
        y = 110,
        side = H - y - 40;
    const pw = side * 1.1;
    g.card(x, y, pw, side);
    const cell = Math.min((pw - 48) / 10, (side - 48) / 8);
    const ox = x + (pw - cell * 10) / 2,
        oy = y + (side - cell * 8) / 2;
    for (let i = 0; i < STATEMENT; i++) {
        const cx = ox + (i % 10) * cell,
            cy = oy + Math.floor(i / 10) * cell;
        const id = ui.basket[i];
        if (id === undefined) {
            g.fill(INK.page, cx + 3, cy + 3, cell - 6, cell - 6, 6);
            continue;
        }
        g.credit(feed.art[id], cx + 2, cy + 2, cell - 4, { frame: false });
        g.region(cx, cy, cell, cell, () =>
            act(
                { basket: ui.basket.filter((b) => b !== id) },
                `took Credit #${id} out`
            )
        );
    }
    // The sums.
    const sx = x + pw + 24,
        sw = W - sx - 40;
    g.card(sx, y, sw, side);
    g.text("Build a Statement", sx + 32, y + 62, { size: 32, weight: 500 });
    const lines = [
        ["Credits", `${priced.count} / ${STATEMENT}`],
        ["Cost", priced.priced ? `${eth(priced.cost, 4)} ETH` : "–"],
        ["If locked", priced.rating ? `${count(priced.rating)} Balance` : "–"],
        [
            "vs Balance",
            priced.vsBalance ? `${priced.vsBalance.toFixed(2)}×` : "–",
        ],
    ];
    lines.forEach(([label, value], i) => {
        g.text(label, sx + 32, y + 126 + i * 50, {
            size: 25,
            color: INK.muted,
        });
        g.text(value, sx + sw - 32, y + 126 + i * 50, {
            size: 27,
            weight: 500,
            align: "right",
        });
    });
    const half = (sw - 64 - 12) / 2;
    g.button("Best value 80", sx + 32, y + 330, half, 56, () =>
        act({ basket: fillFrom(feed, "value") }, "filled the page, best value")
    );
    g.button("Cheapest 80", sx + 32 + half + 12, y + 330, half, 56, () =>
        act({ basket: fillFrom(feed, "cheapest") }, "filled the page, cheapest")
    );
    g.button("Clear", sx + 32, y + 398, sw - 64, 56, () =>
        act({ basket: [] }, "cleared the page")
    );
    g.button(
        "Make a Statement ↗",
        sx + 32,
        y + 470,
        sw - 64,
        64,
        () => link(ASSEMBLE, "the Statement maker"),
        { dark: true, size: 26 }
    );
    g.text(
        "Add listed Credits with + on the market screen.",
        sx + 32,
        y + 574,
        {
            size: 20,
            color: INK.muted,
            max: sw - 64,
        }
    );
    g.text(
        "Buy them on OpenSea, then burn 80 into a Statement.",
        sx + 32,
        y + 602,
        {
            size: 20,
            color: INK.muted,
            max: sw - 64,
        }
    );
    note(g, ui, sx + 32, y + side - 28, 19);
}

function fillFrom(feed, how) {
    const sorted = [...feed.credits.listings].sort((a, b) =>
        how === "cheapest" ? a.eth - b.eth : a.perPoint - b.perPoint
    );
    return sorted.slice(0, STATEMENT).map((r) => r.id);
}

// ----------------------------------------------------------- activity

const FILTER_TABS = [
    ["all", "All"],
    ["balance", "$BALANCE"],
    ["credits", "Credits"],
    ["statements", "Statements"],
    ["bars", "Bars"],
];

export function drawActivity(g, { feed, ui, now, act }, W, H) {
    page(g, W, H, "04", "Activity", "Every trade, as it lands");
    if (waiting(g, W, H, feed)) return;
    g.tabs(FILTER_TABS, ui.filter, 40, 96, 56, (id) =>
        act(
            { filter: id },
            `filtered ${FILTER_TABS.find((f) => f[0] === id)[1]}`
        )
    );
    const x = 40,
        y = 170,
        w = W - 80,
        h = H - y - 40;
    g.card(x, y, w, h);
    const rows = feed.activity.filter(
        (a) => ui.filter === "all" || a.kind === ui.filter
    );
    const rh = (h - 40) / 11;
    rows.slice(0, 11).forEach((row, i) => {
        const ry = y + 20 + i * rh + rh / 2 + 9;
        g.text(span(now - row.time), x + 32, ry, {
            size: 25,
            color: INK.muted,
            mono: true,
        });
        g.text(row.type, x + 160, ry, {
            size: 26,
            weight: 500,
            color:
                row.type === "Buy"
                    ? INK.up
                    : row.type === "Sell"
                    ? INK.down
                    : INK.text,
        });
        if (row.kind === "credits") {
            const id = row.label.replace(/^Credit #/, "");
            g.credit(feed.art[id], x + 290, ry - rh / 2 - 2, rh - 10);
        }
        g.text(row.label, x + 300 + (row.kind === "credits" ? rh : 0), ry, {
            size: 26,
        });
        g.text(`${eth(row.eth)} ETH`, x + w - 32, ry, {
            size: 26,
            weight: 500,
            align: "right",
        });
    });
    if (!rows.length)
        g.text("Nothing yet", x + w / 2, y + h / 2, {
            size: 28,
            color: INK.muted,
            align: "center",
        });
}

// --------------------------------------------------- the post's four

function postPage(g, W, H, title, live) {
    g.fill(INK.page, 0, 0, W, H);
    g.mark(28, 26, 22);
    g.text(title, 62, 46, { size: 28, weight: 500 });
    if (live)
        g.text(live, W - 28, 46, {
            size: 20,
            color: INK.muted,
            align: "right",
        });
}

function facts(g, list, x, y, w, size = 28) {
    const cw = w / 2;
    list.forEach(([label, value], i) => {
        const fx = x + (i % 2) * cw,
            fy = y + Math.floor(i / 2) * 96;
        g.text(label, fx, fy, { size: 20, color: INK.muted });
        g.text(value, fx, fy + 42, { size, weight: 500 });
    });
}

export function drawPostCredits(g, { feed, ui, act, link }, W, H) {
    postPage(g, W, H, "Credits", "OpenSea");
    if (waiting(g, W, H, feed)) return;
    const listing =
        feed.credits.listings.find((r) => r.id === ui.selected) ??
        feed.credits.listings[0];
    const id = ui.selected ?? listing?.id;
    const side = H - 110;
    g.credit(feed.art[id], 28, 76, side);
    const x = 28 + side + 32;
    g.text(id !== undefined ? `Credit #${id}` : "Credit", x, 120, {
        size: 34,
        weight: 500,
    });
    g.text(
        listing && listing.id === id
            ? `${eth(listing.eth, 5)} ETH · rating ${listing.rating.toFixed(1)}`
            : "Not listed",
        x,
        160,
        { size: 22, color: INK.muted }
    );
    facts(
        g,
        [
            ["Floor", `${eth(feed.credits.floor)} ETH`],
            ["Listed", count(feed.credits.listed)],
            [
                "Last sale",
                feed.credits.lastSale
                    ? `${eth(feed.credits.lastSale)} ETH`
                    : "–",
            ],
            ["Credits left", count(feed.supply.creditsLeft)],
        ],
        x,
        230,
        W - x - 28
    );
    g.text("Pick one on the market screen", x, H - 34, {
        size: 19,
        color: INK.muted,
    });
}

export function drawPostStatements(g, { feed }, W, H) {
    postPage(g, W, H, "Statements", "Pages");
    if (waiting(g, W, H, feed)) return;
    facts(
        g,
        [
            ["Floor", `${eth(feed.statements.floor)} ETH`],
            ["Listed", count(feed.statements.listed)],
        ],
        28,
        110,
        W * 0.5
    );
    feed.statements.listings.slice(0, 5).forEach((row, i) => {
        const y = 330 + i * 48;
        g.text(`#${row.id}`, 28, y, { size: 24, weight: 500 });
        g.text(`rating ${count(row.rating)}`, 200, y, {
            size: 22,
            color: INK.muted,
        });
        g.text(`${eth(row.eth, 4)} ETH`, W - 28, y, {
            size: 24,
            align: "right",
        });
    });
    g.text(`${count(feed.supply.statementsKept)} kept`, W - 28, 140, {
        size: 26,
        align: "right",
    });
    g.text(`${count(feed.supply.statementsWithdrawn)} locked`, W - 28, 180, {
        size: 26,
        align: "right",
        color: INK.muted,
    });
}

export function drawPostPool(g, { feed }, W, H) {
    postPage(g, W, H, "$BALANCE", "Uniswap pool");
    if (waiting(g, W, H, feed)) return;
    g.text(`${eth(feed.balanceEth)} ETH`, 28, 150, { size: 60, weight: 500 });
    g.text(
        `${usd(feed.balanceEth * feed.ethUSD * 1000)} per 1,000 Balance`,
        28,
        196,
        {
            size: 24,
            color: INK.muted,
        }
    );
    facts(
        g,
        [
            ["Holders", count(feed.holders.count)],
            ["Top 10 hold", pct(feed.holders.top10 * 100)],
            ["Released", count(feed.supply.balanceReleased)],
            ["Of at most", count(feed.supply.balanceMax)],
        ],
        28,
        270,
        W - 56
    );
}

export function drawPostBars(g, { feed }, W, H) {
    postPage(g, W, H, "Bars", "10,000 at most");
    if (waiting(g, W, H, feed)) return;
    // Every square is a Bar: minted in black, the rest pale.
    const side = H - 100;
    const cell = side / 100;
    const ox = 28,
        oy = 72;
    g.fill(INK.card, ox - 4, oy - 4, side + 8, side + 8, 6);
    const minted = feed.supply.barsMinted;
    g.fill(INK.chip, ox, oy, side, side);
    g.ctx.fillStyle = INK.black;
    const full = Math.floor(minted / 100);
    g.ctx.fillRect(ox, oy, side, full * cell);
    g.ctx.fillRect(ox, oy + full * cell, (minted % 100) * cell, cell);
    const x = ox + side + 32;
    facts(
        g,
        [
            ["Minted", count(minted)],
            ["Floor", feed.bars.floor ? `${eth(feed.bars.floor)} ETH` : "–"],
            ["Listed", count(feed.bars.listed)],
            ["Bar #1 holds", "1 BALANCE"],
        ],
        x,
        120,
        W - x - 28,
        26
    );
}

// ------------------------------------------------------------- ticker

/** The ticker band's text, one item per trade. */
export function tickerItems(feed, now) {
    if (!feed) return ["Exchange · Credits, Statements and $BALANCE"];
    const items = [
        `Credits ${eth(feed.credits.floor)} ETH`,
        `Statements ${eth(feed.statements.floor)} ETH`,
        `$BALANCE ${eth(feed.balanceEth)} ETH`,
        `ETH ${usd(feed.ethUSD)}`,
    ];
    for (const row of feed.activity.slice(0, 20))
        items.push(
            `${row.type} ${row.label} ${eth(row.eth)} ETH · ${span(
                now - row.time
            )} ago`
        );
    return items;
}

/** A desk's monitor: one of the best-value Credits listed, to pick or add. */
function drawDesk(index) {
    return (g, { feed, ui, act }, W, H) => {
        g.fill(INK.page, 0, 0, W, H);
        if (waiting(g, W, H, feed)) return;
        const row = feed.credits.listings[index];
        if (!row) return;
        const side = H - 40;
        g.credit(feed.art[row.id], 20, 20, side);
        const x = 20 + side + 22;
        g.text(`#${row.id}`, x, 64, { size: 34, weight: 500 });
        g.text(`${eth(row.eth, 5)} ETH`, x, 108, { size: 24 });
        g.text(`rating ${row.rating.toFixed(1)}`, x, 142, {
            size: 20,
            color: INK.muted,
        });
        g.region(0, 0, x + 200, H, () =>
            act({ selected: row.id }, `picked Credit #${row.id}`)
        );
        const inside = ui.basket.includes(row.id);
        g.button(
            inside ? "In the Statement" : "+ Statement",
            x,
            H - 82,
            W - x - 20,
            56,
            inside || ui.basket.length < STATEMENT
                ? () =>
                      act(
                          {
                              basket: inside
                                  ? ui.basket.filter((id) => id !== row.id)
                                  : [...ui.basket, row.id],
                          },
                          inside
                              ? `took Credit #${row.id} out`
                              : `added Credit #${row.id}`
                      )
                : null,
            { dark: inside, size: 22 }
        );
    };
}

export const DRAW = {
    board: drawBoard,
    listings: drawListings,
    balance: drawBalance,
    statement: drawStatement,
    activity: drawActivity,
    credits: drawPostCredits,
    statements: drawPostStatements,
    pool: drawPostPool,
    bars: drawPostBars,
    ...Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [`desk${i}`, drawDesk(i)])
    ),
};
