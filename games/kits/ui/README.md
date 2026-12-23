# Games UI kit

Three things a game may take, each on its own. How to use them, and the
rules: [docs/games/interface.md](../../../docs/games/interface.md) (a game's
own interface) and [docs/games/ui-kit.md](../../../docs/games/ui-kit.md)
(the plain look).

-   `src/juice.ts` (`@oncyber/game-ui/juice`): motion and feedback for a
    game's own interface. Springs, pops, counters, bursts, things that fly.
    No dependencies.
-   `type/` (`@oncyber/game-ui/type/<name>.css`): a shelf of open display
    typefaces, each with its licence and a ready credit
    ([type/README.md](type/README.md)).
-   `oncyber-ui.css`, `fonts.css`, `fonts/`: Oncyber's own plain look,
    generated from the design tokens in `frontend/styles/tokens/`. Don't
    edit; run `pnpm games:ui`. For a tool, not for a game's screens.
    -   `src/elements.css`: the elements, written against the `--oui-*`
        variables.
    -   `src/index.ts`: optional behaviour (`segmented`, `toggle`,
        `openDialog`, `toast`).
    -   `scripts/generate.mjs`: tokens to CSS. `--check` exits 1 on drift.
