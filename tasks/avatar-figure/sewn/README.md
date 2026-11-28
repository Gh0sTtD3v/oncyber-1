# Sewn clothes

Garments drafted as sewing patterns (GarmentCode, MIT) and draped on the
figure by its cloth simulator (the NvidiaWarp-GarmentCode fork), so folds
come from the cloth instead of being painted.

## Steps

```sh
cd tasks/avatar-figure
npm run sewn -- <work>/export 0.008 50   # body, limb labels, measurements; arms lowered 50°
python sewn/gc/prep_body.py <work>/export <work>/bodies   # largest closed piece, labels remapped
GARMENTCODE=<GarmentCode clone> python sewn/gc/gen.py \
    sewn/gc/stagehand.yaml <work>/export/figure.yaml <work>/pat stagehand
```

Then simulate `<work>/pat/stagehand/stagehand_specification.json` with
GarmentCode's `test_garment_sim.py`, with `system.json`'s
`bodies_default_path` set to `<work>/bodies` and `body_name='figure'`.
The segmentation file there must be named `ggg_body_segmentation.json`
(prep_body.py does this). Body is in metres, measurements in cm.

## Simulator setup

-   GarmentCode needs `numpy<2`, scipy, trimesh, networkx, svgpathtools,
    svgwrite, cairosvg, psutil, matplotlib, pyyaml; pyrender for its renders
    (`PYOPENGL_PLATFORM=egl` on a headless GPU box).
-   Build the warp fork with `python build_lib.py --cuda_path=/usr/local/cuda
--no_standalone`, copy `warp-clang.so` from the `warp-lang==1.0.0` wheel
    into `warp/bin/`, then `pip install -e .`.
-   Two patches: in the fork's `warp/build.py`, pass `verify_fp` (e.g.
    `False`) as the last argument of `compile_cpp`; in GarmentCode's
    `pygarment/meshgen/garment.py`, add `.copy()` after
    `wp.array.numpy(self.state_0.particle_q)` (needed on CPU only).
-   On CPU a run takes ~30 min (1700 s cap); a GPU should take about a
    minute. Stop any rented GPU as soon as a round ends.

## Where it stands (2026-11-28)

-   Draping with the arms lowered ~50° keeps the sleeves on; in T-pose they
    slide off (collision thickness 0) or the surface gets noisy (0.4).
-   With the Stagehand pattern the skin still shows through at the chest,
    seat and backs of the knees, even with looser widths. GarmentCode's own
    `shirt_mean` on the same body drapes cleanly, so suspect the pattern or
    the sim settings, not the body. Next: shirt alone, pants alone, then add
    lapel, cuffs and waistband one at a time.
-   Drafted panels look sized sensibly (torso ≈ 96 cm round on a 77 cm
    bust, legs ≈ 114 cm on 80 cm hips), but the waistband is exactly the
    waist (60.8 cm, no ease) and the shirt is tucked under it, and the
    default `attachment_label_names` pull `lower_interface` to the body for
    400 frames. Both are worth trying first.
-   Measurements in `body.ts` that look off against GarmentCode's mean body:
    `bust_line` 9.7 cm (mean 25.7), `waist_line` 28.3 (mean 36.9), `wrist`
    24.9 (mean 16.6, the slice likely catches the hand), `neck_w` 13.5
    (mean 18.9). Several others are scaled from the mean, not measured.
-   Plan after a clean drape: unpose to the T-pose skeleton, bind, and load
    the result on the dev page `/dev/figure-avatar`.
