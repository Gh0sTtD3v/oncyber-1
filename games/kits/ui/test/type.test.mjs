import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const kit = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(kit, "../../..");
const shelf = join(kit, "type");
const faces = readdirSync(shelf, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
const read = (path) => readFileSync(path, "utf8");

test("the shelf holds faces, each a stylesheet and a folder", () => {
    assert.ok(faces.length >= 6, String(faces.length));
    const sheets = readdirSync(shelf)
        .filter((name) => name.endsWith(".css"))
        .map((name) => name.slice(0, -4))
        .sort();
    assert.deepEqual(sheets, faces);
});

for (const name of faces) {
    const folder = join(shelf, name);
    const css = read(join(shelf, `${name}.css`));
    const credit = JSON.parse(read(join(folder, "credit.json")));

    test(`${name}: its stylesheet names files that are there, and nothing else is`, () => {
        const named = [...css.matchAll(/url\("\.\/([^"]+)"\)/g)].map(
            (match) => match[1]
        );
        assert.ok(named.length >= 1);
        for (const file of named) {
            assert.ok(file.startsWith(`${name}/`), file);
            assert.ok(existsSync(join(shelf, file)), file);
        }
        const fonts = readdirSync(folder).filter((file) =>
            file.endsWith(".woff2")
        );
        assert.deepEqual(
            fonts.sort(),
            named.map((file) => file.slice(name.length + 1)).sort()
        );
        // One family, said the same way in every rule.
        const families = new Set(
            [...css.matchAll(/font-family: "([^"]+)";/g)].map((m) => m[1])
        );
        assert.equal(families.size, 1);
        // Small enough to ship: a face is one or two files of a few kB.
        for (const file of fonts)
            assert.ok(
                readFileSync(join(folder, file)).length < 64 * 1024,
                `${file} is too large for a game's first load`
            );
    });

    test(`${name}: its licence travels with it and reserves no name`, () => {
        const licence = read(join(folder, "OFL.txt"));
        assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1/);
        const [copyright] = licence.split(/\r?\n/);
        assert.match(copyright, /^Copyright /);
        // A reserved name would forbid shipping a subset under that name.
        assert.doesNotMatch(copyright, /Reserved Font Name/i);
    });

    test(`${name}: its ready credit is one the check accepts`, () => {
        const { allowed } = JSON.parse(read(join(repo, "games/licenses.json")));
        assert.ok(credit.license in allowed, credit.license);
        assert.equal(credit.kind, "font");
        assert.match(credit.source, /^https:\/\//);
        assert.match(credit.author, /Project Authors$/);
        assert.match(
            credit.licenseFile,
            /^licenses\/[A-Za-z0-9]+-OFL-1\.1\.txt$/
        );
        // The build names each file `<name>-<hash>.woff2` under assets/.
        for (const file of readdirSync(folder).filter((f) =>
            f.endsWith(".woff2")
        )) {
            const built = `assets/${file.replace(
                /\.woff2$/,
                ""
            )}-Ab12Cd34.woff2`;
            assert.ok(
                credit.files.some((pattern) =>
                    new RegExp(
                        `^${pattern
                            .split("*")
                            .map((part) =>
                                part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
                            )
                            .join("[^/]*")}$`
                    ).test(built)
                ),
                `${built} is not covered by ${credit.files}`
            );
        }
    });

    test(`${name}: the guide offers it`, () => {
        assert.ok(
            read(join(repo, "docs/games/interface.md")).includes(
                `type/${name}.css`
            ),
            `docs/games/interface.md does not list type/${name}.css`
        );
    });
}
