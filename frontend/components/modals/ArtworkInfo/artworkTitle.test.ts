import { artworkTitle } from "./artworkTitle";

test.each([
    [{ name: "Sunrise" }, "Sunrise"],
    [{ name: "  ", collection: { name: "Apes" }, token_id: 848 }, "Apes #848"],
    [{ collection: { name: "Apes" }, token_id: 0 }, "Apes #0"],
    [{ collection: { name: "Apes" } }, "Apes"],
    [{ collection: "apes", token_id: "1" }, "apes #1"],
    [{ contract_address: "0xcontract" }, "0xcontract"],
    [{}, "Untitled artwork"],
    [null, "Untitled artwork"],
])("%p reads %p", (asset, title) => {
    expect(artworkTitle(asset as any)).toBe(title);
});
