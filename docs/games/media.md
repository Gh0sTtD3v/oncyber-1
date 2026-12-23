# Camera and microphone

A game's frame cannot open the visitor's camera or microphone. It is
sandboxed, its permissions say `camera 'none'; microphone 'none'`, and
`pnpm games:check` fails a build that calls `getUserMedia`
([voice-chat.md](voice-chat.md)). **The page owns both.** A game that needs
them (a face that mirrors the visitor's, a sound-reactive toy) declares it,
asks, and is handed what it needs while the visitor shares.

Not yet for a game you publish with `npx oncyber publish`: the site keeps
`page.media` only for a game of the site's own, so for any other game every
ask answers `unavailable` ([publishing.md](publishing.md), "Not yet"). Make
the game work without it.

Three things can be asked for:

-   `face`: the page tracks the visitor's face (MediaPipe's face
    landmarker, on the page) and hands the game what it reads, 52
    expression weights and the head's pose, about 30 times a second. **The
    game never gets the picture.** Prefer it to `camera` whenever a face is
    what the game needs: it costs the game nothing to load, and it asks less
    of the visitor.
-   `camera`: the picture, as frames.
-   `microphone`: the sound, as samples.

## The short version

The frame can't open either; the page owns them. Declare `page.media`
(`"face"`, `"camera"`, `"microphone"`) in `game.json`, then ask from a
button and read what the page hands over. For a face, ask for `face`: the
page tracks it and the game gets expression weights and head pose, never
the picture.

```js
import { connectMedia } from "@oncyber/game-runtime/media";

const media = connectMedia();
media.onFace((face, at) => {}); // { shapes: { jawOpen, ... }, matrix } or null
media.onCameraFrame((frame, at) => {}); // ImageBitmap, closed after the call
media.onMicrophone((samples, rate, at) => {}); // mono Float32Array
button.onclick = () => media.ask({ face: true });
```

-   Not yet for a game you publish: the page keeps `page.media` only for a
    game of the site's own, so for yours `media.ask()` answers
    `unavailable`. Design the game to work without it.

## Declare it

In `game.json`, under `page`:

```json
"page": { "media": ["camera"] }
```

Any of `"face"`, `"camera"` and `"microphone"`. The page asks for nothing a
game leaves out of `page.media`; an ask for it answers `unavailable`.

## Ask and read

```js
import { connectMedia } from "@oncyber/game-runtime/media";

const media = connectMedia();
media.onState(({ face }) => showCameraButton(face)); // off, asking, on, denied, unavailable
media.onFace((face, at) => face && wear(face.shapes, face.matrix)); // null: no face in view
media.onCameraFrame((frame, at) => draw(frame)); // an ImageBitmap
media.onMicrophone((samples, rate, at) => meter(samples)); // mono Float32Array
button.onclick = () => media.ask({ face: { fps: 30 } });
```

-   Ask from something the visitor did (a button), not on load.
-   A face reading's `shapes` are MediaPipe's blendshape names
    (`eyeBlinkLeft`, `jawOpen`, `mouthSmileRight`, `browInnerUp`,
    `eyeLookOutLeft`, ...); Left and Right are the visitor's own, so a
    mirrored avatar takes Left on its right. `matrix` is 4 by 4, column by
    column, from the face's space to the camera's, in centimetres.
-   `face: { body: true }` adds `body.shoulders` to each reading while both
    shoulders are in view: `left` and `right` (the visitor's), each
    `[x, y, z]` in metres from the middle of the hips, in the camera's axes
    (x to the picture's right, y up, z toward the camera). The page runs
    MediaPipe's pose tracker for it, at most 15 times a second; still no
    picture reaches the game.
-   A frame is yours during the call only: it is closed after the handlers
    run. Draw it or copy it there.
-   `width` is at most 1280 and `fps` at most 60; the page keeps to both,
    and never sends a frame larger than the camera's own.
-   `media.stop()` stops both. The visitor can stop from the page at any
    time; `onState` says so.
-   Run alone (the game's dev server opened by itself) there is no page:
    an ask answers `unavailable`. Open it in the page instead:
    `/games/<id>?dev=<port>` ([live.md](live.md)).

## What the page does

-   On the first ask of a visit, a panel over the game: "<Game> would like
    to use your camera", with Allow and Not now. For `face` alone it adds
    that the picture stays on the page. The panel holds game input while open.
    Later asks in the same visit go straight to the browser.
-   While anything is shared, a bar at the top says so, with Stop.
-   It stops when the game asks, when the visitor stops, when the frame
    loads another document, and when the visitor leaves the page.

## Messages

All `oncyber:game:<kind>`, listed in `games/runtime/messages.json`:

| From | Kind               | Data                                                                             |
| ---- | ------------------ | -------------------------------------------------------------------------------- |
| game | `media-ask`        | `{ camera: { width, fps } \| null, microphone: boolean, face: { fps } \| null }` |
| game | `media-stop`       | none                                                                             |
| page | `media`            | `{ state: { camera, microphone, face } }`, each one of the states above          |
| page | `face`             | `{ face: { shapes, matrix } \| null, at }`                                       |
| page | `camera-frame`     | `{ frame: ImageBitmap, at }`, transferred                                        |
| page | `microphone-audio` | `{ samples: Float32Array, rate, at }`, 1024 samples at a time, transferred       |

The page's side is `frontend/features/games/media/` (`gameMedia.ts` holds
the rules, `useGameMedia.tsx` the panel and the streams, `faceTracker.ts`
the tracking); the game's is
`games/runtime/src/media.ts`.
