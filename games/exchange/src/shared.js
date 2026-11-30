// What everyone in the hall shares: which market the screens show, the
// page of listings, the Credit picked out, the Statement being built
// together, the amount on the Balance screen and the activity filter.
// Whoever changes it last wins; it travels as one small packet over the
// room's relay (`net`), and is sent again now and then so that someone who
// walks in late sees the same screens. Pure: no three.js, no page.

export const TABS = ["credits", "statements", "pool", "bars"];
export const FILTERS = ["all", "balance", "credits", "statements", "bars"];
export const PAY = [0.01, 0.05, 0.1, 0.5];
/** A Statement is eighty Credits. */
export const STATEMENT = 80;
const KIND = "exchange-ui";
const SEND_GAP = 0.25;
const RESEND = 8;

export const initialState = () => ({
    tab: "credits",
    page: 0,
    selected: null,
    basket: [],
    pay: 0.05,
    filter: "all",
    /** Who changed it last, what they did, and when (ms, their clock). */
    by: "",
    note: "",
    stamp: 0,
});

const isId = (v) => Number.isInteger(v) && v >= 0 && v < 10_000_000;

/** A state from someone else, checked field by field; null if it isn't one. */
export function readState(data) {
    if (!data || typeof data !== "object" || data.kind !== KIND) return null;
    const s = data.state;
    if (!s || typeof s !== "object") return null;
    if (!TABS.includes(s.tab) || !FILTERS.includes(s.filter)) return null;
    if (!Number.isInteger(s.page) || s.page < 0 || s.page > 99) return null;
    if (s.selected !== null && !isId(s.selected)) return null;
    if (!Array.isArray(s.basket) || s.basket.length > STATEMENT) return null;
    if (!s.basket.every(isId)) return null;
    if (!PAY.includes(s.pay)) return null;
    if (typeof s.stamp !== "number" || !Number.isFinite(s.stamp)) return null;
    return {
        tab: s.tab,
        page: s.page,
        selected: s.selected,
        basket: [...new Set(s.basket)],
        pay: s.pay,
        filter: s.filter,
        by: typeof s.by === "string" ? s.by.slice(0, 24) : "",
        note: typeof s.note === "string" ? s.note.slice(0, 80) : "",
        stamp: s.stamp,
    };
}

/**
 * The shared state. `send(data)` puts a packet on the relay; `now()` is
 * the wall clock in ms; `onChange(state)` hears every change, local or not.
 */
export function createShared({ send, now = Date.now, onChange = () => {} }) {
    let state = initialState();
    let dirty = false,
        sinceSend = SEND_GAP,
        sinceResend = Math.random() * RESEND;
    const packet = () => ({ kind: KIND, state });
    return {
        get state() {
            return state;
        },
        /**
         * Change it here: `patch` merged in, `note` said on the screens
         * ("Rayan added Credit #12"), `name` who did it.
         */
        act(patch, note = "", name = "") {
            state = {
                ...state,
                ...patch,
                by: name.slice(0, 24),
                note: note.slice(0, 80),
                // Never behind what was received, so the change wins.
                stamp: Math.max(now(), state.stamp + 1),
            };
            dirty = true;
            onChange(state, true);
        },
        /** A relayed packet from someone in the room. */
        receive(data) {
            const next = readState(data);
            if (!next || next.stamp <= state.stamp) return false;
            state = next;
            onChange(state, false);
            return true;
        },
        /** Someone arrived: say how things stand soon. */
        greet() {
            if (state.stamp) sinceResend = RESEND - 0.5 - Math.random();
        },
        update(seconds) {
            sinceSend += seconds;
            sinceResend += seconds;
            if (dirty && sinceSend >= SEND_GAP) {
                dirty = false;
                sinceSend = 0;
                sinceResend = 0;
                send(packet());
            } else if (state.stamp && sinceResend >= RESEND) {
                sinceResend = Math.random() * 2;
                send(packet());
            }
        },
    };
}

// ------------------------------------------------------ the Statement

/** Add a Credit to the Statement being built, or take it out. */
export function toggleCredit(basket, id) {
    if (basket.includes(id)) return basket.filter((x) => x !== id);
    if (basket.length >= STATEMENT) return basket;
    return [...basket, id];
}

/**
 * Fill the Statement from listings: "value" takes the lowest price per
 * rating point, "cheapest" the lowest prices.
 */
export function fillStatement(listings, how) {
    const sorted = [...listings].sort((a, b) =>
        how === "cheapest" ? a.eth - b.eth : a.perPoint - b.perPoint
    );
    return sorted.slice(0, STATEMENT).map((row) => row.id);
}

/**
 * What a Statement of these Credits costs and would release: cost in ETH,
 * its rating (Balance if locked) and the cost against buying that much
 * Balance in the pool. Credits no longer listed are left out of the sums.
 */
export function priceStatement(basket, listings, balanceEth) {
    const byId = new Map(listings.map((row) => [row.id, row]));
    let cost = 0,
        rating = 0,
        priced = 0;
    for (const id of basket) {
        const row = byId.get(id);
        if (!row) continue;
        cost += row.eth;
        rating += row.rating;
        priced++;
    }
    const worth = rating * balanceEth;
    return {
        count: basket.length,
        priced,
        cost,
        rating,
        vsBalance: worth > 0 ? cost / worth : null,
    };
}
