# Exchange

Jack Butcher's exchange (jack.art/exchange) as a trading floor: a white
hall with a big board, a trading post with a screen per market, a ticker
round the walls, a giant Credit on a plinth and the Balance's columns.
Every screen is live and shared: tabs, pages, the Credit picked out, the
Statement being built and the Balance amount are the same for everyone in
the room. Start with [BRIEF.md](BRIEF.md).

```sh
npm ci
npm run dev                     # standalone, sample data: ?arrive, ?look=listings
npm run dev -- --open '?feed=http://localhost:13000/api/exchange/feed'
npm test                        # shared screens, the Statement, the walls
node scripts/bake.mjs           # bake the lightmap again (about 4 min, CPU)
pnpm games:publish exchange     # from the repository root: build, check, release
```

| File               | What                                                                                |
| ------------------ | ----------------------------------------------------------------------------------- |
| `src/layout.js`    | The plan in metres: hall, screens, post, plinths, walls. Pure.                      |
| `src/room.js`      | Everything that never moves, as quads with lightmap rectangles. Pure.               |
| `scripts/bake.mjs` | Traces the panels' and screens' light, two bounces, into `src/assets/lightmap.png`. |
| `src/hall.js`      | The quads drawn with the lightmap, and the reflecting floor.                        |
| `src/screens.js`   | What each screen shows, in the exchange's own layout.                               |
| `src/ui.js`        | Canvas screens and the regions a click lands in.                                    |
| `src/shared.js`    | The state everyone shares, over the room's relay. Pure.                             |
| `src/feed.js`      | The site's `/api/exchange/feed`, passed on by the page; a sample until it arrives.  |
| `src/art.js`       | The giant Credit, the Balance's columns and the ticker.                             |
| `src/game.js`      | The lifecycle game: walking, looking closer, clicking, leaving.                     |

The data: the exchange publishes its market as JSON, but its page can't be
framed and its JSON has no CORS header, so the site reads it once for
everyone (`frontend/pages/api/exchange/feed.ts`, shaped by
`frontend/features/exchange/exchangeFeed.ts`) and the page passes it
on to the hall (`data` in docs/games/contract.md, from `page.data`).
Buying happens on the exchange, Uniswap or OpenSea: a screen's ↗ button
asks the page to offer the link (`link` in docs/games/contract.md).
