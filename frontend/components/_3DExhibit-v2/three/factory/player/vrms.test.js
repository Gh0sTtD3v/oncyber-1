import fs from "fs";
import path from "path";
import VRMS from "./vrms.json";

const PUBLIC = path.resolve(__dirname, "../../../../../public");
// Most built-in avatars load from the IPFS gateway; a few are served by this
// repository itself, and those must ship with their files and their license.
const local = Object.values(VRMS).filter((avatar) =>
    avatar.url.startsWith("/")
);

test("avatars served from this repository are on disk and licensed", () => {
    expect(local.length).toBeGreaterThan(0);
    const licenses = fs.readFileSync(
        path.join(PUBLIC, "models", "LICENSE.md"),
        "utf8"
    );
    for (const avatar of local) {
        for (const file of [avatar.url, avatar.image, avatar.urlCompressed]) {
            expect(file.startsWith("/models/")).toBe(true);
            expect(fs.existsSync(path.join(PUBLIC, file))).toBe(true);
        }
        expect(licenses).toContain(
            "`" + avatar.url.replace("/models/", "") + "`"
        );
    }
});

test("every built-in avatar has what the picker shows", () => {
    for (const [key, avatar] of Object.entries(VRMS)) {
        expect(avatar.id).toBe(key);
        expect(avatar.name).toBeTruthy();
        expect(avatar.url).toMatch(/^(https:\/\/|\/)/);
        expect(avatar.image).toMatch(/^(https:\/\/|\/)/);
    }
});

test("the shared catalog keeps Summer followed by the Regulars", () => {
    const entries = Object.values(VRMS);
    expect(entries.slice(0, 15).map(({ name }) => name)).toEqual([
        "Summer",
        "Haze",
        "Orbit",
        "Lime",
        "Orange",
        "Lemon",
        "Tide",
        "Lumen",
        "Ember",
        "Luna",
        "Summer Classic",
        "Luna · Tickets",
        "Luna · Lemonade",
        "Luna · Boats",
        "Pip",
    ]);
    expect(entries[0]).toMatchObject({
        id: "regulars-summer",
        url: "/models/regulars/summer.vrm",
        image: "/models/regulars/summer.webp",
    });
    expect(VRMS.sunshine.name).toBe("Summer Classic");
    expect(VRMS.sunshine.url).toContain("filename=sunshine.glb");
    const models = entries
        .slice(0, 15)
        .filter((v) => v.id.startsWith("regulars-"));
    expect(models).toHaveLength(14);
    expect(entries[14]).toMatchObject({
        id: "regulars-pip",
        url: "/models/regulars/pip.vrm",
        image: "/models/regulars/pip.webp",
    });
    expect(new Set(models.map((v) => v.url)).size).toBe(models.length);
    for (const { url, image, urlCompressed } of models) {
        expect(urlCompressed).toEqual(url);
        const card = fs.readFileSync(path.join(PUBLIC, image));
        expect(card.toString("ascii", 8, 12)).toBe("WEBP");
        const bytes = fs.readFileSync(path.join(PUBLIC, url));
        expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
        expect(bytes.readUInt32LE(8)).toEqual(bytes.length);
        const model = JSON.parse(
            bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12))
        );
        expect(model.extensions.VRM.humanoid.humanBones.length).toBeGreaterThan(
            0
        );
        expect(model.skins[0].joints).toHaveLength(52);
        expect(model.meshes).toHaveLength(1);
        expect(model.meshes[0].primitives).toHaveLength(1);
        const primitive = model.meshes[0].primitives[0];
        expect(model.accessors[primitive.indices].count / 3).toBeLessThan(5000);
        expect(model.buffers.every((b) => !b.uri)).toBe(true);
        expect(model.images.every((i) => !i.uri)).toBe(true);
    }
});
