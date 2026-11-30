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

An outfit with `"drapes": "<other id>"` is that outfit's cut in other
colours (`night` is `street` in black): nothing is draped for it, the wear
step is run on the other's drapes.

## Steps

1. **Body.** `npm run sewn -- body <dir> [cell] [arm degrees] [nohead]` writes the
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

## What a vertex says of its cloth

Beside its colour, each vertex of a sewn outfit carries four numbers
(`_CLOTH` in the file, `Piece.cloth` in `clothes/glb.ts`; the names are in
`figure/outfitFiles.ts`), worked out in the wear step:

-   how freely the cloth swings there: more the further it hangs from
    where it is held up (shoulders, waist) and the further it stands off
    the body, evened out over the surface;
-   what it swings from: a sleeve from its forearm, a trouser leg from its
    shin, anything else from the hips;
-   what it is woven as (a layer's `fabric`: `plain`, `knit` or `twill`);
-   how much of a ribbed band it is: cuffs, waistbands and collars, and
    the open edges of a layer marked `ribbed` (a sweater's hem and neck).

The app draws the fabric from these (`weave` in `figure/shading.ts`) and
swings the cloth on five springs a wearer (`wearClothes.ts`): cheap, and
not a simulation. A figure drawn in a crowd wears the same cloth, still.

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
    necklines and short band collars drape well.
-   A hood is draped on a body with no head (`body ... nohead`, a layer's
    `"body": "nohead"`): on a head it stays up, where it cuts through any
    hair. With the head drawn in to a stub on the neck and gravity
    upright, it drops straight into where the head will be and bunches
    round the neck; so for the first frames gravity leans toward the back
    (`"sim": { "fall_back": 60, "fall_back_frames": 200 }`, see
    `gc/drape.py`), the hood slides off behind, and it stays down the back
    when gravity is upright again. Tried on the CPU build only: with CUDA
    the simulator replays a recorded step and may not see gravity change.
    Give it time (`max_sim_time` 1500 on a CPU): it is slow to settle.
-   Under the arms the cloth is tucked after draping (`tuckUnderArms`):
    it was draped with the arms 60 degrees down, a sleeve's underside and
    the trunk's side each hanging a few centimetres off the skin, and with
    the arms hanging (76 degrees) there is no room for both, so they
    passed through each other. Each is laid against its own skin where
    the two close on it.
-   Cloth follows the forearm, the shin and the neck, never the hand,
    the foot or the head: bound to a hand, a cuff's edge is crossed by
    the wrist as soon as the hand turns.
-   A sleeve or trouser leg may follow the trunk only within a few
    centimetres of where it is sewn to it. A short sleeve's end hangs by
    the ribs and a wide one's by the hip; bound to the nearest skin, part
    of it stays with the trunk when the arm moves, and the edge tears into
    teeth.
-   A long top's hem goes most of the way with the leg under it (below
    the hips), or the thigh comes through it at every step.
-   Open edges are smoothed and stand 14 mm off what is under them;
    cloth that is covered and still drawn (the band beside a hem) is
    tucked in toward the skin, and away from hems covered cloth is left
    out even where one corner's ray missed. Each of these was a visible
    tear in the lobby's standing pose, none in the arms-out pose the
    compare views draw: look at an outfit with
    `npm run motion -- --avatar "/avatars/procedural/figure?outfit=<id>"`
    as well, standing and jogging.

## How it follows the body

The cloth's skin weights are transferred and inpainted (`inpaintWeights`
in `clothes/fit.ts`, after Abdrashitov et al., "Robust Skin Weights
Transfer via Weight Inpainting", 2023). A vertex keeps the weights of the
skin nearest it only where the cloth lies on that skin: within 3.5 cm and
facing the way it does. Everywhere else (loose sleeves, hems, a hood, and
above all under the arms) the weights are filled in so that they vary as
smoothly as they can over the cloth's own surface, then smoothed a
little. Taken from the nearest skin everywhere, a point of the sleeve and
its neighbour on the trunk's side took theirs from different limbs, and
the cloth between them tore into spikes whenever the arm moved. About 70%
of a garment's vertices are trusted; the wear step says how many.

Under the arms the cloth is also given the shape it has with the arms
hanging, the pose the figure is mostly seen in (`tuckUnderArms`): laid
against arm and trunk a third of the gap each, then relaxed, as cloth
pressed in a narrow place smooths out.

## Where cloth meets skin

Every place an outfit looked torn was skin crossing cloth beside one of
its open edges. Four things keep them apart:

-   **Skin drawn in under the cloth** (`shrink` in the outfit file,
    applied by `wearClothes.ts`). Skin that is still drawn and has cloth
    over it is moved in along its normal until the cloth stands 16 mm off
    it, easing to nothing a little way out past the edge. Hands and feet
    give less, fingers, toes and the head nothing.
-   **Hands, feet and the head are never left out** of the body, whatever
    hangs over them: a flared cuff hangs over a foot that is seen from the
    side all the same.
-   **Cuffs follow the hand and the foot halfway.** Following the forearm
    or shin alone, a cuff is come through by the back of the hand or the
    top of the foot as soon as the joint bends.
-   **A hem is kept off the thighs.** A top's hem goes nearly all the way
    with the leg under it, and a long top can be cut at the hip after it
    is draped (a layer's `hemAt`, metres above the hip joints): over the
    thighs every stride comes through it.

## How it is made to look like cloth

-   The simulator leaves fine crumple where cloth is pressed or still
    settling, and a ridge or pinch along every stitched seam (the pattern
    has seams down the middle of the back and front that a knitted top
    does not). The wear step smooths the first without shrinking the
    cloth and flattens the second, before anything else.
-   The body of a fabric is a grain with no direction (`weave` in
    `figure/shading.ts`): fine for a woven cloth, coarser and softer for a
    knit. Knit stitches and twill ridges were tried and taken out: a
    weave with a direction has to change direction between trunk, sleeve
    and hood, and every such change showed as a seam. Only ribbed bands
    (cuffs, hems) have a direction, and a band lies wholly on one part.
-   The outfit is drawn with about a quarter of the drape's vertices, so
    nothing a vertex carries may change faster than that mesh can show:
    normals are taken from the thinned mesh itself (the fine mesh's
    normals each tilt with a wrinkle that is no longer there, and lit the
    cloth in facets), and the baked fold shading is blurred to match (it
    came out as hard-edged bands).
-   Sewn cloth has its own lighting (`litFabric`): it deepens where it
    turns from the light and from the eye, and its shadows are its own
    colour made richer, not grey. Lit as flat matte it was one colour
    from every side.
-   A hood down the back is sheets of one cloth lying on each other and
    on the garment's back: the sheets are kept apart, the hood brought
    out over the back, and its baked shadows kept light.

## The detail texture

Each outfit carries one small grey picture (`detailTexture` in `wear.ts`,
768 pixels a garment unless the outfit's `texture` says otherwise; about
12 kB): what its triangles are too few to carry, painted once over the
sewing pattern the simulator lays out, each garment's pattern in a square
of its own. It multiplies the cloth's colour, so one texture serves every
colour an outfit is worn in, and figures of a crowd share it.

-   Folds: the fine part of the shading worked out on the full drape (the
    vertices keep the broad part), and a little light on ridges.
-   Sewing: a groove along every panel's edge and a line of stitching a
    few millimetres in. A panel's edge on the pattern is where it is sewn
    or hemmed; seams a made garment does not show (down the middle of the
    back and front) are left bare.

A vertex on a seam is in two places on the pattern, so the drawn mesh has
it twice; the thinning is given that mesh and keeps the two together.

## Not done yet

-   Nothing on the feet: shoes are not cloth. The `clothes` command's
    shoes and accessories could be laid over a sewn outfit.
-   When an arm swings far back or forward (a jog), a sleeve still
    bunches into the trunk's cloth behind the shoulder, a wide one badly:
    the cloth follows the bones and swings on springs, it is not
    simulated in the app.
-   A short sleeve's end (the tee) and the shorts' hem still show a few
    small teeth, and the hood's rim a few notches where its inner sheet
    shows past the outer.
-   The texture carries shading only. A normal map over the same
    layout would let the folds catch the light as the figure turns.
