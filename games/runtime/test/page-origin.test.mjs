import assert from "node:assert/strict";
import test from "node:test";
import { pageOrigin } from "../src/pageOrigin.ts";

const at = (href) => {
    const url = new URL(href);
    return { origin: url.origin, hostname: url.hostname, hash: url.hash };
};

test("a build on the page's site addresses its own address's origin", () => {
    assert.equal(
        pageOrigin(at("https://oncyber.io/game-builds/ace/index.html")),
        "https://oncyber.io"
    );
    // A fragment does not move a build that is not on loopback.
    assert.equal(
        pageOrigin(
            at(
                "https://oncyber.io/game-builds/ace/#oncyber-page=https://evil.example"
            )
        ),
        "https://oncyber.io"
    );
});

test("a dev frame on loopback addresses the page it names", () => {
    assert.equal(
        pageOrigin(
            at(
                "http://127.0.0.1:14750/#oncyber-page=http%3A%2F%2Flocalhost%3A13000"
            )
        ),
        "http://localhost:13000"
    );
    assert.equal(
        pageOrigin(
            at("http://localhost:5173/#oncyber-page=https%3A%2F%2Fa.vercel.app")
        ),
        "https://a.vercel.app"
    );
});

test("a dev frame naming no page, or not an origin, keeps its own", () => {
    for (const hash of [
        "",
        "#x=1",
        "#oncyber-page=javascript%3Ax",
        "#oncyber-page=https%3A%2F%2Fa.example%2Fpath",
    ])
        assert.equal(
            pageOrigin(at(`http://127.0.0.1:14750/${hash}`)),
            "http://127.0.0.1:14750"
        );
});
