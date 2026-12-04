/**
 * One-off: give existing destinations KTX2 copies of their room files.
 *
 * New uploads get a 2048 KTX2 room (`mid_compressed`) and a 1024 one
 * (`low_compressed`). Older destinations, including the free defaults and
 * the curated rooms (Void, Temple, ...), have PNG/JPEG files only, so
 * desktops download the big mid file. This script encodes the missing
 * copies from the room's own files, the same way the upload function does
 * (ETC1S colour, UASTC normals), uploads them to IPFS and records them on
 * the destination.
 *
 * From cloud-functions/functions, after `npm ci`:
 *
 *   npx tsc && npx tsc-alias
 *   node lib/scripts/backfillCompressedRooms.js --env ../../frontend/.env.local            # dry run
 *   node lib/scripts/backfillCompressedRooms.js --env ../../frontend/.env.local --apply    # writes
 *
 * Options:
 *   --tags free,curated,featured   destinations carrying any of these tags (default)
 *   --slugs void,temple            these destinations too
 *   --only void,temple             only these destinations
 *   --status active                only destinations with this status (default; "all" for any)
 *   --used 5                       also every room at least 5 spaces use, whatever its
 *                                  status or tags (rooms replaced by a newer version
 *                                  still serve the spaces built on them)
 *   --high-tags free               also make a 4096 copy (high_compressed) for these tags
 *                                  and for the --slugs/--only rooms (default: free)
 *   --skip-larger                  leave out copies bigger than their source. Off by
 *                                  default: KTX2 also uploads to the GPU without a stall
 *   --redo                         encode and replace copies that already exist
 *   --apply                        upload and write (default: encode and report sizes)
 *
 * Credentials: FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL and
 * FIREBASE_ADMIN_PRIVATE_KEY (as for the frontend) or
 * GOOGLE_APPLICATION_CREDENTIALS; PINATA_JWT_KEY for --apply. Safe to run
 * again: rooms that already have a copy are skipped.
 */
import fs from "fs";
import path from "path";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const option = (name: string) => {
    const at = argv.indexOf(`--${name}`);
    return at >= 0 ? argv[at + 1] : undefined;
};
const list = (value?: string) =>
    (value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

const APPLY = flag("apply");
const TAGS = list(option("tags") ?? "free,curated,featured");
const SLUGS = list(option("slugs"));
const ONLY = list(option("only"));
const STATUSES = list(option("status") ?? "active");
const SKIP_LARGER = flag("skip-larger");
const REDO = flag("redo");
const HIGH_TAGS = list(option("high-tags") ?? "free");
const USED_MIN = Number(option("used") || 0);

/** Each copy: the key it is saved under, its texture size, the files to make it from. */
export const COPIES = [
    { tier: "high", size: 4096, sources: ["high"], onlyHigh: true },
    { tier: "mid", size: 2048, sources: ["mid", "high"] },
    { tier: "low", size: 1024, sources: ["low", "mid", "high"] },
];

type Paths = Record<string, unknown>;
export interface Job {
    /** Where the paths live: [] for the room, ["skins", name] for a skin. */
    at: string[];
    key: string;
    size: number;
    source: string;
}

const usable = (value: unknown): value is string =>
    typeof value === "string" && value.trim().length > 0;

/** The copies a paths object is missing, and the file to make each from. */
export function missingCopies(
    paths: Paths,
    at: string[] = [],
    withHigh = false
): Job[] {
    const jobs: Job[] = [];
    for (const prefix of ["", "night_"]) {
        for (const copy of COPIES) {
            if (copy.onlyHigh && !withHigh) continue;
            const key = `${prefix}${copy.tier}_compressed`;
            if (usable(paths[key]) && !REDO) continue;
            const source = copy.sources
                .map((tier) => paths[`${prefix}${tier}`])
                .find(usable);
            if (source) jobs.push({ at, key, size: copy.size, source });
        }
    }
    return jobs;
}

/** Every copy a destination is missing, for the room and each skin. */
export function destinationJobs(destination: any, withHigh = false): Job[] {
    const room: Paths = {
        ...destination.paths,
        high: destination.paths?.high || destination.path,
        mid: destination.paths?.mid || destination.path_mid,
        low: destination.paths?.low || destination.path_low,
    };
    const jobs = missingCopies(room, [], withHigh);
    for (const [name, skin] of Object.entries<any>(destination.skins || {}))
        if (skin?.paths)
            jobs.push(...missingCopies(skin.paths, ["skins", name], withHigh));
    return jobs;
}

function loadEnv(file?: string) {
    if (!file) return;
    const text = fs.readFileSync(path.resolve(file), "utf8");
    for (const line of text.split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (!match || process.env[match[1]] !== undefined) continue;
        let value = match[2];
        if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
        process.env[match[1]] = value;
    }
}

async function download(url: string): Promise<ArrayBuffer> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, {
                signal: AbortSignal.timeout(10 * 60 * 1000),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.arrayBuffer();
        } catch (error) {
            if (attempt >= 3) throw error;
            await new Promise((resolve) => setTimeout(resolve, 5000 * attempt));
        }
    }
}

/** "12 PNG/JPEG up to 4096" or "12 KTX2 up to 2048", to spot a broken copy. */
function largestTexture(document: any): number {
    return Math.max(
        0,
        ...document
            .getRoot()
            .listTextures()
            .map((t) => Math.max(...(t.getSize() || [0, 0])))
    );
}

function describeTextures(document: any) {
    const textures = document.getRoot().listTextures();
    const ktx2 = textures.filter((t) => t.getMimeType() === "image/ktx2");
    const largest = largestTexture(document);
    const kind = ktx2.length === textures.length ? "KTX2" : "PNG/JPEG";
    return `${textures.length} ${kind} up to ${largest}`;
}

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

async function main() {
    loadEnv(option("env"));
    // Loaded after the env file: these read their keys when first required.
    const admin = (await import("firebase-admin")).default;
    const { NodeIO } = await import("@gltf-transform/core");
    const { KHRONOS_EXTENSIONS, EXTTextureWebP } = await import(
        "@gltf-transform/extensions"
    );
    const { MeshoptDecoder, MeshoptEncoder } = await import("meshoptimizer");
    const draco3d = (await import("draco3dgltf")).default;
    const { ktx2Steps, onlyKtx2 } = await import(
        "../https/optimize_v2_ipfs/optimizeGLTF"
    );
    const { uploadModel3D } = await import("../utils/ipfsUpload");

    const { FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL } =
        process.env;
    const key = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
    admin.initializeApp(
        FIREBASE_ADMIN_PROJECT_ID && FIREBASE_ADMIN_CLIENT_EMAIL && key
            ? {
                  credential: admin.credential.cert({
                      projectId: FIREBASE_ADMIN_PROJECT_ID,
                      clientEmail: FIREBASE_ADMIN_CLIENT_EMAIL,
                      privateKey: key.replace(/\\n/g, "\n"),
                  }),
              }
            : undefined
    );
    const db = admin.firestore();
    if (APPLY && !process.env.PINATA_JWT_KEY)
        throw new Error("--apply needs PINATA_JWT_KEY");

    const io = new NodeIO()
        .registerExtensions(KHRONOS_EXTENSIONS)
        .registerExtensions([EXTTextureWebP])
        .registerDependencies({
            "draco3d.decoder": await draco3d.createDecoderModule(),
            "draco3d.encoder": await draco3d.createEncoderModule(),
            "meshopt.decoder": MeshoptDecoder,
            "meshopt.encoder": MeshoptEncoder,
        });
    await MeshoptDecoder.ready;
    await MeshoptEncoder.ready;

    // Which destinations.
    const collection = db.collection("new-destinations");
    const found = new Map<string, FirebaseFirestore.DocumentSnapshot>();
    const slugs = ONLY.length ? ONLY : SLUGS;
    if (!ONLY.length)
        for (let i = 0; i < TAGS.length; i += 10) {
            const snap = await collection
                .where("tag", "array-contains-any", TAGS.slice(i, i + 10))
                .get();
            snap.docs.forEach((doc) => found.set(doc.id, doc));
        }
    for (const slug of slugs) {
        const snap = await collection.where("slug", "==", slug).get();
        if (snap.empty) console.log(`! no destination with slug "${slug}"`);
        snap.docs.forEach((doc) => found.set(doc.id, doc));
    }
    // Rooms spaces are built on, by how many spaces use each.
    const used = new Map<string, number>();
    if (USED_MIN > 0 && !ONLY.length) {
        const spaces = await db
            .collection("exhibits")
            .select("info.room")
            .get();
        for (const space of spaces.docs) {
            const room = space.get("info.room");
            if (typeof room === "string" && room && !room.startsWith("@@"))
                used.set(room, (used.get(room) || 0) + 1);
        }
        const wanted = [...used].filter(([, count]) => count >= USED_MIN);
        console.log(
            `${spaces.size} spaces use ${used.size} rooms; ${wanted.length} by ${USED_MIN}+ spaces`
        );
        for (const [slug] of wanted) {
            const snap = await collection.where("slug", "==", slug).get();
            snap.docs.forEach((doc) => found.set(doc.id, doc));
        }
    }
    console.log(
        `${found.size} destinations (${APPLY ? "APPLY" : "dry run"})\n`
    );

    // One encode per source file and size, shared by rooms that reuse a file.
    const encoded = new Map<
        string,
        Promise<{ source: number; out: Uint8Array }>
    >();
    const uploaded = new Map<string, Promise<string>>();
    const encode = (job: Job) => {
        const id = `${job.size}:${job.source}`;
        if (!encoded.has(id))
            encoded.set(
                id,
                (async () => {
                    const bytes = new Uint8Array(await download(job.source));
                    const document = await io.readBinary(bytes);
                    const textures = describeTextures(document);
                    if (job.size > 2048 && largestTexture(document) <= 2048)
                        throw Object.assign(
                            new Error(
                                "no texture above 2048, the 2048 copy covers it"
                            ),
                            { skip: true }
                        );
                    await document.transform(...ktx2Steps(job.size));
                    if (!onlyKtx2(document))
                        throw new Error("some textures did not encode");
                    const out = await io.writeBinary(document);
                    console.log(
                        `    ${mb(bytes.byteLength)} -> ${mb(
                            out.byteLength
                        )}  (${
                            job.size
                        }) textures ${textures} -> ${describeTextures(
                            document
                        )}  ${job.source.slice(0, 90)}`
                    );
                    return { source: bytes.byteLength, out };
                })()
            );
        return encoded.get(id);
    };

    const updated = new Map<string, Record<string, string>>();
    let made = 0;
    let failed = 0;
    let skipped = 0;
    let before = 0;
    let after = 0;
    for (const doc of found.values()) {
        const data = doc.data() as any;
        const name = data.slug || doc.id;
        const inUse = (used.get(data.slug) || 0) >= USED_MIN && USED_MIN > 0;
        if (
            !inUse &&
            !STATUSES.includes("all") &&
            !STATUSES.includes(data.status)
        ) {
            console.log(`- ${name}: status ${data.status}, left alone`);
            continue;
        }
        const withHigh =
            [...SLUGS, ...ONLY].includes(data.slug) ||
            (data.tag || []).some((tag: string) => HIGH_TAGS.includes(tag));
        const jobs = destinationJobs(data, withHigh);
        if (!jobs.length) {
            console.log(`= ${name}: has every copy`);
            continue;
        }
        console.log(
            `> ${name} (${data.status}${
                used.get(data.slug) ? `, ${used.get(data.slug)} spaces` : ""
            }): ${jobs.length} to make`
        );
        for (const job of jobs) {
            const label = [...job.at, job.key].join(".");
            try {
                const { source, out } = await encode(job);
                if (out.byteLength > source && SKIP_LARGER) {
                    skipped++;
                    console.log(
                        `    ${label}: skipped, bigger than its source`
                    );
                    continue;
                }
                made++;
                before += source;
                after += out.byteLength;
                if (!APPLY) {
                    console.log(`    ${label}: would upload`);
                    continue;
                }
                const id = `${job.size}:${job.source}`;
                if (!uploaded.has(id))
                    uploaded.set(
                        id,
                        uploadModel3D(
                            out.slice().buffer,
                            `${name}-${job.key.replace(/_/g, "-")}`
                        )
                    );
                const url = await uploaded.get(id);
                await doc.ref.update(
                    new admin.firestore.FieldPath(
                        ...(job.at.length ? job.at : []),
                        "paths",
                        job.key
                    ),
                    url
                );
                const changes = updated.get(doc.id) || {};
                changes[JSON.stringify([...job.at, "paths", job.key])] = url;
                updated.set(doc.id, changes);
                console.log(`    ${label}: ${url}`);
            } catch (error) {
                if (error?.skip) {
                    skipped++;
                    console.log(`    ${label}: skipped, ${error.message}`);
                    continue;
                }
                failed++;
                console.log(`    ${label}: FAILED ${error?.message || error}`);
            }
        }
    }
    console.log(
        `\n${made} copies ${
            APPLY ? "made" : "encoded"
        }, ${skipped} skipped, ${failed} failed; ` +
            `sources ${mb(before)}, copies ${mb(after)}`
    );

    if (APPLY && updated.size) {
        // The landing reads the active catalog from a snapshot; patch it in
        // place and bump its version so the CDN copy refreshes now.
        const chunks = await db
            .collection("caches")
            .doc("active-destinations-snapshot")
            .collection("chunks")
            .get();
        for (const chunk of chunks.docs) {
            const destinations = chunk.data()?.destinations;
            if (!Array.isArray(destinations)) continue;
            let changed = false;
            for (const destination of destinations) {
                const changes = updated.get(destination?._id);
                if (!changes) continue;
                for (const [where, url] of Object.entries(changes)) {
                    const keys: string[] = JSON.parse(where);
                    let target = destination;
                    for (const key of keys.slice(0, -1))
                        target = target[key] = target[key] || {};
                    target[keys[keys.length - 1]] = url;
                }
                changed = true;
            }
            if (changed) await chunk.ref.update({ destinations });
        }
        await db
            .collection("caches")
            .doc("active-destinations-meta")
            .set({ v: Date.now() }, { merge: true });
        console.log(
            "Catalog snapshot patched and version bumped. A room page may keep its cached destination for up to 30 minutes."
        );
    }
}

if (require.main === module)
    main().then(
        () => process.exit(0),
        (error) => {
            console.error(error);
            process.exit(1);
        }
    );
