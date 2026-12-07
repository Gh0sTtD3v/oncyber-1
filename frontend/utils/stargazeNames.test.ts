import { cosmosAddressFromBytes } from "./cosmosAddress";
import { contractFromStargazePage, isStargazeName } from "./stargazeNames";

const BAD_KIDS = cosmosAddressFromBytes(new Uint8Array(32).fill(7));
const OTHER = cosmosAddressFromBytes(new Uint8Array(32).fill(8));

describe("contractFromStargazePage", () => {
    it("reads contractAddr from the route data, escaped as in the raw page", () => {
        const html = `<script>window.__data="[\\"routes/marketplace/collection/layout\\",{},\\"contractAddr\\",\\"${BAD_KIDS}\\"]"</script><a title="${OTHER}">`;
        expect(contractFromStargazePage(html)).toBe(BAD_KIDS);
    });

    it("reads it unescaped too", () => {
        expect(contractFromStargazePage(`{"contractAddr","${BAD_KIDS}"}`)).toBe(
            BAD_KIDS
        );
    });

    it("falls back to the one contract a page names", () => {
        expect(
            contractFromStargazePage(`<span title="${BAD_KIDS}"></span>`)
        ).toBe(BAD_KIDS);
    });

    it("doesn't guess between several contracts, or find none", () => {
        expect(
            contractFromStargazePage(`<i>${BAD_KIDS}</i><i>${OTHER}</i>`)
        ).toBeNull();
        expect(contractFromStargazePage("<html>not found</html>")).toBeNull();
    });
});

describe("isStargazeName", () => {
    it.each(["badkids", "bad-kids", "Bad_Kids2"])("accepts %s", (name) => {
        expect(isStargazeName(name)).toBe(true);
    });

    it.each(["", "-x", "bad kids", "../etc", "a".repeat(81), BAD_KIDS])(
        "refuses %p",
        (name) => {
            expect(isStargazeName(name)).toBe(false);
        }
    );
});
