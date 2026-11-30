import assert from "node:assert/strict";
import { test } from "node:test";
import { connectSite } from "../src/site.ts";

function frame() {
    const handlers = [];
    const sent = [];
    const parent = {
        postMessage: (message, origin) => sent.push({ message, origin }),
    };
    const win = {
        parent,
        location: { origin: "https://oncyber.test" },
        addEventListener: (_, h) => handlers.push(h),
        removeEventListener: () => {},
    };
    const deliver = (data, source = parent, origin = "https://oncyber.test") =>
        handlers.forEach((h) => h({ data, source, origin }));
    return { win, sent, deliver };
}

test("link asks the page, to the page's origin only", () => {
    const { win, sent } = frame();
    const site = connectSite({ window: win });
    assert.equal(site.link("https://jack.art/exchange", "the exchange"), true);
    assert.deepEqual(sent, [
        {
            message: {
                type: "oncyber:game:link",
                href: "https://jack.art/exchange",
                label: "the exchange",
            },
            origin: "https://oncyber.test",
        },
    ]);
});

test("data from the page reaches listeners, late ones too; others are ignored", () => {
    const { win, deliver } = frame();
    const site = connectSite({ window: win });
    const heard = [];
    site.onData((d) => heard.push(d));
    deliver({ type: "oncyber:game:data", data: { a: 1 } });
    deliver({ type: "oncyber:game:data", data: { a: 2 } }, {});
    deliver(
        { type: "oncyber:game:data", data: { a: 3 } },
        undefined,
        "https://evil.test"
    );
    assert.deepEqual(heard, [{ a: 1 }]);
    const late = [];
    site.onData((d) => late.push(d));
    assert.deepEqual(late, [{ a: 1 }]);
});

test("standalone, there is no page to ask", () => {
    const win = { location: { origin: "http://localhost" } };
    win.parent = win;
    assert.equal(connectSite({ window: win }).link("https://jack.art"), false);
});
