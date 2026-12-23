# Multiplayer for walking worlds, matches and physics

Decide what a visitor who arrives **halfway through** needs to see. Start
with the smallest row that covers that state. A park can use all three in
different places.

| What visitors share                               | Who decides                                        | What to send                                                                                      |
| ------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Walking and gestures                              | Each visitor controls their own avatar.            | Keep the starter's pose sender and avatar kit.                                                    |
| Seats, turns, timers and scores in a party        | One active member runs the rules.                  | Send requests to that member and compact snapshots to everyone.                                   |
| A party's rolling ball or colliding bodies        | The room steps a physics scene.                    | Send player inputs and draw the room's bodies with the physics kit.                               |
| A match between whoever is here (a race, a round) | The room gathers players and starts them together. | Use `createMatchmaker` ([matchmaking.md](matchmaking.md)); it works for independent visitors too. |

The SDK in this checkout includes `createPoseSender`, `peerTiming` and
`followPartyPhysics`. Check your installed SDK's exports before using them.
Projects bundle their SDK. Rebuild an older game to pick up new kit code.

## A shared place

Use `--experience` for a walkable place. A published `"format": "world"`
with `party.shared` can show other independent visitors. Visitors arriving
as a party have a separate room. The public pose list is a nearby view
and can shrink when a player walks away. Use the roster for membership.
The page prioritizes nearby avatars for the kit's 32 slots. A half-metre
margin keeps models from swapping repeatedly at the boundary. This saves
rendering work on the client. The room still broadcasts poses to everyone.
The standard public room does **not** grant the party match or physics
channels. Do not promise shared objects between independent guests on the
strength of seeing each other's avatars. Independent guests can still play
each other: a matchmaking table ([matchmaking.md](matchmaking.md)) gathers
whoever joins and gives them a channel of their own for that match.

Both starters already have this wiring. Keep one sender per local visitor.
Use the actual body after movement and collision resolution. Cosmetic
bobbing, camera shake and the camera's look direction belong in rendering.

```js
import { createPoseSender, peerTiming } from "@oncyber/avatar-kit";

// Once, inside createGame. The host already owns the page connection.
const send = createPoseSender((pose) => bridge.pose?.(pose));
bridge.peers = (players) => kit.setPeers(players);

// During update(seconds), after placing the visitor.
kit.self.motion = motion;
send(kit.pose(feet, bodyYaw));
kit.update(seconds, camera);

// Optional, on demand. No per-frame logging.
const peer = kit.others.get(sessionId);
if (peer) console.table(peerTiming(peer.samples));
```

Set `heading: Math.PI` for a walker whose zero looks down −Z, as in the
starter. A +Z walker uses zero. Walking turns with travel. For independent
facing, set `peerFacing: "pose"` on the kit, or add `strafe: true` to a
particular received row before `setPeers`. Preserve all the other fields.
For a rider, share the seat assignment and ride phase through game state.
Place their model on the same moving seat on every screen.

The kit interpolates on its own clock. Apply no second smoothing pass.
Finish a short confirmed stride during a gap, then hold idle. Use the
authoritative game state for collisions and scores. Keep jumps, emotes
and seat poses out of velocity prediction.

`peerTiming` measures recent walking intervals only. `maxGapMs` is the
largest receipt gap. `jitterMs` averages the absolute difference between
receipt and room intervals. It is null without usable stamps. Neither
measures ping. Compare these with render frame times and matching
simulation ticks before blaming the network.

## Moderators

The page's Users list is the People panel a gallery has, and a game does
nothing for it. In a game's room the moderators are Oncyber's own, named
by the room's server from the signed-in account. From a person's menu a
moderator can mute or remove them, and from their own row take everyone
to another world: each visitor gets five seconds to stay. The game is not
told; a removed visitor's frame is closed like any other exit.

## A match with a single decision maker

Use the starter's `bridge.link`. Choose active player IDs from the roster,
excluding spectators. On each roster change, use
`matchAuthority(roster, playerIds)` from `@oncyber/game-runtime/roster`.
Check `roster.online` and a nonempty authority before acting.

1. A guest asks for a seat or action with
   `link.channel.event({ round, request, seat }, authority)`. Use a unique
   request number per player and round. The local authority runs its own
   request through the same rules. The room does not echo a sender's packet.
2. The authority validates sender, active seat, round, range and duplicates.
   It resolves simultaneous requests once. Broadcast a compact full
   snapshot with `link.channel.state(snapshot)` and call
   `link.channel.pump()` in update. Keep the round, tick, owners, score,
   remaining time and last accepted request numbers recoverable.
3. Accept snapshots only from the current authority. Ignore stale rounds
   and ticks. A late join, rejoin or handover needs a fresh snapshot even
   when nobody moves. On a handover continue the last accepted state.
   Decide what to do if no state survived. A relay alone stores no history.
4. Bind scores and seats to the roster member ID. Resolve the current
   avatar via the member's session, which changes on reconnect. Watch
   `link.channel.stats` for dropped, limited and stale packets. The channel
   keeps only the newest queued state and has a bounded event queue.
   Repeat unanswered requests with the same ID and acknowledge in state.

A local save and a live match are separate. Persistent competitive rankings
need a trusted result service. Member-run matches are suitable for casual
play. See [party.md](party.md) for seats and limits.

## When motion changes the outcome

A scripted carousel can run from a shared start tick and phase. A ball
whose bounces affect play benefits from [party physics](physics.md).
Start one scene at an explicit round start. Draw from the synchronized
copy. Count contacts once from accepted room ticks. Send a score snapshot
so a late arrival never needs to replay old collisions. The room enforces
physics limits and seats. Game rules such as which paddle a player owns
still need enforcement for competitive play.

## Before calling it multiplayer

-   Run `npx oncyber check --only party` for the simulated party flow. Record
    this separately from a network test. A simulated roster cannot verify
    two sockets, physical input or the hosted service.
-   Open two independent sessions in the same room. Record the room type,
    client builds and transport. Walk, sprint, reverse, stop, jump and
    teleport. Repeat with uneven delivery, a pause and a slow renderer.
    Check the other avatar's feet, facing, final location and idle clip.
-   Race for one seat. Join after a score. Drop the authority, reconnect,
    then leave. Compare the owner, round and score on both sides. Verify
    the spectator cannot act and a returning player cannot duplicate rewards.
-   For physics, join during a bounce, then change hosts. Check matching
    positions at the same tick, one scored contact, no restart and cleanup
    on stop. Try an unavailable room and confirm the solo path still works.
-   Report which tests were simulated, loopback, hosted or skipped. Include
    crowd size and device. Two visitors cannot establish capacity.
