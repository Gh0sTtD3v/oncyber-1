import {
    buildSpaceInfo,
    buildSpaceLocation,
    MAX_PROFILE_SPACES,
    profileSpaceCards,
} from "./spaceInfo";
import {
    defaultCategoryFor,
    DEFAULT_FILTERS,
    parseFilters,
    setDefaultFeedCategory,
} from "@features/landing-carousel/data";

const wallet = "0x1234567890abcdef1234567890abcdef12345678";

test("space info lists the deployer, artists by work count and artworks", () => {
    const info = buildSpaceInfo({
        id: "abc",
        owner: wallet,
        ownerName: "curator",
        info: {
            headline: " Night Room ",
            customLink: "night",
            description: "Hi",
        },
        artworks: {
            a: {
                data: {
                    id: "1",
                    name: "One",
                    image_url: "https://x.test/1.png",
                    creator: { address: "0xaaa", user: { username: "ana" } },
                },
            },
            b: {
                data: {
                    id: "2",
                    name: "Two",
                    creator: { address: "0xaaa", user: { username: "ana" } },
                    image_url: "ipfs://cid",
                },
            },
            c: {
                data: { id: "3", name: "Three", creator: { address: "0xbbb" } },
            },
            t: { data: { id: "4", text: "Welcome" } },
            m: {
                data: {
                    id: "5",
                    name: "bench.glb",
                    creator: { address: "0xccc" },
                },
            },
            e: { data: {} },
        },
    });
    expect(info.title).toBe("Night Room");
    expect(info.href).toBe("/night");
    expect(info.deployer).toMatchObject({ name: "curator", address: wallet });
    expect(info.artists.map((artist) => [artist.name, artist.count])).toEqual([
        ["ana", 2],
        ["0xbbb", 1],
    ]);
    expect(info.artworks.map((artwork) => artwork.title)).toEqual([
        "One",
        "Two",
        "Three",
    ]);
    expect(info.artworks[1].imageUrl).toContain(
        "cyber.mypinata.cloud/ipfs/cid"
    );
    expect(info.totalArtworks).toBe(3);
});

test("space info falls back to a short wallet and an untitled name", () => {
    const info = buildSpaceInfo({ id: "x", owner: wallet, info: {} });
    expect(info.title).toBe("Untitled space");
    expect(info.deployer.name).toBe("0x1234…5678");
    expect(info.href).toBe("/spaces/x");
});

test("staff picks become the default feed at five", () => {
    expect(defaultCategoryFor(0)).toBe("most-visited");
    expect(defaultCategoryFor(4)).toBe("most-visited");
    expect(defaultCategoryFor(5)).toBe("staff");
    setDefaultFeedCategory("staff");
    expect(parseFilters({}).category).toBe("staff");
    expect(parseFilters({ category: "most-visited" }).category).toBe(
        "most-visited"
    );
    setDefaultFeedCategory("most-visited");
    expect(DEFAULT_FILTERS.category).toBe("most-visited");
});

test("profile NFTs use small CDN thumbnails before any original", () => {
    const { profileNft } = require("./spaceInfo");
    const nft = profileNft({
        identifier: "7",
        contract: "0xabc",
        name: "Piece",
        collection: "set",
        display_image_url: "https://i2c.seadn.io/ethereum/0xabc/x.png",
        image_url: "https://example.com/original-8k.png",
    });
    expect(nft.imageUrls[0]).toBe(
        "https://i2c.seadn.io/ethereum/0xabc/x.png?w=256"
    );
    expect(nft.imageUrls[nft.imageUrls.length - 1]).toBe(
        "https://example.com/original-8k.png"
    );
    expect(nft.href).toBe("https://opensea.io/assets/ethereum/0xabc/7");
});

test("location view gets the destination's name, cover, description and maker", () => {
    const location = buildSpaceLocation(
        {
            slug: "falcon_v2",
            name: " Falcon ",
            description: "A hangar",
            thumbnail: "ipfs://thumb",
            image: "https://x.test/full.png",
            author: { id: wallet, username: "maker" },
        },
        "falcon_v2"
    );
    expect(location).toMatchObject({
        name: "Falcon",
        href: "/destinations/falcon_v2",
        description: "A hangar",
        author: { name: "maker", address: wallet, href: "/maker" },
    });
    expect(location.imageUrls[0]).toContain("cyber.mypinata.cloud/ipfs/thumb");
    expect(location.imageUrls).toHaveLength(2);
});

test("location view falls back to the room slug and a short wallet", () => {
    expect(buildSpaceLocation(null, "room")).toBeUndefined();
    const location = buildSpaceLocation({ author: { id: wallet } }, "room");
    expect(location.name).toBe("room");
    expect(location.author).toMatchObject({ name: "0x1234…5678", href: "" });
});

test("the profile panel leaves out spaces with no cover", () => {
    const card = (id: string, imageUrls: string[]) => ({
        id,
        title: id,
        href: `/${id}`,
        imageUrls,
    });
    const cards = profileSpaceCards([
        card("blank", []),
        card("covered", ["https://example.com/a.png"]),
    ]);
    expect(cards.map((it) => it.id)).toEqual(["covered"]);
});

test("the profile panel cap counts only spaces with a cover", () => {
    const blanks = Array.from({ length: 5 }, (_, i) => ({
        id: `blank-${i}`,
        title: "",
        href: "",
        imageUrls: [],
    }));
    const covered = Array.from({ length: MAX_PROFILE_SPACES }, (_, i) => ({
        id: `space-${i}`,
        title: "",
        href: "",
        imageUrls: ["https://example.com/a.png"],
    }));
    expect(profileSpaceCards([...blanks, ...covered])).toHaveLength(
        MAX_PROFILE_SPACES
    );
});

test("artwork thumbnails skip dead hosts and movies, smallest first", () => {
    const info = buildSpaceInfo({
        id: "x",
        owner: wallet,
        info: {},
        artworks: {
            a: {
                data: {
                    id: "1",
                    name: "Old OpenSea",
                    mime_type: "video/mp4",
                    blockchain: "ethereum",
                    contract_address:
                        "0xABCDEF0123456789abcdef0123456789ABCDEF01",
                    token_id: "7",
                    image_preview_url:
                        "https://i.seadn.io/gcs/files/a.png?w=500",
                    image_url: "https://openseauserdata.com/files/a.mp4",
                    image_original_url: "https://ipfs.io/ipfs/QmPoster/a.png",
                },
            },
            b: {
                data: {
                    id: "2",
                    name: "Cloudinary only",
                    image_url:
                        "https://res.cloudinary.com/oncyber-io/image/upload/v1/x.jpg",
                },
            },
        },
    });
    const [old, gone] = info.artworks;
    expect(old.imageUrls).toEqual([
        "https://cyber.mypinata.cloud/ipfs/QmPoster/a.png?img-width=256&img-height=256&img-fit=scale-down",
    ]);
    expect(old.recover).toEqual({
        chain: "ethereum",
        contract: "0xabcdef0123456789abcdef0123456789abcdef01",
        token: "7",
    });
    expect(gone.imageUrls).toEqual([]);
    expect(gone.recover).toBeUndefined();
});

test("a backfilled derivative comes before the saved fields", () => {
    const data = {
        id: "1",
        name: "Backfilled",
        mime_type: "image/png",
        blockchain: "ethereum",
        contract_address: "0x" + "1".repeat(40),
        token_id: "1",
        image_url: "https://arweave.net/original",
        media_variants: {
            version: 1,
            identity: `ethereum:0x${"1".repeat(40)}:1`,
            images: [
                { url: "https://cdn.test/big.webp", width: 2048, height: 2048 },
                { url: "https://cdn.test/small.webp", width: 256, height: 256 },
            ],
        },
    };
    const info = buildSpaceInfo({
        id: "x",
        owner: wallet,
        info: {},
        artworks: { a: { data } },
    });
    expect(info.artworks[0].imageUrls).toEqual([
        "https://cdn.test/small.webp",
        "https://arweave.net/original",
    ]);
});
