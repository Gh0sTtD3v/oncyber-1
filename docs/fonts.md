# Fonts

The interface typeface is **Allo** by Josh Puckett
([github.com/joshpuckett/allo](https://github.com/joshpuckett/allo)), under
the SIL Open Font License 1.1, so it ships in this repository. The app
registers it as **Oncyber Sans**; small numbers and labels stay in Space Mono
(**Oncyber Mono**).

`frontend/public/fonts/Allo/` holds Allo 1.2.3:

-   `Allo-Variable.woff2`: Allo's "Friendly" variable web font (weight
    100-900, optical size 9-32 following the font size, roundness fixed at
    the default 50). One file for every upright weight.
-   `Allo-Oblique.woff2`, `Allo-MediumOblique.woff2`,
    `Allo-BoldOblique.woff2`: true obliques for italic text.
-   `OFL.txt`: the license. Keep it beside the files.

`frontend/styles/globals.css` declares the faces once for the whole app, and
`baseTokens.font.files` (`frontend/styles/tokens/base.ts`) names the files.
To update Allo, replace these files with the same names from a newer release.

The open families in `frontend/public/fonts/` ship with their licenses:

-   Allo (`Allo/OFL.txt`), Space Grotesk (`SpaceGrotesk/OFL.txt`), Space Mono
    (`SpaceMono/OFL.txt`) and IBM Plex Sans (`body/OFL.txt`): SIL Open Font
    License 1.1.

Two accent typefaces are commercial and licensed to Oncyber, so they are not
in this repository:

| Family           | Foundry         | Used for           |
| ---------------- | --------------- | ------------------ |
| PP Editorial New | Pangram Pangram | Editorial headings |
| PP Neue Bit      | Pangram Pangram | Pixel accents      |

Keep each family's own notice beside its files when adding or moving fonts.

## How it works

The CSS and font tokens point the licensed families at
`/fonts/licensed/<file>`, and every font stack falls back to an open family
(Oncyber Sans or a monospace for PP Neue Bit, a serif for PP Editorial
New). `frontend/public/fonts/licensed/` is gitignored.

Before `pnpm dev` and `pnpm build`, `frontend/scripts/fetch-licensed-fonts.mjs`
runs:

-   With `LICENSED_FONTS_URL` set, it downloads that `.tar.gz` (sending
    `LICENSED_FONTS_TOKEN` as a bearer token when set) and unpacks it into
    `public/fonts/licensed/`.
-   Without it, it does nothing and the site renders with the open fallbacks.
    Forks build and run unchanged.

`next.config.js` sees whether the files are present and sets
`NEXT_PUBLIC_LICENSED_FONTS`. Only a build that has them preloads them and
declares their font faces (`frontend/styles/licensed-fonts.css`). A build
without them declares none, so no visitor's browser asks for a font file
that is not there.

## Oncyber's own deployments

Keep the font files in a private location (a private bucket, or a release
asset on a private repository) as one `.tar.gz` with the files at its root:

```
PPEditorialNew-Bold.ttf  PPEditorialNew-Heavy.ttf  PPEditorialNew-Regular.ttf
PPNeueBit-Bold.ttf  PPNeueBit-Regular.ttf
```

An older archive that still holds Aeonik files works unchanged; nothing reads
them any more.

Then set `LICENSED_FONTS_URL` (and `LICENSED_FONTS_TOKEN` if the location
needs one) in the Vercel project. Browsers still download the fonts from the
deployed site, which is what a web font license covers; what the license does
not allow is redistributing the files in source, which this avoids.

If you fork Oncyber and want the same accents, buy your own license from the
foundries or swap in an open family. The interface itself looks the same
without them.
