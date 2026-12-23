# Bring an experience you already made

Most people arrive with something that already runs: a three.js scene, a
Vite or plain HTML project, maybe its own player, controls, UI or server.
Don't rewrite it. Move it into a starter that already fits Oncyber, and
keep everything that makes it theirs.

1. **Read their project first.** Find the entry, where the renderer is
   made, the animation loop, how files are loaded, the input listeners,
   the interface (HTML over the canvas), sound, and any networking. Note
   what Oncyber's page already does for them (the table in `docs/games/start.md`): a loading
   screen, sign-in, chat, a mute or full-screen button of their own go.
2. **Ask the person, once, only what you can't tell from the code.** One
   message, each question with the answer you'd pick and why:
    - **Game or experience?** Rounds, scores or a winner make it a game
      (`npx oncyber new <id>`); a place to be makes it an experience
      (`npx oncyber new <id> --experience`).
    - **Avatars.** Use Oncyber's (each visitor arrives as their own avatar,
      with a name tag and the avatar picker, the same as the lobby), or
      keep their own character? Default: Oncyber's, unless the character
      _is_ the experience.
    - **Walking and camera.** The lobby's walk, run, jump and third-person
      camera (`@oncyber/kit-locomotion`), or their own controls? Default:
      the lobby's for a place you walk around; theirs for a vehicle, a
      flight, a puzzle.
    - **Other people.** Everyone at the link together, people who came as
      a party together, or alone? Default: everyone together for a place
      (`"format": "world"` with `party.shared`).
    - **Their own multiplayer, if they have one.** Replace it with
      Oncyber's (poses for everyone, the match channel inside a party),
      or keep their server? A server of their own stays possible: declare
      its host in `game.json` → `network` (https and wss only). Default:
      Oncyber's, so avatars, parties and voice line up.
    - **Things to collect or change** (pickups, doors, scores). Each
      visitor's own, or shared? Default: each visitor's own. Shared works
      only between people in one party (`net` or the match channel);
      between everyone at a link only poses travel.
    - **Their interface.** Keep it, as theirs, with its own typeface (even
      a system one: the "nobody's font" rule is for new interfaces). It
      stays inside the safe areas and loses whatever the page already
      shows.
    - **The name, a one-line tagline and a short description**, if the
      project doesn't say.
      Then go on with the answers; don't stop again for small choices. If no
      answer can come (you run unattended), take the defaults above and say
      which you took when you give them the link.
3. **Make the starter beside their project**: in the folder above
   theirs, `npx oncyber new <id> --experience` (or without the flag for
   a game). The id is usually their folder's name, which is taken there:
   pick `<their-folder>-oncyber` as the id. Then copy their assets
   (models, textures, sounds) into `<id>/public/` (models in
   `public/models/`) and `npx oncyber look` each model there, to see it
   is what they call it. Their code goes in `src/`, not `public/`. Then
   move it in:
    - Imports from a CDN (an importmap, `unpkg`, `esm.sh`) don't load in
      the sandbox: import `three` and the rest from npm, as the starter
      does (`import * as THREE from "three"`).
    - Their scene setup goes in `prepare()` (or `src/world.js`). Keep the
      [WebGPU renderer](contract.md#rendering-with-webgpu) on `graphics.canvas` and
      size it in `resize()` from `graphics.width`, `height`, `pixelRatio`.
    - The body of their animation loop goes in `update(seconds)`. Delete
      their `requestAnimationFrame`: the host owns the clock.
    - Their files go in `public/`, listed in `runtime.assets`, loaded with
      `services.asset(path)`; their `.glb` files with the models kit (made
      KTX2 at build). Credit each one.
    - Their key, mouse and touch listeners become actions in `game.json` →
      `runtime.input`, read from `context.input` and `context.pressed`.
      The starter already binds W A S D, Shift and Space (jump): read
      `runtime.input` first and give their actions other keys, or drop
      the starter's binding they replace.
    - The starter's rooftop (`createWorld` in `src/world.js`), its sky,
      its title card in `src/ui.js` ("A rooftop at sunset") and its
      `cyber.mypinata.cloud` network entry go when their world replaces
      it: keep only what their place uses.
    - Their sounds play into `context.audio.output` (`docs/games/sound.md`).
    - Their HTML interface moves into `index.html` and `src/ui.js`, with
      its own look kept (`src/ui.css`), inside `--oncyber-safe-*`.
    - With Oncyber's avatars and walking, keep the starter's player,
      camera and arrival code and put their world around it; their own
      character can stay as the figure shown for a visitor with no avatar
      (`createFigure` in `src/world.js`). Tell them their camera is now
      the lobby's. With their own avatars or controls, keep theirs and
      drop the starter's.
    - Where visitors arrive (the spawn in `src/game.js`) needs about 6 m
      of ground straight ahead that the walk is not stopped on (what
      `constrain` in `src/world.js` keeps visitors out of): the check walks
      the lobby's walk from there and compares the distance.
    - Their title: the page's header already shows the name, so keep
      their title as part of the place (a sign, a title card) rather than
      a second label at the top.
    - A silent place is fine: take `audio` out of `game.json`'s
      capabilities, and the starter's sound out where it is used
      (`connectGameAudio`, `sound.setTalking` and `audio: sound` in
      `src/host.js`, `createSound` in `src/game.js`, then `src/sound.js`);
      the check then skips its sound stage.
    - The rooftop's sculpture, if their place has none: its file
      (`public/models/sculpture.glb`), its entry in `runtime.assets` and
      its credit in `game.json`, its load in `src/game.js` and the
      `sculpture` that `inspect()`, `bot.json` and `scenario.json` check.
      Have those check something of theirs instead.
    - Drop what the starter has that their place doesn't (the rooftop's
      golden-hour sign and its Cinzel typeface: the host's font import,
      its credit and its licence file), and rewrite its `README.md`.
4. **Rewrite `BRIEF.md`** to say what it is, keeping every heading the
   starter's has (the check wants all of them filled in, and `## Inspect`
   to name every key `inspect()` returns, `position` and `arrival`
   included). Then make `bot.json` and
   `scenario.json` walk or play it, and run `npx oncyber check` until it
   exits 0. Open `.check/in-page.png` and `.check/in-page-phone.png`: the
   place as visitors see it, inside Oncyber's page, with its header and
   dock on top. Then sign in and `npx oncyber publish` (step 3 of the guide, `games/llms.txt`), and give the person the link it prints.
