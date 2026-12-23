// Only authenticated gamePublish procedures reach this store. Neither the
// release manifest nor the public game file router knows these object names.
import { createHash, randomBytes } from "crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import { join } from "path";
import { PublishRefused, PUBLISH_ID } from "./publishedGames";
import { localReleasesDir } from "./gameReleaseServer";
import { releaseBucket, type ReleaseBucket } from "./releaseBucket";

const limit = 384 * 1024;
const digest = (bytes: Buffer) =>
    createHash("sha256").update(Uint8Array.from(bytes)).digest("hex");
export function sourceStore(
    id: string,
    local: boolean,
    provided?: ReleaseBucket
) {
    if (!PUBLISH_ID.test(id)) throw new PublishRefused("Invalid game.");
    const root = local ? localReleasesDir() : null;
    const folder = root ? join(root, ".private-sources", id) : null;
    // Never silently put an editable project in a public distribution bucket.
    const canonical = (s?: string) =>
        s
            ?.trim()
            .replace(/^gs:\/\//, "")
            .replace(/\/+$/, "");
    const name = canonical(process.env.GAMES_SOURCE_BUCKET);
    if (
        !local &&
        name &&
        (name === canonical(process.env.GAMES_STORAGE_BUCKET) ||
            name === canonical(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET))
    )
        throw new PublishRefused("Use a separate private source bucket.");
    const bucket =
        provided ??
        (!local && name
            ? releaseBucket({ ...process.env, GAMES_STORAGE_BUCKET: name })
            : null);
    if (!folder && !bucket)
        throw new PublishRefused(
            "Private game storage is not configured. Ask the host to set GAMES_SOURCE_BUCKET."
        );
    const path = (sha: string) => {
        if (!/^[0-9a-f]{64}$/.test(sha))
            throw new PublishRefused("Invalid source digest.");
        return folder ? join(folder, sha) : `private-game-sources/${id}/${sha}`;
    };
    async function exists(sha: string) {
        const file = path(sha);
        if (bucket) return !!(await bucket.stat(file));
        try {
            return (await stat(file)).isFile();
        } catch (err) {
            if (err.code === "ENOENT") return false;
            throw err;
        }
    }
    async function write(sha: string, encoded: string) {
        const bytes = Buffer.from(encoded, "base64");
        if (!bytes.length || bytes.length > limit || digest(bytes) !== sha)
            throw new PublishRefused(
                "Source chunk did not match the manifest."
            );
        const file = path(sha);
        if (bucket) await bucket.create(file, bytes);
        else {
            await mkdir(folder!, { recursive: true, mode: 0o700 });
            const temp = file + "." + randomBytes(8).toString("hex");
            try {
                await writeFile(temp, Uint8Array.from(bytes), {
                    flag: "wx",
                    mode: 0o600,
                });
                await rename(temp, file);
            } finally {
                await rm(temp, { force: true });
            }
        }
    }
    async function read(sha: string) {
        const file = path(sha);
        let bytes: Buffer;
        if (bucket) {
            const parts: Uint8Array[] = [];
            let size = 0;
            for await (const part of bucket.read(file)) {
                size += part.length;
                if (size > limit)
                    throw new PublishRefused("Invalid source size.");
                parts.push(part);
            }
            bytes = Buffer.concat(parts);
        } else bytes = await readFile(file);
        if (digest(bytes) !== sha)
            throw new PublishRefused("Source verification failed.");
        return bytes.toString("base64");
    }
    async function missing(parts: string[]) {
        const out: number[] = [];
        const unique = [...new Set(parts)];
        for (let i = 0; i < unique.length; i += 4) {
            const group = unique.slice(i, i + 4);
            const found = await Promise.all(group.map(exists));
            group.forEach((sha, j) => {
                if (!found[j]) out.push(parts.indexOf(sha));
            });
        }
        return out;
    }
    return { write, read, missing };
}
