# Matchmaking: gather players, count down, start together

For coding agents building or changing a game. Use this when people who
are in the same room should be able to start a match with each other: the
whole game, or one part of it (a boat race inside a park).

## The short version

```js
import { createMatchmaker } from "@oncyber/game-runtime/matchmaking";

const boats = createMatchmaker({ activity: "boats", min: 2, max: 5 });
boats.on("change", (state) => drawLobby(state)); // who is in, time left
boats.on("start", ({ members, seed }) => startRace(members, seed));
boats.on("end", ({ why, result }) => showResults(why, result));
boats.on("data", ({ from, kind, data }) => applyPacket(from, data));

boats.join(); // sit at the table gathering now, or open one

// every frame
boats.channel.state(myBoat); // the newest value wins
boats.update();
```

-   The first to join opens a table and a countdown starts (15 seconds
    unless you pass `countdown`, 3 to 60). Everyone who joins before it
    ends is in the match. A full table starts early.
-   The room's server keeps the count and starts the match, so every
    player sees the same number and the same start. `state.seed` is the
    same number for every player of one match: use it for anything random
    that all of them must agree on.
-   A table that never reaches `min` players ends with `why: "alone"`.
    That is the cue to play solo. So is `"offline"`: the page or the room
    is not answering.
-   Leave out `activity` to match for the game itself. Give each part of a
    bigger world its own name (`"boats"`, `"cans"`): their tables are
    separate, and a visitor sits at one at a time.
-   It works in any game room: everyone at a shared world's link, or a
    party's own room. Nobody needs to have travelled together.
-   Call `update()` every frame from the moment the matchmaker exists,
    not only during a match. While the page is still loading it asks the
    room again until it gets its first answer, so `state.online` and
    `state.waiting` fill in by themselves: don't ask again on a timer.
-   Don't build matchmaking, a countdown or a lobby protocol of your own.

## What the state says

`boats.state` is replaced on every change:

| Field                    | Meaning                                                               |
| ------------------------ | --------------------------------------------------------------------- |
| `phase`                  | `"idle"` (not at a table), `"gathering"` (counting down), `"playing"` |
| `members`                | Who is at your table: `{ id, session, name, pfp, avatarUrl, state }`  |
| `self`, `host`, `isHost` | Your id, the host's, and whether that is you                          |
| `seed`                   | The match's shared number; 0 before the start                         |
| `open`                   | Gathering with no countdown, until enough players are in              |
| `waiting`                | While idle: `{ count, max, names, open }` of the table others are at  |
| `playing`, `busy`        | While idle: how many are in a match, and that no table can open yet   |
| `display`                | While idle, an optional public snapshot `{ table, value }`             |
| `online`                 | False until the room has answered                                     |

`boats.secondsLeft()` is the whole seconds left on the countdown, your
table's or the one others are waiting at. `boats.elapsed()` is the time
since the start in milliseconds. A member's `id` stays the same through a
dropped connection: key lanes and scores by it. Their `session` is their
id among the `peers` the page sends, so you can tell whose avatar is whose.

A good waiting screen says who is in and how long is left ("2 players
joined, starting in 9"), and lets the visitor leave. Show the same line to
visitors who have not joined yet (`state.waiting`), with the way in.

## Playing

Members send each other small packets through `boats.channel`, which is
the match channel of `docs/games/party.md` scoped to the table:
`channel.state(value)` for what is replaced by the next one (a boat's
place), `channel.event(value)` for what must each arrive (a bump, a
finish). The limits are the same: about 30 packets a second, 1200
characters each. Packets reach the table's members and nobody else.

Decide who rules on what. The usual split for a race: every player moves
their own boat and sends it, and the host decides the finishing order.
One player is the host at a time (the earliest arrival still there);
`change` fires when it moves on.

The host ends the match for everyone with `boats.end(result)`: a small
JSON value (1000 characters) every member gets in `end`. Put the final
scores in the result: it is what everyone is sure to get. What the host
put on the channel in the same frame is sent first (`end` and `leave`
send the waiting events and the newest state at once), but a packet is
still a packet and may be lost. A match also
ends when everyone has left (`"empty"`) or after 15 minutes
(`"timeout"`). The host may start before the countdown ends with
`boats.start()`, once `min` players are in.

A member whose connection drops during a match is marked `"away"` and
their place is held for 20 seconds. Say what happens to their boat
meanwhile. Before the start a drop is simply a leave.

## Showing a board to spectators

For a non-parallel match, the current host can share a short public
position. Anyone in the room watching that activity can see it, including
late arrivals. Keep private information out of it. The room never sends
the players' channel packets, hands or results to spectators.

```js
// At the start, after a move, and on taking over as host.
if (board.state.isHost) board.display(encodePosition(position));

board.on("change", ({ phase, display }) => {
    if (phase !== "idle") return;
    if (!display) return clearSpectatorBoard();
    const view = decodeAndValidatePosition(display.value);
    if (view) drawSpectatorBoard(display.table, view);
});
```

Send a complete position of 1–256 printable ASCII characters, including
spaces. Treat it as untrusted data for drawing only. A spectator stays
idle and never needs to join a table or submit a move. Show a neutral
board if the host, page or room does not support a display.

`display()` returns whether the SDK sent the request. Delivery is not
acknowledged. Updates share the page and room budget of five table
requests per second. Send only on changes. The room skips duplicates,
combines updates within 250 ms and clears the display at the end. On
`end()` it forwards the final pending position before clearing. Each
match has its own table id, so reset spectator animations on a new id.

## Options

| Option      | Default | Meaning                                                               |
| ----------- | ------- | --------------------------------------------------------------------- |
| `activity`  | `""`    | The part of the game; lowercase letters, digits, `-`                  |
| `min`       | 2       | Fewest players a match starts with (1 allows solo)                    |
| `max`       | 8       | Most players at the table, up to 8                                    |
| `countdown` | 15      | Seconds from the first join to the start                              |
| `parallel`  | false   | Let another table gather while one plays                              |
| `open`      | false   | Wait for `min` players with no time limit                             |
| `voice`     | none    | `"group"` or `"private"`: players share a voice group while they play |

With `open`, there is no countdown: the table waits until `min` players
are in, however long that takes, then starts three seconds later. Use it
for a seat someone takes and waits in, like a chess board: the first
player sees `state.open`, everyone else sees `state.waiting` with their
name ("Play against Ada"). Leaving the seat closes the table.

With `voice: "group"`, the players of a match hear each other clearly
wherever they are while it plays (a boat's crew across the river), and
hear everyone else as a murmur; `"private"` hears nobody else. They go
back to the room's usual voice when it ends ([voice-chat.md](voice-chat.md)).

Without `parallel`, one match of an activity runs at a time and others
see `busy` until it ends. Turn it on when two groups can play side by
side without getting in each other's way.

## Trying it without a room

Outside Oncyber's page the same rules run in memory for one player, so a
game behaves the same in `oncyber dev`. For a test with several players:

```js
import {
    createLocalTables,
    createMatchmaker,
} from "@oncyber/game-runtime/matchmaking";

const room = createLocalTables();
const ada = createMatchmaker({ transport: room.connect("Ada") });
const bo = createMatchmaker({ transport: room.connect("Bo") });
```

That proves your game's rules. It is not a network test: try a real match
with two browsers before you call it done.

## Messages

`table` from the game is `{ op, ... }` with `op` one of `join`, `leave`,
`start`, `end`, `sync`, `display`. A public snapshot uses
`{ op: "display", activity, table, value }`. To the game it is `{ state }`. `table-data` is
`{ data, to? }` from the game and `{ from, data }` to it. `table-limit`
is `{ dropped }`: packets of this game's that broke the channel's limits.

The rules are one file, `games/runtime/src/tables.ts`, which the room's
server runs as a copy; the page's half is
`frontend/features/games/room/gameTables.ts`.
