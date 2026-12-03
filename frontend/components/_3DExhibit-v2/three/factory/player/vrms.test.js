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
