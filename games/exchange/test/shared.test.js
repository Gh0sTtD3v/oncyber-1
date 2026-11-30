import { test } from "node:test";
import assert from "node:assert/strict";
import {
    STATEMENT,
    createShared,
    fillStatement,
    priceStatement,
    readState,
    toggleCredit,
} from "../src/shared.js";
import { SOLIDS, keepInHall } from "../src/layout.js";

function pair() {
    const wire = [];
    let clock = 1000;
    const a = createShared({
        send: (d) => wire.push(["a", d]),
        now: () => clock,
    });
    const b = createShared({
        send: (d) => wire.push(["b", d]),
        now: () => clock,
    });
    const flush = () => {
        for (const [from, data] of wire.splice(0))
            (from === "a" ? b : a).receive(structuredClone(data));
    };
    return { a, b, wire, flush, tick: (ms) => (clock += ms) };
}

test("a change on one side reaches the other", () => {
    const { a, b, flush } = pair();
    a.act({ tab: "bars", basket: [3, 4] }, "showed Bars", "Ana");
    a.update(0.3);
    flush();
    assert.equal(b.state.tab, "bars");
    assert.deepEqual(b.state.basket, [3, 4]);
    assert.equal(b.state.by, "Ana");
});

test("the later change wins, and an older one is ignored", () => {
    const { a, b, flush, tick } = pair();
    a.act({ tab: "pool" }, "", "Ana");
    tick(10);
    b.act({ tab: "statements" }, "", "Ben");
    a.update(0.3);
    b.update(0.3);
    flush();
    assert.equal(a.state.tab, "statements");
    assert.equal(b.state.tab, "statements");
});

test("sends are spaced out and resent for late arrivals", () => {
    const { a, wire } = pair();
    a.act({ page: 1 });
    a.act({ page: 2 });
    a.update(0.3);
    assert.equal(wire.length, 1);
    assert.equal(wire[0][1].state.page, 2);
    wire.length = 0;
    for (let i = 0; i < 100; i++) a.update(0.1);
    assert.ok(wire.length >= 1, "resent within ten seconds");
});

test("a packet that isn't a state is refused", () => {
    assert.equal(readState(null), null);
    assert.equal(readState({ kind: "exchange-ui", state: { tab: "x" } }), null);
    const ok = {
        kind: "exchange-ui",
        state: {
            tab: "credits",
            page: 0,
            selected: null,
            basket: [1, 1, 2],
            pay: 0.05,
            filter: "all",
            by: "x".repeat(99),
            note: "",
            stamp: 5,
        },
    };
    const read = readState(ok);
    assert.deepEqual(read.basket, [1, 2]);
    assert.equal(read.by.length, 24);
    assert.equal(
        readState({
            ...ok,
            state: { ...ok.state, basket: new Array(81).fill(1) },
        }),
        null
    );
    assert.equal(readState({ ...ok, state: { ...ok.state, pay: 7 } }), null);
});

test("a Statement holds eighty Credits and is priced against Balance", () => {
    let basket = [];
    for (let i = 0; i < 90; i++) basket = toggleCredit(basket, i);
    assert.equal(basket.length, STATEMENT);
    assert.deepEqual(toggleCredit([1, 2], 1), [2]);
    const listings = [
        { id: 1, eth: 0.004, rating: 400, perPoint: 0.00001 },
        { id: 2, eth: 0.003, rating: 100, perPoint: 0.00003 },
    ];
    assert.deepEqual(fillStatement(listings, "value"), [1, 2]);
    assert.deepEqual(fillStatement(listings, "cheapest"), [2, 1]);
    const priced = priceStatement([1, 2, 9], listings, 0.00001);
    assert.equal(priced.count, 3);
    assert.equal(priced.priced, 2);
    assert.equal(priced.rating, 500);
    assert.ok(Math.abs(priced.vsBalance - 0.007 / 0.005) < 1e-9);
});

test("a walker stays in the hall and out of the post", () => {
    assert.deepEqual(keepInHall({ x: 99, z: -99 }), { x: 17.65, z: -13.65 });
    const [x0, z0, x1, z1] = SOLIDS[0];
    const p = keepInHall({ x: (x0 + x1) / 2, z: z0 + 0.1 });
    assert.ok(p.z <= z0 - 0.3);
});
