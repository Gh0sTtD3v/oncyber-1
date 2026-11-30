import { readLinkOffer } from "./gameLinkOffer";

const hosts = ["jack.art", "uniswap.org"];

describe("a game's link offer", () => {
    it("takes https on a listed host or its subdomains", () => {
        expect(
            readLinkOffer(
                { href: "https://jack.art/exchange/", label: "the exchange" },
                hosts
            )
        ).toEqual({
            href: "https://jack.art/exchange/",
            host: "jack.art",
            label: "the exchange",
        });
        expect(
            readLinkOffer({ href: "https://app.uniswap.org/swap?x=1" }, hosts)
                ?.host
        ).toBe("app.uniswap.org");
    });

    it("refuses anything else", () => {
        for (const href of [
            "http://jack.art/",
            "javascript:alert(1)",
            "https://jack.art.evil.example/",
            "https://evil.example/?jack.art",
            "https://user@jack.art/",
            "https://jack.art:8443/",
            "not a url",
        ])
            expect(readLinkOffer({ href }, hosts)).toBeNull();
        expect(readLinkOffer({ href: "https://jack.art/" }, [])).toBeNull();
        expect(
            readLinkOffer({ href: "https://jack.art/" }, undefined)
        ).toBeNull();
    });
});
