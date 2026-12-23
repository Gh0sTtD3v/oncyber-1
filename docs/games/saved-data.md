# Saved data

How a game keeps anything between visits. Written for whoever is building
the game, person or coding agent. The game runs in a sandboxed frame with no
storage of its own, so the page keeps its values and the game asks for them.

## The short version

The frame has no storage: the page keeps what a game saves. Declare each
key in `game.json` → `saved` with a scope, a `stateVersion`, a size limit
and a `sample`, then read and write it in the host with `connectSavedData`
(`@oncyber/game-runtime/saved`). The starter keeps one key, the visitor's
best round:

```json
"saved": {
    "best": { "scope": "visitor", "stateVersion": 1, "maxBytes": 64, "sample": { "caught": 12 } }
}
```

```js
// src/host.js, before page.hello()
const saved = connectSavedData({ namespace: "<id>", declared: manifest.saved });
// ...and in the host's call(), so the game can ask by name:
if (capability === "saved" && operation === "get") {
    const read = await saved.get(value?.key); // never throws
    return { value: read.value, outcome: read.outcome };
}
if (capability === "saved" && operation === "set")
    return (await saved.set(value?.key, value?.value)).ok;

// src/game.js, with "saved" in runtime.capabilities
const answer = await services.call("saved", "get", { key: "best" }, signal);
```

-   Read a key before you write it, and treat what comes back as input: a
    save can be missing, from an older version, or `unavailable`. Never
    write over a value that only failed to load.
-   A published game keeps each visitor's own values and nothing shared:
    `visitor` keys only, 8 at most, 16 KiB each. Signed in, they follow the
    account to every device; a guest's stay in that browser. The check
    fails any other key (`SAVED_NOT_KEPT`).
-   The page learns a game's keys when it is published. A new key works
    after the next `npx oncyber publish`, not in a live draft.
-   Never save sound settings or results.

## The rule

**Declare every key. Saved values are plain JSON with a version.**

1. Every value a game saves has a name declared in `game.json` under
   `saved`, with a scope, a `stateVersion` and a size limit. A key that is
   not declared is refused, by the game's own runtime, the page and the server.
2. A value is plain JSON: objects, arrays, strings, finite numbers, booleans.
   No dates, maps, class instances or `undefined`. Sixteen levels deep at most.
3. When the shape of a value changes, add 1 to the key's `stateVersion`, add
   a `migrate` case that converts the previous version, and list a save from
   the previous version under `old` so the check boots the game with it.
4. Read a key before you write it, and treat whatever comes back as input:
   a save can be missing, from another version, or (for shared keys) written
   by someone else. Fall back to defaults field by field; never throw.

## Declare

```json
{
    "name": "ACE! Tennis",
    "saved": {
        "settings": {
            "scope": "visitor",
            "stateVersion": 1,
            "maxBytes": 256,
            "sample": { "difficulty": "rookie", "games": 3 },
            "old": [
                {
                    "stateVersion": 0,
                    "value": "{\"difficulty\":\"ace\",\"games\":1}",
                    "expect": "migrated"
                }
            ]
        },
        "tally": {
            "scope": "game",
            "stateVersion": 1,
            "maxBytes": 64,
            "sample": { "matches": 1 }
        }
    }
}
```

| Field          | Meaning                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| key name       | Lowercase letters, digits and dashes, starting with a letter, 32 characters at most. Sixteen keys at most. |
| `scope`        | `visitor`, `party` or `game` (below).                                                                      |
| `stateVersion` | A whole number from 1: the shape the game writes today.                                                    |
| `maxBytes`     | Limit on the value's JSON in UTF-8 bytes. At most 256 KiB for `visitor`, 64 KiB for `party` and `game`.    |
| `sample`       | A value the game really saves. The check saves it and reads it back; the game must boot with it.           |
| `old`          | Saves from earlier versions: `{ stateVersion, value, expect? }`, `expect` being `"migrated"` or `"reset"`. |

Where the page learns a game's keys depends on where the game lives:

-   **A game in its own folder** (made with `oncyber new`): nothing more to
    do. Each `npx oncyber publish` sends `game.json`, and the page answers
    for the keys that release declares
    ([Published games](#published-games)).
-   **A game being made in a checkout** (`games/<id>/`, from
    `pnpm games:new`): `node scripts/games/saved-data.mjs sync` writes its
    keys to `frontend/features/games/saved/savedData.declared.json`, the
    one place the page and the server learn a catalogued game's keys. The
    file is empty as committed, since no game is kept in the repository,
    and the starter's keys are not in it.

## Scopes

| Scope     | One value per       | Kept                                                               | Who can write                  |
| --------- | ------------------- | ------------------------------------------------------------------ | ------------------------------ |
| `visitor` | person              | Signed in: on the server, on every device. Guest: in this browser. | That person                    |
| `party`   | party, for the trip | On the server under the trip id, for a day after the last write    | Signed-in members of the party |
| `game`    | game, shared by all | On the server                                                      | Any signed-in player           |

-   A guest's `visitor` values carry over the first time they sign in: the
    game reads the browser's value and its next save lands on the account.
-   Guests can read `party` and `game` keys but not write them
    (`sign-in-required`). A visitor who came alone has no party (`no-party`).
-   `party` and `game` values are written by other players' games. Validate
    them like any network input: check types and ranges, cap lengths.
-   Shared keys are written **compare-and-set**: a write names the revision
    it read, and loses with `conflict` if someone else wrote first. Use
    `update`, which reads, applies your change and retries.

## Published games

A game published with `npx oncyber publish` is unlisted and nobody at
Oncyber has reviewed it ([publishing.md](publishing.md)), so the page keeps
less for it:

| What                | For a published game                                  |
| ------------------- | ----------------------------------------------------- |
| Scopes              | `visitor` only: each person's own values              |
| Keys                | 8 at most                                             |
| `maxBytes`          | 16 KiB (16384) at most for each key                   |
| A signed-in visitor | Kept on the server for their account, on every device |
| A guest             | Kept in their browser                                 |

-   A `party` or `game` key, a ninth key and a key over 16 KiB are not
    kept: on the published page such a key reads as `unavailable` and never
    saves. `npx oncyber check` says so before you publish
    (`SAVED_NOT_KEPT`), naming the key and why. Shared values are written
    by other players' games, so they wait until games are reviewed.
-   One of Oncyber's own games, published from an account on the site's
    admin list, keeps every scope at the sizes in the tables above
    ([publishing.md](publishing.md#games-of-the-sites-own)).
-   The page learns the keys from the `game.json` of the release on show.
    A new key, a new `stateVersion` or a larger `maxBytes` reaches the page
    with the next `npx oncyber publish`, not with a live draft: a draft
    that uses a key its release does not declare reads `unavailable` until
    you publish.
-   A release that no longer declares a key stops answering for it. What
    was saved under it stays as it was, and is read again by a later
    release that declares the same key.
-   A board everyone sees is a result, not saved data
    ([results.md](results.md)). A published game's results are not
    recorded yet.

## Use

```js
import { connectSavedData } from "@oncyber/game-runtime/saved"; // games/runtime/src/saved.ts
import manifest from "../game.json";

const saved = connectSavedData({
    // A game on the contract speaks `oncyber:game:` and passes no prefix;
    // only an older build passes its own (`prefix: "garden:"`).
    namespace: "ace", // names the values in localStorage standalone
    declared: manifest.saved,
    migrate: {
        // (value saved earlier, the version it was saved at) -> today's shape.
        // Return undefined (or throw) to start fresh.
        settings: (old, from) => (from === 0 ? JSON.parse(old) : undefined),
    },
});

const { value, outcome } = await saved.get("settings"); // value is null when there is nothing usable
await saved.set("settings", { difficulty: "pro", games: 2 });
await saved.update("tally", (tally) => ({
    matches: (tally?.matches ?? 0) + 1,
}));
```

`get` never throws. Its `outcome` says what happened:

| Outcome       | Meaning                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `current`     | Saved at the declared version.                                                                      |
| `empty`       | Nothing saved.                                                                                      |
| `migrated`    | Saved at another version; `migrate` converted it and the converted value was saved back.            |
| `reset`       | Saved at another version and `migrate` had no answer. `value` is null; the old save is left alone.  |
| `unavailable` | The store could not be reached (or the key is undeclared). `value` is null; carry on with defaults. |

`set`, `update` and `remove` resolve to `{ ok: true, revision }` or
`{ ok: false, reason }`, never reject. Reasons: `undeclared`, `invalid`,
`too-large`, `revision-required`, `conflict`, `stale-version` (an older
build writing over a newer save), `no-party`, `sign-in-required`,
`rate-limited` (60 writes a minute per account), `unavailable`. Don't save
every frame: save when something changes.

`stateVersion: 0` is special: it is what a game kept under the fixed keys
`save` and `settings` before declarations existed, handed over as the raw
string. A key with one of those names should migrate from 0.

### In a lifecycle game

Create it before `hello`, next to the page client, and keep it in the host:
the game module has no way to the page, so it reads and writes through a
host service. The starter (`oncyber new`) does this for one key, `best`,
the visitor's best round.

```js
// src/host.js, beside connectPage() and before page.hello()
import { connectSavedData } from "@oncyber/game-runtime/saved";
import manifest from "../game.json";

const saved = connectSavedData({
    namespace: "my-game",
    declared: manifest.saved,
});

// The `call` the host gives the session answers the game's requests.
async function call(capability, operation, value) {
    if (capability === "saved" && operation === "get") {
        const read = await saved.get(value?.key);
        return { value: read.value, outcome: read.outcome };
    }
    if (capability === "saved" && operation === "set")
        return (await saved.set(value?.key, value?.value)).ok;
    throw new Error("HOST_SERVICE_UNAVAILABLE");
}
```

```js
// src/game.js: read once when the game is entered, write when it changes
const answer = await services
    .call("saved", "get", { key: "best" }, signal)
    .catch(() => null);
const caught = Number(answer?.value?.caught) || 0; // what comes back is input
const read = Boolean(answer) && answer.outcome !== "unavailable";

// Later, when a round ends. Never over a best that only failed to load.
if (read && score > caught)
    void services
        .call("saved", "set", { key: "best", value: { caught: score } }, signal)
        .catch(() => {});
```

The name `saved` is the game's own: list it in `game.json` →
`runtime.capabilities`, or the runtime refuses the call before the host
hears it (`CAPABILITY_NOT_GRANTED`, [contract.md](contract.md)). On the
check's `?check=saved` visit the host must not play the scenario, as the
starter's `OWN_VISITS` has it.

For shared keys (`party`, `game`), have the host's service answer
`{ value, revision, outcome }` from `get` and take `ifRevision` in `set`,
and write through one read, change, write loop that tries again when the
revision has moved. Ace does, for the party's format.

Three things are **not** saved data:

-   **Sound.** Don't declare a `muted` or volume key: the page has one sound
    setting for every game ([sound.md](sound.md)).
-   **Results.** A finished match is reported once and the page keeps the
    record and the leaderboard ([results.md](results.md)).
-   **Who is here.** The roster rides in the trip ([party.md](party.md)).
    A `party` key is for what the party decided (Ace: the format picked);
    it is kept under the trip's `id`, the same id the game reads from the
    trip in `enter` and `party`.

Opened on its own (`npx oncyber dev`), the game keeps its values in that
browser's localStorage, under the `namespace`.

## Check

`npx oncyber check` (`pnpm games:check <id>` in this repository) runs a
saved-data stage for any game that declares keys. `npx oncyber check --only
saved` (`node scripts/games/saved-data.mjs check <id>`) runs it alone. It
comes after party, in a browser of its own. The game is opened
with `?check=saved`: its host must not play the scenario on that visit
(skip `runCheck`, as for `check=avatars`). In the same sandbox as the
site, with the page's real rules, answered in the form the game greeted in.
The check talks to the game's saved data through three messages of its own,
which the runtime answers only with `?check` in the address: `saved-probe`
(save or read this key), `saved-probe-result` (what came back) and
`saved-outcome` (what each read the game made on its own turned out to be).
The stage's four parts:

1. **Round trip.** Each key's `sample` is saved through the game, the game
   is reloaded, and the sample must come back. A game that writes a key
   before reading it fails here.
2. **Limits.** A value over `maxBytes`, a write to a shared key with no
   revision and one with a stale revision must all be refused.
3. **Old saves.** The game is booted with each listed `old` save, with a
   version 0 save it cannot parse, and with a save from a future version.
   It must boot with no page errors and report `migrated` or `reset` for
   every key (and match `expect` where given).

Any use of an undeclared key during these boots fails the check, as do a
missing `sample`, a `stateVersion` above 1 with no `old` save from the
version before, and, before the game runs, one of two things by where the
game lives: in this repository, declarations that were not synced; in a
folder of its own, a key a published game cannot keep
([Published games](#published-games)).

Findings: `SAVED_DECLARATION`, `SAVED_NOT_SYNCED` and `SAVED_NOT_KEPT`
(before the game runs), `SAVED_BOOT`, `SAVED_PAGE_ERROR`, `SAVED_UNDECLARED`,
`SAVED_ROUND_TRIP`, `SAVED_LIMIT`, `SAVED_COMPARE_AND_SET`,
`SAVED_OVERWRITE`, `SAVED_OLD_SAVE`. The other visits of the check answer
every read with "nothing saved" and accept every write (a first-time
visitor).

## How it is built

| Path                                                | What it is                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------- |
| `games/runtime/src/saved.ts`                        | The game side: `connectSavedData`, versions and migration, `update`.            |
| `frontend/features/games/saved/savedData.ts`        | The rules every side shares: declarations, JSON and size, compare-and-set.      |
| `frontend/features/games/saved/savedDataBridge.ts`  | The page: answers the game's `saved` messages, picks the store.                 |
| `frontend/features/games/saved/savedDataServer.ts`  | The server rules, inside one transaction.                                       |
| `frontend/features/games/publish/publishedGames.ts` | A published game's keys: read from a release's `game.json`, kept on its record. |
| `frontend/pages/api/_v2/gameSaved/`                 | RPC procedures `savedRead` and `savedWrite` over Firestore.                     |
| `scripts/games/saved-data.mjs`                      | The check stage and `sync`.                                                     |

Messages (`oncyber:game:<kind>`, or `<id>:<kind>` from an older build): the
game posts `saved` `{ request, op: "get" | "set" | "remove", key,
stateVersion?, value?, ifRevision? }`; the page answers `saved-result`
`{ request, ok, entry? | reason }`, where `entry` is
`{ stateVersion, value, revision }`.

On the server, values live in the `gameSaved` collection and per-account
write counts in `gameSavedQuota`, both reached only through the Admin SDK.
Party values carry `expiresAt`; add a Firestore TTL policy on that field to
have them deleted (they are ignored once expired either way).

Where games are hidden, so is what they save: where game pages do
not answer (`gamesPreviewEnabled`, [../games.md](../games.md)), `savedRead`
and `savedWrite` touch nothing and answer as for a game that declared no
keys.
