# Recipe: a procedural avatar, from our figure or another base

How to make a character that the lobby can draw by the hundred, whether it
is a person or a cartoon, from a picture or a description. It is written
for people and for coding agents alike: each step says what to change,
what to run and what counts as done.

The in-app docs (`frontend/content/docs/avatars.md`, "Avatars generated in
code") explain how every part works. This page is the order to do things
in.

## What you are making, and what it may cost

A character is **a base figure plus a style**. The figure is one rigged,
texture-free humanoid mesh shared by every character. A style is a few
hundred numbers and colours (`frontend/features/procedural-avatar/figure/style.ts`).
Everything a style changes is either:

-   **shape**: where vertices are (face parts, ears, nose, lips, chin, head
    outline, build, muscle and fat, which hair it wears), worked out once
    when the character is made; or
-   **look**: a row of a small table the shaders read (colours, line weights,
    irises, catchlights, the bodysuit). Looks cost nothing per figure.

That split is why it is cheap. Keep to these numbers, and measure against
them (the one-mesh, one-texture catalogue avatar "Summer" is the bar):

| Per figure                   | Budget                                                                                   | Summer           |
| ---------------------------- | ---------------------------------------------------------------------------------------- | ---------------- |
| Triangles, hair included     | at most 2,000 across a room (`FIGURE_TRIANGLES`), more only nearer than about 6 m        | 2,756 (938 far)  |
| Draw calls                   | none of its own: a room is 3 draws per size on screen plus 1 per hair mesh, for everyone | 1 each           |
| Textures                     | none                                                                                     | 2 (1.2 MB)       |
| Download for a new character | none: a character is 1.7 kB of numbers; the figure file (384 kB) is shared               | 1.4 MB           |
| Pixel work                   | the figure's shaders (`figure/shading.ts`); see "Keep pixels cheap" below                | one texture read |

A change that adds a mesh per character, a texture per character or a
draw per character breaks this. Find another way, or say so and let the
owner decide.

## The steps

### 1. Choose the base

**Our figure** (`frontend/public/models/figure_male.vrm`) suits anything
humanoid with roughly human proportions: people, stylised game characters,
anime characters, most cartoons with a normal number of limbs. Build, head
size, face parts and hair all come from the style. Start here unless the
character cannot be reached from it.

**Another base** is for what the figure cannot become by moving its
vertices: a very different body plan (a chibi with a head as large as its
body, a creature, a robot with hard parts), or a distinctly female body
where `build` would distort the figure. Two kinds:

-   **A VRoid Studio export** (VRM 0.x) builds with no code changes. The
    builder finds parts by VRoid's material names (`_Body_*_SKIN`,
    `_Face_*_SKIN`, `_EyeWhite_`, `_FaceMouth_`, `_EyeIris_`,
    `_FaceEyeline_`, `_FaceBrow_`) and keeps its `Fcl_*` expressions. VRoid
    faces share one mesh, so face work carries over.

    ```bash
    cd tasks/avatar-figure && npm ci
    ```

    ```bash
    npm run build -- /path/to/Base.vrm
    ```

    It writes `figure_male.vrm`; give a second base its own output name and
    loader entry rather than replacing the first. Then `npm run pack` for
    the packed copy the app loads.

-   **Any other humanoid** (VRM with the standard humanoid bones) needs the
    builder taught three things in `tasks/avatar-figure/build.ts`: which of
    its materials are skin, eye white, mouth, iris, lid line and brow
    (`KEEP`); which expressions blink and open the mouth (the `Fcl_*`
    names); and how far each bone bends (the table by bone name used for
    the detail order). Nothing else in the pipeline is VRoid-specific.

A base must be licensed for us to ship derived meshes (the current one is
CC0). Record its source and checksum in `build.ts`'s header, as is done
for the current one. The base file itself is not committed.

### 2. Write the style

Copy the nearest style in `style.ts` (`STAGEHAND_STYLE`, `USHER_STYLE`, or
`PLAIN_STYLE` for the bare figure), give it an `id`, and add it to
`FIGURE_STYLES`. Then fill it in, in this order, which is the order a
character is recognised by:

1. **Silhouette:** `shape.build` (heads tall, arm reach, shoulders),
   `muscle`, `fat`. For a game character take about half of what a drawing
   measures (`build.amount: 0.5`): drawings use smaller heads than read
   well in a game.
2. **Hair:** the hair file every figure avatar wears now is the Sakurada
   cut (`DEFAULT_HAIR`); a cut grown from a style (`shape.hair`) is for
   tools and the dev page. Hair is where triangle cuts show first, so a new
   hairstyle needs its own check at 10, 20 and 40 m.
3. **Face:** eyes (`eyes.outline` in eye widths, iris size, catchlights),
   brows, nose, lips, chin, ears. Place face parts against the mouth, not
   the eyes.
4. **Look:** skin tone, irises, the bodysuit's colours (`suit`).

Every value is a continuous number with a sensible 0. Prefer adding a
number to a style over hand-editing one character: the next character is
then quicker. Change things by a little and show each step.

### 3. Fit it to the picture

Measure; don't eyeball. The compare command sets the styled figure beside
the reference under grids in the units a style is written in:

```bash
cd tasks/avatar-figure && npm run compare -- --style <id> --reference front.png --eyes <8 numbers>
```

Add `--side side.png --side-root x,y` for the nose, lips and chin, and
`--body body.png --body-ends crown,sole` for the build. Run once with only
`--reference` (or `--side`, `--body`) to read the pixel positions it asks
for off `measure-picture.png`. Read numbers off the grids into the style,
run again, repeat. `--set path=value` tries a change without editing.

A generated image or a single drawing is fine as a reference. What one
front view cannot show (how far the nose or ears stand out) needs a side
view.

### 4. Check it as the lobby will draw it

```bash
npm run compare -- --style <id> --avatar --form basic --crowd 60
```

`--avatar` draws it in the bodysuit with the lobby's hair; `--form basic`
is the form a crowd draws; `crowd.png` shows sixty of it at the sizes a
room shows them. Look at the face turned to the camera, mid-expression,
and at `--stance wave`. Then the motion check, which plays the lobby's own
clips:

```bash
npm run motion -- --avatar "/avatars/procedural/figure?look=0" --keys=-:8 --from 5
```

### 5. Check the cost

```bash
npm run bench -- --room --run
```

It prints triangles, draws and frame times for a room of visitors, and
what the pixels and the vertices each cost. Run it on a real device (it
serves a page any browser can open; `--lan` for a phone). A cloud machine
has only a software renderer: its counts are right, its times say little.

### 6. Offer it

Add the character to `frontend/features/procedural-avatar/catalogue.ts`
(`figure: "<style id>"`). A visitor's own variation of it (complexion, one
of six bodies, height) comes from the number in the avatar's address
(`?look=n`, `variedFigure` in `figure/vary.ts`), so there is nothing to add
for variety.

## Keep pixels cheap

Every pixel a figure covers runs its shader every frame, textured or not.
What a pixel costs is the work in the shader. The rules the shaders follow,
which new drawing should follow too:

-   **Work out a pixel only what can show.** Under the bodysuit, the skin
    and underwear are never worked out (`bodyColour` asks for the cloth's
    coverage first). Eye and mouth detail is only worked out near the eye
    and mouth. A new layer drawn over another should do the same.
-   **Ask for rates of change (`fwidth`, `dFdx`) before any branch**, and
    keep them in variables (`toVar`): WebGPU refuses them inside a branch
    that pixels can take differently.
-   **Never leave pixels out of an opaque material for long.** A material
    that can discard a pixel makes the card shade every pixel of it in
    full, hidden or not. Arrivals discard; so a cast draws with twin
    materials (`arrivingMaterials`), and only while someone is arriving.
-   **No textures per character.** A shared texture made once for every
    wearer is fine where it replaces work per pixel; one per character is
    not.
-   **Colours are a row in a table**, not uniforms per figure: figures of
    any look draw together.

Check any shader change against the picture before it, from the same
camera: `compare` writes the same views each run, so draw them before and
after (`--out` two folders) and count differing pixels. A change meant to
be free should differ by rounding at most.

## When it doesn't fit

-   A character needs something a style cannot say (a tail, a hat, wings,
    a skirt): that is new work on the figure or the cast, not a one-off.
    Make it a numbered part of a style, shared by every wearer, with
    detail levels, and give its cost per figure.
-   Image-to-3D tools that sculpt a mesh from a picture make static,
    unrigged, dense meshes: useful for props and statues, not for avatars
    unless they are re-meshed, rigged and given expressions, which is what
    the figure already is.
-   Picture-changing savings (simpler shading for small figures, a looser
    detail allowance, the lobby's resolution) are the owner's to choose.
    Show them side by side with numbers first.
