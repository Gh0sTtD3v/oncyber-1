# Map data for Café Terrace at Night

`../build-geodata.mjs` turns these extracts into
`frontend/public/worlds/cafe-terrace/arles.json`.

| File                             | Source                                                                                                                             | Licence                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `osm.json` (not committed, 9 MB) | OpenStreetMap via the Overpass API: buildings, streets, trees, café terraces and the Rhône inside 43.6730,4.6205 to 43.6822,4.6340 | © OpenStreetMap contributors, ODbL 1.0 |
| `dem.json`                       | IGN RGE ALTI ground elevation, sampled every 14 m through the Géoplateforme altimetry service                                      | Licence Ouverte 2.0, © IGN             |

| `reference.png` (not committed) | The 794 × 1000 reproduction the easel view is fitted to; `build-textures.cjs` matches the canvas's colours to it area by area | Public domain (a photograph of a public-domain painting) |
| `painting.jpg` (not committed, 6 MB) | Photograph of Van Gogh's _Terrace of a café at night (Place du Forum)_, 1888, Kröller-Müller Museum, from Wikimedia Commons: the source of every texture | Public domain |

`node scripts/cafe-terrace/build-geodata.mjs --fetch` downloads both again.
Neither service needs an API key.
