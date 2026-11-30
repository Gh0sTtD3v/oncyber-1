// The hall's plan (src/layout.js) as JSON, for scripts/hall.py.
import * as layout from "../src/layout.js";

const plain = {};
for (const [name, value] of Object.entries(layout))
    if (typeof value !== "function") plain[name] = value;
process.stdout.write(JSON.stringify(plain));
