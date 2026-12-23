// Read only the aggregate dev table. No site login, query key or visitor rows.
import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PACKED, sdk } from "./paths.mjs";

const invalid = () => {
    throw new Error(
        "Expected the dev 'Multiplayer by release' table as CSV or JSON. Check the columns and export again."
    );
};

// The only fields in this table are slugs, counts and nullable numbers. Accept
// quoted cells, but reject free text, multiline fields and raw event exports.
function rows(text) {
    text = text.trim();
    if (/^[\[{]/.test(text)) {
        let data;
        try {
            data = JSON.parse(text);
        } catch {
            invalid();
        }
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.columns) && Array.isArray(data.results))
            return data.results.map((row) => record(data.columns, row));
        invalid();
    }
    const [header, ...lines] = text.split(/\r?\n/);
    const cells = (line) =>
        line.split(",").map((cell) => {
            const value = cell.trim().replace(/^"([^"]*)"$/, "$1");
            if (value.includes('"')) invalid();
            return value;
        });
    const columns = cells(header);
    return lines.map((line) => record(columns, cells(line)));
}

function record(columns, values) {
    if (
        !Array.isArray(values) ||
        columns.length !== values.length ||
        new Set(columns).size !== columns.length
    )
        invalid();
    return Object.fromEntries(columns.map((key, i) => [key, values[i]]));
}

function count(value, nullable = false) {
    if (nullable && [null, "", "null", "(null)", "\\N"].includes(value))
        return null;
    if (typeof value === "string" && /^\d+(?:\.0+)?$/.test(value))
        value = Number(value);
    if (!Number.isSafeInteger(value) || value < 0) invalid();
    return value;
}

function measurement(row) {
    const mp = {};
    for (const key of [
        "windows",
        "measuredWindows",
        "intervals",
        "lateIntervals",
        "drops",
        "windowsWithDrops",
        "recoveries",
    ])
        mp[key] = count(row[key]);
    for (const key of ["medianWindowP95Ms", "recoveryMaxMs"])
        mp[key] = count(row[key], true);
    if (
        !mp.windows ||
        mp.measuredWindows > mp.windows ||
        mp.windowsWithDrops > Math.min(mp.windows, mp.drops) ||
        mp.measuredWindows > mp.intervals ||
        mp.lateIntervals > mp.intervals ||
        Boolean(mp.intervals) !== Boolean(mp.measuredWindows) ||
        Boolean(mp.drops) !== Boolean(mp.windowsWithDrops)
    )
        invalid();
    mp.lateShare = mp.intervals ? mp.lateIntervals / mp.intervals : null;
    return mp;
}

export async function readExport(path, id) {
    const file = statSync(path);
    if (!file.isFile() || file.size > 1024 * 1024) invalid();
    const table = rows(readFileSync(path, "utf8"));
    if (!table.length || table.length > 500) invalid();
    if (PACKED) await import("./register.mjs");
    const { multiplayerFindings, FIELD_BUDGETS } = await import(
        pathToFileURL(sdk("frontend/features/games/health/healthFindings.ts"))
            .href
    );
    const releases = [];
    for (const row of table) {
        if (
            row?.gameEnvironment !== "dev" ||
            typeof row.game !== "string" ||
            !/^[a-z0-9][a-z0-9-]{0,62}$/.test(row.game) ||
            typeof row.release !== "string" ||
            !/^[a-zA-Z0-9._-]{1,64}$/.test(row.release)
        )
            invalid();
        if (row.game !== id) continue;
        if (releases.some((r) => r.release === row.release)) invalid();
        const multiplayer = measurement(row);
        releases.push({
            release: row.release,
            multiplayer,
            findings: multiplayerFindings(multiplayer),
        });
    }
    if (!releases.length)
        throw new Error(
            "This game has no rows in the export. Check the game ID and sample coverage."
        );
    return {
        source: "dev-export",
        id,
        current: null,
        budgets: FIELD_BUDGETS,
        releases,
        ...(table.length === 500 && {
            error: "The export reached its 500-release limit. Other releases may be missing.",
        }),
    };
}
