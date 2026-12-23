# The lobby's animation clips

`locomotion.json` (all three idles, walk, run, sprint, jumps, fall,
landings, rolls and wave) and `emotes.json` (four short loops) are copies of the clips Oncyber's
lobby plays. They are Oncyber's own animations, made by Oncyber, and games
made with Oncyber's kits may play them.

A published game does not bundle these files. Its page hands the lobby's
clips over when it runs (`docs/games/avatar-kit.md`, "Animations"), so one
copy is cached for the lobby and every game. This folder is what the
check's page and `npm run dev` hand over in the site's place.

Don't edit them by hand: `npm run motion` in `games/kits/avatar` copies
them from `frontend/public/lobby`, and a test fails when they drift.
