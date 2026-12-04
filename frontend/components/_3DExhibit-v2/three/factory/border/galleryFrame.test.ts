import {
    GALLERY_FRAME_DEFAULTS,
    galleryFrameLayout,
    galleryLabelText,
    coverCrop,
    galleryMouldingColor,
    normalizeCredit,
    squareSide,
    normalizeFrame,
    storedFrame,
    artworkCredit,
    artworkTitle,
    artworkDescription,
    creditWebsiteUrl,
    creditSocialUrl,
    FRAME_STYLES,
    FRAME_STYLE_COLORS,
    FRAME_STYLE_DEFAULTS,
    referenceSide,
    mediumOf,
    wallShadowTriangles,
    LABEL_WIDTH,
    LABEL_WIDTH_MAX,
    type FrameBox,
} from "./galleryFrame";

const gallery = (extra = {}) => normalizeFrame({ style: "gallery", ...extra });

function bounds(boxes: FrameBox[]) {
    const xs = boxes.flatMap((b) => [b.x - b.w / 2, b.x + b.w / 2]);
    const ys = boxes.flatMap((b) => [b.y - b.h / 2, b.y + b.h / 2]);
    const zs = boxes.flatMap((b) => [b.z - b.d / 2, b.z + b.d / 2]);
    return {
        x: [Math.min(...xs), Math.max(...xs)],
        y: [Math.min(...ys), Math.max(...ys)],
        z: [Math.min(...zs), Math.max(...zs)],
    };
}

/** Width of a ring part on the left side of the art (its x-extent). */
function sideWidth(boxes: FrameBox[], part: FrameBox["part"]) {
    const left = boxes.filter((b) => b.part === part && b.x < 0 && b.y === 0);
    return left.reduce((sum, b) => sum + b.w, 0);
}
function topWidth(boxes: FrameBox[], part: FrameBox["part"]) {
    const top = boxes.filter((b) => b.part === part && b.x === 0 && b.y > 0);
    return top.reduce((sum, b) => sum + b.h, 0);
}

describe("normalizeFrame", () => {
    it("keeps the flat border when there is no gallery frame", () => {
        expect(normalizeFrame(undefined)).toBeNull();
        expect(normalizeFrame(null)).toBeNull();
        expect(normalizeFrame({})).toBeNull();
        expect(normalizeFrame({ style: "baroque" })).toBeNull();
    });

    it("fills the defaults: near-black moulding, warm off-white mat", () => {
        expect(gallery()).toEqual(GALLERY_FRAME_DEFAULTS);
        expect(galleryMouldingColor(undefined)).toBe("#141414");
        expect(galleryMouldingColor("black-borderless")).toBe("#141414");
        expect(galleryMouldingColor("#5D4E43")).toBe("#5d4e43");
    });

    it("clamps sizes and rejects bad colours", () => {
        const it = gallery({
            width: 99,
            depth: -1,
            padding: 1000,
            paddingColor: "red",
        });
        expect(it.width).toBe(25);
        expect(it.depth).toBe(0.3);
        expect(it.padding).toBe(30);
        expect(it.paddingColor).toBe(GALLERY_FRAME_DEFAULTS.paddingColor);
    });
});

describe("referenceSide", () => {
    it("is the shorter side, but at least a quarter of the longer", () => {
        expect(referenceSide(2, 3)).toBe(2);
        expect(referenceSide(16, 9)).toBe(9);
        expect(referenceSide(12, 1)).toBe(3);
    });
});

describe("galleryFrameLayout", () => {
    const depth = 0.04;
    const frame = gallery();

    it.each([
        ["portrait 2:3", 2, 3],
        ["square", 3, 3],
        ["landscape 16:9", 16 / 3, 3],
        ["panorama 3:1", 9, 3],
    ])("frames %s with the same width on every side", (_, w, h) => {
        const { boxes, outer } = galleryFrameLayout({
            width: w,
            height: h,
            depth,
            frame,
        });

        const ref = referenceSide(w, h);
        const mat = sideWidth(boxes, "padding");
        const moulding = sideWidth(boxes, "frame");

        expect(mat).toBeCloseTo((ref * frame.padding) / 100);
        expect(moulding).toBeCloseTo((ref * frame.width) / 100);
        // Not stretched by the aspect ratio: top equals side.
        expect(topWidth(boxes, "padding")).toBeCloseTo(mat);
        expect(topWidth(boxes, "frame")).toBeCloseTo(moulding);

        expect(outer.w).toBeCloseTo(w + 2 * (mat + moulding));
        expect(outer.h).toBeCloseTo(h + 2 * (mat + moulding));

        const b = bounds(boxes);
        expect(b.x[1] - b.x[0]).toBeCloseTo(outer.w);
        expect(b.y[1] - b.y[0]).toBeCloseTo(outer.h);
    });

    it("does not give a wide panorama a hairline frame", () => {
        const pano = galleryFrameLayout({ width: 12, height: 1, depth, frame });
        expect(sideWidth(pano.boxes, "frame")).toBeCloseTo(
            (3 * frame.width) / 100
        );
    });

    it("sits on the wall, with the art recessed behind mat and moulding", () => {
        const { boxes } = galleryFrameLayout({
            width: 2,
            height: 3,
            depth,
            frame,
        });
        const b = bounds(boxes);
        const zArt = depth / 2;

        // Every part starts at the wall plane.
        expect(b.z[0]).toBeCloseTo(-depth / 2);

        const matFront = Math.max(
            ...boxes
                .filter((it) => it.part === "padding")
                .map((it) => it.z + it.d / 2)
        );
        const frameFront = Math.max(
            ...boxes
                .filter((it) => it.part === "frame")
                .map((it) => it.z + it.d / 2)
        );
        const backing = boxes.find((it) => it.part === "backing");

        expect(matFront).toBeGreaterThan(zArt);
        expect(frameFront).toBeGreaterThan(matFront);
        // The backing stays behind the art so it never covers it.
        expect(backing.z + backing.d / 2).toBeLessThan(zArt);
        // Two steps of moulding: an inner lip and a prouder outer ring.
        const fronts = new Set(
            boxes
                .filter((it) => it.part === "frame")
                .map((it) => (it.z + it.d / 2).toFixed(6))
        );
        expect(fronts.size).toBe(2);
    });

    it("drops the mat when it is off", () => {
        const { boxes } = galleryFrameLayout({
            width: 2,
            height: 3,
            depth,
            frame: gallery({ padding: 0 }),
        });
        expect(boxes.some((it) => it.part === "padding")).toBe(false);
        // the moulding hugs the art
        const inner = boxes.find((it) => it.part === "frame" && it.x < 0);
        expect(inner.x + inner.w / 2).toBeCloseTo(-1);
    });

    it("scales with the artwork", () => {
        const one = galleryFrameLayout({ width: 2, height: 3, depth, frame });
        const two = galleryFrameLayout({
            width: 2,
            height: 3,
            depth,
            frame,
            scale: { x: 2, y: 2, z: 2 },
        });
        expect(two.outer.w).toBeCloseTo(one.outer.w * 2);
        expect(two.outer.h).toBeCloseTo(one.outer.h * 2);
    });

    it("puts the label to the right of the frame, level with its bottom", () => {
        const { label, outer } = galleryFrameLayout({
            width: 2,
            height: 3,
            depth,
            frame,
            withLabel: true,
        });
        expect(label).not.toBeNull();
        expect(label.x - label.w / 2).toBeGreaterThan(outer.w / 2);
        expect(label.y - label.h / 2).toBeCloseTo(-outer.h / 2);
    });

    it("keeps the label out of the frame box batch", () => {
        const count = (extra, withLabel = false) =>
            galleryFrameLayout({
                width: 1,
                height: 1,
                depth,
                frame: gallery(extra),
                withLabel,
            }).boxes.length;
        expect(count({ padding: 0 })).toBe(9);
        expect(count({})).toBe(13);
        expect(count({}, true)).toBe(13);
    });
});

describe("galleryLabelText", () => {
    it("reads the title and the creator's username", () => {
        expect(
            galleryLabelText({
                name: "Luxury ship",
                creator: { user: { username: "jarlan" } },
            })
        ).toEqual({ title: "Luxury ship", artist: "jarlan" });
    });

    it("tidies an upload's file name and skips wallets", () => {
        expect(
            galleryLabelText({
                name: "SANCTUM_low2.jpg",
                creator: { address: "0xb2816f2af4ac", user: {} },
            })
        ).toEqual({ title: "SANCTUM low2", artist: "" });
        expect(
            galleryLabelText({
                name: "Orbit",
                creator: { username: "0xb2816f2af4ac2ef5ce42" },
            }).artist
        ).toBe("");
    });

    it("reads a plain number as the year", () => {
        expect(galleryLabelText({ name: "Orbit", year: 2024 })?.year).toBe(
            "2024"
        );
    });

    it("has nothing to show without a title", () => {
        expect(galleryLabelText({})).toBeNull();
        expect(galleryLabelText({ name: "  " })).toBeNull();
        expect(galleryLabelText({ name: "Untitled" })).toBeNull();
        expect(galleryLabelText(null)).toBeNull();
    });
});

describe("gallery credit", () => {
    it("is off unless the artist fills something in", () => {
        expect(gallery().credit).toBeNull();
        expect(gallery({ credit: {} }).credit).toBeNull();
        expect(gallery({ credit: { artist: "  ", x: "@" } }).credit).toBeNull();
        expect(normalizeCredit("Jarlan")).toBeNull();
    });

    it("tidies handles and websites, and trims the rest", () => {
        expect(
            normalizeCredit({
                artist: "  Jarlan   Perez ",
                location: "New York",
                x: "https://x.com/jarlanperez?s=20",
                website: "https://www.jarlanperez.com/",
                extra: "ignored",
            })
        ).toEqual({
            artist: "Jarlan Perez",
            location: "New York",
            x: "jarlanperez",
            website: "jarlanperez.com",
        });
        expect(normalizeCredit({ x: "@jarlan_p" })).toEqual({ x: "jarlan_p" });
        expect(
            normalizeCredit({ artist: "a".repeat(200) }).artist
        ).toHaveLength(48);
    });

    it("shows the artist's fields, falling back to the artwork's title", () => {
        const text = galleryLabelText(
            { name: "Onward", creator: { user: { username: "jarlan" } } },
            {
                artist: "Jarlan Perez",
                location: "New York",
                year: "2024",
                medium: "Oil on linen",
                x: "jarlanperez",
            }
        );
        expect(text).toEqual({
            title: "Onward",
            artist: "Jarlan Perez",
            artistNote: "New York",
            year: "2024",
            medium: "Oil on linen",
            links: { x: "jarlanperez" },
        });
    });

    it("lets a credit title replace the artwork's, and label untitled art", () => {
        expect(
            galleryLabelText({ name: "IMG_2231.jpg" }, { title: "Outlast" })
                .title
        ).toBe("Outlast");
        expect(galleryLabelText({}, { artist: "Jarlan Perez" }).artist).toBe(
            "Jarlan Perez"
        );
        // Only a location or links: nothing to headline, no label.
        expect(galleryLabelText({}, { location: "New York" })).toBeNull();
    });

    it("keeps the plain label when there is no credit", () => {
        expect(galleryLabelText({ name: "Orbit" }, null)).toEqual({
            title: "Orbit",
            artist: "",
        });
    });
});

describe("a wallet NFT's label", () => {
    const nft = {
        name: "Jericho, The Last Light",
        mime_type: "image/jpeg",
        blockchain: "ethereum",
        token_id: "12",
        contract_address: "0xabc",
        collection: { name: "Jericho" },
        creator: { address: "0x8f3a91c2d4e5f60718293a4b5c6d7e8f90a1b2c3" },
    };

    it("prints the medium, chain and collection, never the wallet", () => {
        expect(galleryLabelText(nft)).toEqual({
            title: "Jericho, The Last Light",
            artist: "",
            medium: "Digital image on Ethereum",
            collection: "Jericho, No. 12",
        });
    });

    it("takes a year from the data, and the artist's credit over it all", () => {
        expect(
            galleryLabelText({ ...nft, created_date: "2022-03-04T10:00:00Z" })
                .year
        ).toBe("2022");
        expect(
            galleryLabelText(nft, { artist: "Ana Ruiz", year: "2021" })
        ).toMatchObject({ artist: "Ana Ruiz", year: "2021" });
    });

    it("names what kind of work it is", () => {
        expect(mediumOf("image/gif")).toBe("Animated GIF");
        expect(mediumOf("video/mp4")).toBe("Video");
        expect(mediumOf("model/gltf-binary")).toBe("3D model");
        expect(mediumOf("text/html")).toBe("Interactive work");
        expect(mediumOf(undefined)).toBe("");
        // An upload has no chain.
        expect(
            galleryLabelText({ name: "Sketch", mime_type: "image/png" }).medium
        ).toBe("Digital image");
    });

    it("skips a collection that repeats the title, and a long token id", () => {
        expect(
            galleryLabelText({
                ...nft,
                collection: { name: "Jericho, The Last Light" },
            }).collection
        ).toBeUndefined();
        expect(
            galleryLabelText({ ...nft, token_id: "8823409823409823409" })
                .collection
        ).toBe("Jericho");
    });
});

describe("wall shadow", () => {
    const shadow = {
        x: 0,
        y: -0.02,
        z: 0,
        w: 2,
        h: 1,
        spread: 0.1,
        strength: 0.4,
    };

    it("faces the room everywhere, so no part is culled", () => {
        for (const [a, b, c] of wallShadowTriangles(shadow)) {
            const area =
                (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            expect(area).toBeGreaterThan(0);
        }
    });

    it("is dark under the frame and clear at its outer edge", () => {
        const points = wallShadowTriangles(shadow).flat();
        const edge = points.filter(
            ([x, y]) =>
                Math.abs(x) > 1 + 0.099 || Math.abs(y + 0.02) > 0.5 + 0.099
        );
        expect(edge.length).toBeGreaterThan(0);
        for (const [, , a] of edge) expect(a).toBe(0);
        expect(Math.max(...points.map((p) => p[2]))).toBe(0.4);
    });

    it("falls a little below the frame, and the label gets a tight one", () => {
        const { shadows } = galleryFrameLayout({
            width: 2,
            height: 1,
            depth: 0.1,
            frame: gallery({ label: true }),
            withLabel: true,
        });
        expect(shadows[0].y).toBeLessThan(0);
        expect(shadows[1].label).toBe(true);
        expect(shadows[1].spread).toBeLessThan(shadows[0].spread);
    });
});

describe("wall label placement", () => {
    const opts = { depth: 0.1, frame: gallery(), withLabel: true };

    it("is a printed size beside small and large work alike", () => {
        const small = galleryFrameLayout({ ...opts, width: 0.4, height: 0.5 });
        const large = galleryFrameLayout({ ...opts, width: 4, height: 3 });
        expect(small.label.w).toBe(LABEL_WIDTH);
        expect(large.label.w).toBe(LABEL_WIDTH_MAX);
    });

    it("hangs to the right, its bottom level with the frame's", () => {
        const { label, outer } = galleryFrameLayout({
            ...opts,
            width: 3,
            height: 1.7,
        });
        expect(label.x - label.w / 2).toBeGreaterThan(outer.w / 2);
        expect(label.y - label.h / 2).toBeCloseTo(-outer.h / 2);
        expect(label.bottom).toBe(-outer.h / 2);
    });
});

describe("frame shape and rounded labels", () => {
    it("defaults to the image's ratio and rounded labels", () => {
        expect(gallery().fit).toBe("image");
        expect(gallery({ fit: "square" }).fit).toBe("square");
        expect(gallery({ fit: "circle" }).fit).toBe("image");
        expect(gallery().labelRounded).toBe(true);
        expect(gallery({ labelRounded: false }).labelRounded).toBe(false);
    });

    it("crops the centre of the art to fill a square", () => {
        expect(coverCrop(16, 9)).toEqual({
            u0: 0.5 - 0.5 * (9 / 16),
            u1: 0.5 + 0.5 * (9 / 16),
            v0: 0,
            v1: 1,
        });
        const tall = coverCrop(2, 3);
        expect(tall.u0).toBe(0);
        expect(tall.v1 - tall.v0).toBeCloseTo(2 / 3);
        expect(coverCrop(5, 5)).toEqual({ u0: 0, u1: 1, v0: 0, v1: 1 });
        expect(coverCrop(0, 5)).toEqual({ u0: 0, u1: 1, v0: 0, v1: 1 });
    });

    it("keeps the art's area when it goes square", () => {
        expect(squareSide(16, 9)).toBeCloseTo(12);
        expect(squareSide(4, 4)).toBe(4);
    });
});

it("normalizes optional Instagram and description fields without affecting old labels", () => {
    const normalized = normalizeCredit({
        instagram: "https://www.instagram.com/lucia.studio/?igsh=abc",
        description: "  Glazed    stoneware. ",
    });
    expect(normalized).toEqual({
        instagram: "lucia.studio",
        description: "Glazed stoneware.",
    });
    expect(
        galleryLabelText({ name: "Ceramic Study" }, normalized)
    ).toMatchObject({
        description: "Glazed stoneware.",
        links: { instagram: "lucia.studio" },
    });
    expect(normalizeCredit({ instagram: "@", description: " " })).toBeNull();
    expect(
        normalizeCredit({ description: "D".repeat(400) }).description
    ).toHaveLength(240);
});

describe("one frame model for every style", () => {
    const depth = 0.04;

    it("reads the first gallery frames' mat as padding", () => {
        const old = normalizeFrame({
            style: "gallery",
            mat: true,
            matWidth: 20,
            matColor: "#1c1c1c",
        })!;
        expect(old.padding).toBe(20);
        expect(old.paddingColor).toBe("#1c1c1c");
        expect(normalizeFrame({ style: "gallery", mat: false })!.padding).toBe(
            0
        );
        // padding, once saved, wins over the old fields
        expect(
            normalizeFrame({ style: "gallery", mat: true, padding: 4 })!.padding
        ).toBe(4);
        expect(storedFrame(old)).not.toHaveProperty("mat");
        expect(storedFrame(old)).not.toHaveProperty("matWidth");
    });

    it("gives each style its own width, depth and padding", () => {
        for (const style of FRAME_STYLES) {
            const it = normalizeFrame({ style })!;
            expect(it.style).toBe(style);
            expect(it.width).toBe(FRAME_STYLE_DEFAULTS[style].width);
            expect(it.padding).toBe(FRAME_STYLE_DEFAULTS[style].padding);
        }
    });

    it.each(FRAME_STYLES.map((style) => [style]))(
        "%s: padding and width set the outer size, on the wall",
        (style) => {
            const frame = normalizeFrame({ style, width: 6, padding: 10 })!;
            const layout = galleryFrameLayout({
                width: 2,
                height: 3,
                depth,
                frame,
            });
            const ref = referenceSide(2, 3);
            const padding = (ref * 10) / 100;
            const band = (ref * 6) / 100;
            expect(layout.outer.w).toBeCloseTo(2 + 2 * (padding + band));
            expect(layout.outer.h).toBeCloseTo(3 + 2 * (padding + band));
            expect(sideWidth(layout.boxes, "padding")).toBeCloseTo(padding);
            const b = bounds(layout.boxes);
            expect(b.z[0]).toBeCloseTo(-depth / 2);
            if (style === "lobby") {
                // The carved frame is drawn apart from the boxes.
                expect(layout.boxes.some((it) => it.part === "frame")).toBe(
                    false
                );
                expect(layout.ornate).toMatchObject({
                    w: layout.outer.w,
                    h: layout.outer.h,
                    openingW: 2 + 2 * padding,
                    band,
                });
                // Its outer edge stays on or in front of the wall.
                expect(
                    layout.ornate!.z - layout.ornate!.unit * 0.012
                ).toBeGreaterThanOrEqual(-depth / 2 - 1e-9);
            } else {
                expect(layout.ornate).toBeNull();
                expect(b.x[1] - b.x[0]).toBeCloseTo(layout.outer.w);
            }
        }
    );

    it("deepens every style's relief with depth", () => {
        for (const style of FRAME_STYLES) {
            const front = (d: number) => {
                const l = galleryFrameLayout({
                    width: 2,
                    height: 2,
                    depth,
                    frame: normalizeFrame({ style, depth: d })!,
                });
                return l.ornate
                    ? l.ornate.z + l.ornate.unit * 0.041
                    : bounds(l.boxes).z[1];
            };
            expect(front(2)).toBeGreaterThan(front(1));
        }
    });

    it("floats the art in a shadow box: padding on the back, art in front", () => {
        const { boxes } = galleryFrameLayout({
            width: 2,
            height: 2,
            depth,
            frame: normalizeFrame({ style: "shadowbox", padding: 10 })!,
        });
        const padFront = Math.max(
            ...boxes
                .filter((it) => it.part === "padding")
                .map((it) => it.z + it.d / 2)
        );
        expect(padFront).toBeLessThan(depth / 2);
        const frameFront = Math.max(
            ...boxes
                .filter((it) => it.part === "frame")
                .map((it) => it.z + it.d / 2)
        );
        // The box stands well proud of the art.
        expect(frameFront - depth / 2).toBeGreaterThan(0.1);
    });
});

describe("artwork details", () => {
    it("reads the artwork's own credit, then the first frames' credit", () => {
        expect(artworkCredit({ credit: { artist: "Ana" } })).toEqual({
            artist: "Ana",
        });
        expect(
            artworkCredit({
                frame: { style: "gallery", credit: { year: "2020" } },
            })
        ).toEqual({ year: "2020" });
        // cleared on the artwork: the old frame credit stays hidden
        expect(
            artworkCredit({
                credit: null,
                frame: { style: "gallery", credit: { year: "2020" } },
            })
        ).toBeNull();
        expect(artworkCredit({})).toBeNull();
    });

    it("keeps a full link and opens it over https", () => {
        const credit = normalizeCredit({
            website: "https://www.shop.example/items/42?ref=space",
        });
        expect(credit.website).toBe("shop.example/items/42?ref=space");
        expect(creditWebsiteUrl(credit)).toBe(
            "https://shop.example/items/42?ref=space"
        );
        // the wall label prints only the site
        expect(galleryLabelText({ name: "A" }, credit).links.website).toBe(
            "shop.example"
        );
    });

    it("refuses things that are not web addresses", () => {
        for (const website of ["javascript:alert(1)", "localhost", "a b"])
            expect(creditWebsiteUrl(normalizeCredit({ website }))).toBeNull();
        expect(creditWebsiteUrl(null)).toBeNull();
    });

    it("links handles to their profiles", () => {
        expect(creditSocialUrl("x", "ana")).toBe("https://x.com/ana");
        expect(creditSocialUrl("instagram", "ana.r")).toBe(
            "https://www.instagram.com/ana.r/"
        );
        expect(creditSocialUrl("x", undefined)).toBeNull();
    });
});

describe("frame style colours", () => {
    it.each(FRAME_STYLES.map((style) => [style]))(
        "%s offers its own default colour first",
        (style) => {
            expect(FRAME_STYLE_COLORS[style][0]).toBe(
                FRAME_STYLE_DEFAULTS[style].color
            );
        }
    );
});

describe("bare frame (no frame, wall label kept)", () => {
    const bare = normalizeFrame({ style: "bare", label: true })!;
    const layout = galleryFrameLayout({
        width: 1,
        height: 1.3,
        depth: 0.04,
        frame: bare,
        withLabel: true,
    });

    it("draws nothing around the art", () => {
        expect(layout.boxes).toEqual([]);
        expect(layout.ornate).toBeNull();
        expect(layout.outer).toEqual({ w: 1, h: 1.3 });
    });

    it("casts no frame shadow but still hangs a label", () => {
        expect(layout.label).not.toBeNull();
        expect(layout.shadows.every((it) => it.label)).toBe(true);
    });
});

describe("artwork title and description for artwork info", () => {
    it("reads a file name like the wall label", () => {
        expect(artworkTitle({ name: "ANZA_5.png" })).toBe("ANZA 5");
        expect(artworkTitle({ name: "Sunrise" })).toBe("Sunrise");
    });

    it("lets the credited title win", () => {
        expect(
            artworkTitle({ name: "ANZA_5.png", credit: { title: "Anza" } })
        ).toBe("Anza");
    });

    it("hides an upload's description placeholder", () => {
        expect(
            artworkDescription({ description: "No description provided" })
        ).toBe("");
        expect(artworkDescription({ description: "Oil study" })).toBe(
            "Oil study"
        );
        expect(
            artworkDescription({
                description: "No description provided",
                credit: { description: "Painted in Lisbon" },
            })
        ).toBe("Painted in Lisbon");
    });
});
