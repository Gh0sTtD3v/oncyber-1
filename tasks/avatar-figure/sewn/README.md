# Sewn clothes

Garments drafted as sewing patterns and draped on the figure by a cloth
simulator, then made into the same outfit files the `clothes` command
writes (`frontend/public/models/clothes/<id>.glb`, listed in
`frontend/features/procedural-avatar/figure/outfitFiles.ts`).

An outfit is an entry of [outfits.json](outfits.json): its garments, the
innermost first. Each garment is a set of changes to
[gc/design.yaml](gc/design.yaml) (every parameter a pattern can take, with
its range), the colours of its panels, and whether it is worn on the trunk
or the legs. Each is drafted and draped on its own, then they are layered.

## Steps

1. **Body.** `npm run sewn -- body <dir> [cell] [arm degrees]` writes the
   figure as the simulator wants it: a closed skin (it tells inside from
   outside by the mesh), which limb each vertex follows, and the
   measurements patterns are drafted from. The arms are lowered first, so
   cloth hangs as it does when the figure stands; girths are still
   measured with the arms out.
2. **Draft and drape**, on a machine with the simulator (below):
   `gc/prep_body.py` keeps the body's largest closed piece, then
   `gc/outfit.py <outfits.json> <id> <bodies dir> <work dir>` runs
   `gc/gen.py` (pattern) and `gc/drape.py` (simulation) for each garment.
3. **Wear.** `npm run sewn -- wear <id> <drapes dir> <outfit .glb>` binds
   each drape to the bones of the skin it was draped on, raises the arms
   back to the pose the figure's file stands in (the exact reverse of how
   the bones lower them), brings outer garments out over inner ones,
   leaves out cloth and skin that is covered, bakes the folds' shading,
   and thins the whole to the outfit's triangle count.

Look at the result with
`npm run compare -- --outfit <outfit .glb> --stance stand` (views
`body-turned`, `body-back`, `trunk`, `legs`, ...).

## The simulator

[GarmentCode](https://github.com/maria-korosteleva/GarmentCode) and its
fork of the Warp simulator
([NvidiaWarp-GarmentCode](https://github.com/maria-korosteleva/NvidiaWarp-GarmentCode)).
`remote/setup.sh` builds both on a CUDA machine. A garment drapes in 10 to
60 seconds on an RTX 4090, and in about 20 minutes on a CPU (build with
`python build_lib.py` and no CUDA; `gc/drape.py` covers what differs).

`remote/` runs step 2 on a rented GPU reached over HTTPS only:

```sh
export RUNPOD_API_KEY=...            # needs access to api.runpod.io/graphql
python3 sewn/remote/pod.py gpus      # prices and stock
python3 sewn/remote/pod.py up        # rent one; it starts remote/server.py
sewn/remote/outfit.sh street         # all three steps, into the app's folder
python3 sewn/remote/pod.py down      # give it back
```

## What was learnt

-   Drape each garment alone. A long, wide top sewn to a waistband drags
    the trousers down over the hips; tops worn loose cannot be sewn to
    anything anyway.
-   Arms lowered 60 degrees. At 50 the sleeves pass through the trunk's
    cloth once the figure stands (72 degrees); at 70 the body's own
    armpit closes on itself and the simulator's contacts go wrong
    (hundreds of self-collisions, tops sliding off the shoulders).
-   `body_collision_thickness` 0.25 (cm). With none the cloth lies in the
    skin; the earlier runs that never settled also had wrong measurements
    (a chest measured across the arms' roots, a wrist measured across a
    lowered arm).
-   GarmentCode's lapel and tall collars crumple at this size; plain
    necklines, hoods and short band collars drape well.

## Not done yet

-   Nothing on the feet: shoes are not cloth. The `clothes` command's
    shoes and accessories could be laid over a sewn outfit.
-   Where a sleeve joins the trunk the cloth still crosses itself a
    little when the arms move, and hems pull where the legs lift: the
    cloth follows the bones, it is not simulated in the app.
-   The folds are shaded per vertex. Baking them to a texture over the
    pattern's own layout (the simulator writes one) would keep more of
    them at this triangle count.
