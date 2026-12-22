import { worldArtworks } from "./worldArtworks";

it("is empty before a space has loaded", () => {
    const loading = {
        current: {
            getArtworks() {
                throw new TypeError(
                    "Cannot read properties of null (reading 'artworks')"
                );
            },
        },
    };
    expect(worldArtworks(loading)).toEqual([]);
    expect(worldArtworks({ current: null })).toEqual([]);
});

it("returns the loaded artworks", () => {
    const art = [{ userData: { id: "pup" } }];
    expect(worldArtworks({ current: { getArtworks: () => art } })).toBe(art);
});
