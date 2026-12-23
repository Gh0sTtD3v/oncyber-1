# An experience, not a game

A place to be together (a hangout, a gallery, a show, a toy) is published
like a game and gets the same page: avatars, parties, voice, chat, the dock.
Start it with `npx oncyber new <id> --experience`, which passes the check as
created. What makes it an experience is in `game.json`:

```json
"format": "world",
"party": {
    "sizes": [1, 8],
    "formats": [
        { "id": "together", "label": "Hang out together", "sizes": [2, 3, 4, 5, 6, 7, 8] },
        { "id": "hangout", "label": "Hang out", "sizes": [1, 2, 3, 4, 5, 6, 7, 8] }
    ],
    "solo": "hangout",
    "shared": "The roof is one place for everyone who comes up.",
    "late": "A member who arrives later steps onto the same roof.",
    "dropped": "Their avatar goes; everyone else carries on.",
    "extra": "Everyone is on the roof together; nobody waits for a seat."
}
```

-   No `results`, no `saved` and no `play`: there is no round to finish.
    The check skips results and the live party match, and still runs the
    rest (arrival, walking, avatars, devices, leaving).
-   **Who sees whom.** With `"format": "world"` and `party.shared`, everyone
    at its link is in one room: each visitor sees the others as their
    avatars, moving where they walk, whether they came with a party or
    alone. You write no networking for it: send your visitor's pose
    (`bridge.pose` in the starter) and draw the `peers` the page sends
    (`kit.setPeers`). Between visitors who are not one party only poses
    travel: the `net` relay and the party's match channel exist only in a
    party's room.
-   **Check visibility before publishing.** Open the same world in two
    separate browser profiles without forming a party. In one profile,
    block the other visitor's avatar download before they join. Walk both
    visitors into view. Each should see the other move, including a moving
    stand-in with a name tag in the profile that blocked the download.
    Let the kit replace the stand-in when the model loads.
-   **How friends get there.** A published experience has no card in the
    lobby yet, so it is reached by its link (and from the homepage, if
    Oncyber's staff pick it). Send your friends the link: everyone who
    opens it is in the one room above.
-   **What everyone should see the same** (the sun, a light show, a song on
    a loop) comes from the wall clock: `Date.now()` modulo the cycle. Clocks
    agree to within a second or so, and nothing is sent. Gameplay timing
    still counts `update(seconds)`.
-   **Your models**: put `.glb` files in `public/models/` and see `docs/games/models.md`. The starter loads one that way.
-   `bot.json` walks around and `scenario.json` checks the arrival: keep
    both true to what the place does (the starter's are examples).

## Walking in both views

The starter arrives in third person. Press Q, click the right stick, or
choose **Switch camera** from the page's More menu. Standalone and older
hosts keep a local **View** button until the host accepts the menu item.
The camera switches without moving the visitor. Keep the local avatar
visible on lobby arrival and departure, and preserve the visitor's walking
choice across temporary ride views. A dedicated first-person scene can
start in that view after arrival and offer the same switch back to follow.

For an existing world, copy the `camera` binding from `game.json` and the
`connectGameMenu` registration from the experience starter's `src/host.js`.
Use [playerView and avatarMotion](locomotion.md#switchable-walking-camera)
in the walking update. Keep [lobby clips](avatar-kit.md#animations) wired
through `services.motion`. The game owns its camera, so an existing build
needs these changes and a republish.

Try two separate presses of Space, Jump or A before landing. In follow
view both the visitor and a friend should see a single flip. Changing
views should preserve heading and the airborne state. For the check,
report `walkingCamera` as `"follow"` or `"first-person"` in `inspect()`,
and send the room pose on both launches even if the visitor stands still.

The avatar check exercises the declared `camera.keyboard` binding in
walkable worlds. It also tests `jump.keyboard` when `locomotion` is
`"lobby"` and `avatars.motion` is not `"own"`. With custom locomotion,
set `avatars.doubleJump` to `true` to run the same two-press test.
