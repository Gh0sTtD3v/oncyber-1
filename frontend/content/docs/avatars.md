---
title: Avatars
description: The 3D character you take everywhere in Oncyber: built-in avatars, avatars generated in code, your own VRM upload or a VRM you own as an NFT, and how the picker loads them.
order: 5
---

# Avatars

Everyone has a 3D avatar, and it comes with you everywhere: the lobby, every
gallery, and the trip between them. You can pick a built-in one, upload your
own, or wear one you own as an NFT. Your choice is saved to your account.

To add a built-in avatar, add an entry to
`frontend/components/_3DExhibit-v2/three/factory/player/vrms.json` and try it
in the lobby picker: walk, jump and run a few emotes.

:::details How avatars work

Avatars use the VRM format.

-   **Built-in avatars** live in `vrms.json`, with an `id`, `name`, model `url`
    and preview `image` each. Guests start as "Square". Keep models light, with
    one humanoid skeleton.
-   **Uploaded avatars.** Signed-in people can upload their own VRM models.
-   **Wallet avatars.** VRM NFTs found in a connected wallet on Ethereum or
    Polygon. Partner collections that store their model differently are mapped
    in `frontend/utils/vrmPartners`. They're identified by model URL, so today
    they stay in the lobby rather than being saved as your default.

The picker (`frontend/features/lobby/AvatarCarousel.tsx`) shows your own
avatars first, then the catalogue. A choice applies right away and is saved
once the model loads (`settings.vrm`, with an optional
`settings.default_vrm_scale`). `resolveLobbyAvatar` in
`frontend/features/lobby/avatarSelection.ts` turns saved settings back into a
model.

Avatars render through the WebGPU runtime
(`frontend/features/lobby/webgpu/avatarAdapter.ts`). Nearby people are full
avatars, and large crowds are drawn as GPU instances. Emotes are shared clips
retargeted onto each model, so any VRM can wave, dance or sit. When you travel,
your avatar crouches, the destination loads, and you stand up in the new world
with the same model and camera framing. Group travel keeps your friends around
you on arrival.

:::

## Avatars generated in code

Two lobby avatars, Runner and Stagehand, have no model file. Everything about
them is built in the browser when they are first worn: body, face, hair,
clothes and skeleton. They are in the lobby picker ahead of the catalogue, and
you can look at one alone at `/dev/procedural-avatar` when running locally
(`?who=stagehand`, `?speed=1.4` to walk, `?hide=Shirt,Skirt` to see the body
under the clothes).

To make a figure character from a picture or a description, from our
base figure or another, follow the recipe in
`docs/procedural-avatar-recipe.md`: what a character may cost, the steps
and the checks.

To add a character, describe it in
`frontend/features/procedural-avatar/characters.ts` and list it in
`catalogue.ts`. A character is data: proportions, build, face, colours, a hair
style and an outfit. The parts it is made from are shared.

:::details How they are built

-   **Sculpted, not modelled.** Soft parts (head, body, hands, shirt,
    trousers, shoes) are described as distance fields: simple shapes blended
    together (`kernel/sdf.ts`) and turned into a mesh by `kernel/mesher.ts`.
    Crisp parts (pleated skirt, tie, collar, glasses) are swept surfaces.
-   **A body with clothes on it.** The body is complete on its own; every
    garment and accessory is a separate mesh over it, named
    `<id>_Shirt`, `<id>_Skirt` and so on.
-   **Hair is grown.** A groom (`parts/hair.ts`) traces hundreds of locks over
    the skull, in layers, with stray hairs on top. A ponytail swings on its
    own bones.
-   **Sculpted relaxed, bound in a T-pose.** Surfaces are shaped with the arms
    lowered, where shoulders and sleeves look right, then carried back to the
    T-pose that Oncyber's motion clips expect (`rig.ts`).
-   **It stands in for a VRM.** The skeleton uses the VRM humanoid bone names,
    so the lobby animates it like any other avatar. A procedural avatar is
    known by a path such as `/avatars/procedural/runner`; nothing is fetched
    from it. The lobby loader (`avatarAdapter.ts`) recognises the path and
    builds the avatar instead, in a web worker.
-   **Two looks.** A character is either _painted_ or _studio_ (`look` in
    its description).
    -   Painted (Runner): shading is baked into vertex colours and two small
        generated textures, so the avatar uses the same plain materials as
        VRM avatars and can be drawn as a crowd.
    -   Studio (Stagehand): no textures at all. Meshes are much denser,
        colour and shading inputs (openness, thickness, strand direction) are
        stored on the vertices, and procedural shaders in `materials.ts`
        light the avatar themselves: scattering skin, strand-lit hair, cloth
        with tinted shadows and sheen, polished leather. Hair is sculpted as
        one mass from a few dozen broad locks (`parts/hairSculpt.ts`), with
        strands drawn in the shader. This look costs more: about 730,000
        triangles and several seconds to build, and other visitors see it
        as a full avatar, not a crowd instance.
-   **The traced reference.** A character can also be sculpted whole as
    distance fields (`sculpts/`): head, hair laid lock by lock as flat
    ribbons over a hair volume, clothes and accessories, each placed from
    measurements of its character sheet, in a T-pose. `raymarch.ts` turns
    those shapes into a shader that traces them per pixel, with soft
    shadows, occlusion and every painted feature drawn in the shader. It
    is the reference a wearable avatar is matched against, not something
    to put in a space: every pixel pays for the whole sculpt.
-   **A figure, and a style.** A _figure_ (`figure/`) is a ready-made bare
    humanoid that characters are made from: `public/models/figure_male.vrm`,
    built by `tasks/avatar-figure` from a public-domain base model. It
    keeps that model's skin, skeleton, weights and all 54 of its face
    expressions, and none of its images: about 11,350 triangles in three
    draw calls, 578 kB. Twelve of the expressions are exact sums of
    others (a blink is each eye's own); the file holds their parts, and
    what drives them is given those. The app loads a packed copy,
    `figure_male.packed.vrm`, 384 kB (`npm run pack` in
    `tasks/avatar-figure` makes it): every list coded by meshopt, which
    the loader unpacks to the same numbers, so a character made from it
    is the same to the bit. Rounding the file's numbers first
    (`--round`) packs it to 310 kB, and is not done: no vertex moves a
    hundredth of a millimetre, but hair grows a hair differently and
    about one pixel in seventy of a figure changes by a level or two.
    What a texture would have held is stored on the
    vertices (how open each point is to the light, what stands between it
    and the light from above, how sharply the surface turns, how thin the
    flesh is), and the rest is drawn per pixel by `figure/shading.ts`:
    soft-lit skin whose shadows start warm, irises, lid lines, lips and
    underwear, sharp at any distance, and brows shaded as ridges of hair
    that cast their own soft shadow on the lid below. A _style_
    (`figure/style.ts`) is what makes a figure a character: its colours,
    how its eyes, lids and brows are drawn (in eye widths, so the numbers
    suit any figure), the outline of its eyes as measured off a character
    sheet, which expressions it wears at rest, how round and how hollow
    its ears are, what nose, lips and chin it has, how long its face is
    and what its outline is, and how its face is reshaped locally. Reshaping carries
    every expression along, so a restyled eye still blinks. Its body
    is the figure's own unless the style gives it a build, and it is
    bald unless the style gives it a cut of hair. It has no clothes
    yet. `/dev/figure-avatar` shows it locally (`style=plain` for the
    bare figure).
-   **A nose, lips and a chin of its own.** A style names these parts
    of a face and gives each a few lengths, in eye widths, read off
    pictures of the character from the side and the front
    (`shape.nose`, `shape.lips`, `shape.chin`). What is read from the
    side is counted from the place where the nose meets the lip, which
    any side view shows, so a nose sits right against the mouth
    whatever the height of the character's eyes. A nose is where its
    tip is (how far above that place, how far in front of it), how
    round the tip is, how wide it is at its wings and up its ridge,
    how full it is across, how softly its sides are lit and how deep
    the shade under it is. The figure's own nose is smoothed away and
    the character's raised in its place: seen from the side, a line
    drawn tight from between the eyes over the ball of the tip and
    back to the lip; across, a crest with a flat side to each hand,
    and a flat underside in the nose's own shade. A mouth is how wide
    it is, how far the middle of its line stands above its corners,
    whether the lips are made to meet at rest, and how far each lip
    and the line between them stand; a chin its breadth, its length
    and how far it stands. The line where the lips meet is drawn as a
    line or as the soft shade between them (`mouth.soft`). Only those
    parts of the face move, and every expression still plays: a mouth
    made to shut opens as far as it did. The base's nose is a dozen
    vertices, so the builder cuts that part of the face finer (480
    triangles) without changing its shape; an unstyled figure differs
    only in the shade under its nose, by a few hundredths of full
    brightness. `figure.head` gives the same lengths for any figure,
    as it stands.
-   **A build of its own.** A style can also give a character its
    build (`shape.build`): how many of its own heads tall it stands,
    how far its arms reach and how broad its shoulders are, each read
    off a picture of the whole character as a part of its height, and
    how thick its chest, waist, neck and limbs are as multiples of the
    figure's, since that is what clothes hide. `amount` says how
    much of it the figure takes: a build read off a drawing can be
    too much body under the head for a figure seen small in a world,
    and the Stagehand takes half of his. The figure keeps its
    height and stays on its feet; each bone's share of the body is
    made longer, thicker or larger about the bone, and the bones move
    with it, so it stands, poses and is drawn in a crowd as before. A
    head that changes size takes the face and its expressions with
    it; what is drawn on the face is still worked out where the head
    was measured, and `drawnAt` says where a place on it went.
    `figure.build` gives the same lengths for any figure.
-   **Muscle and fat.** A build has two sliders, `muscle` and `fat`,
    each from 0 (the figure as it comes) to 1 (a great deal). They put
    flesh on round the bones, where a body carries it: muscle on the
    caps of the shoulders, the chest, the back under the arms, the
    arms, the thighs and the calves; fat all round, most at the belly,
    the waist and the seat. The skin is moved out from the bone by so
    much of the bone's length, the same over a dip as over a ridge, so
    a body fills out without its hollows deepening, and half a slider
    is half the flesh. No bone moves: the figure is as tall, reaches as
    far and poses as before, its feet stay on the floor, and its head
    and face are not touched. Legs that fill out meet at the body's
    middle and press flat there, as thighs do, and the skin's normals
    turn with the surface, so a crease drawn into the figure stays a
    crease. Both sliders are taken whole, whatever `amount` says, and a
    style with no other build can have them. The Stagehand has a little
    muscle (0.25: arms and thighs about a fifteenth thicker, the chest
    a good centimetre deeper).
    `/dev/figure-avatar?muscle=0.6&fat=0.2` shows either style with
    other values, and `compare` takes them as
    `--set shape.build.muscle=0.6`.
-   **Hair, grown from a cut.** A style can give a character hair
    (`shape.hair`): a _cut_, which is data (`figure/hair.ts`). Hair is
    locks: each a flattened piece that tapers to its tip, laid along a
    line from a root on the scalp. A cut gives locks outright, or
    grows them in groups from a few numbers: where on the scalp a
    group's roots are, which way it is combed, how long it is (all
    alike, or longer at one edge of its patch than at the other, as
    hair is cut longer in the middle of the nape), how steeply it
    leaves the scalp and how closely the head holds it, how much body
    the hair has, whether it waves, curls or flicks at its ends,
    whether it is gathered to a place and tied, how wide a lock is and
    whether it comes to a point, short or long, or is cut across.
    Every place in a cut is the way it lies from the middle of the
    head and how far off the skin, in head sizes, so a cut knows
    nothing of the head it will be worn on: it is laid on a figure's
    head by asking that head where its skin is, as its style has
    shaped it and whatever size its build made it. Locks are kept out
    of the head and their roots set in the scalp. Under them a cover
    lies on the scalp from the hairline up (close-cut hair is the
    cover alone). The hairline is eight numbers round the head:
    unless a cut says otherwise it comes down to a point in front of
    each ear, runs close over the ear and goes down behind it to the
    nape, and what hangs round the ears of a longer cut is locks like
    any others. For a full head of hair the cover is raised into the
    hair's body, as far out as the edges of the locks, and drawn as
    hair combed down from the top of the head; the inner side of each
    lock that lies on it goes down to it. What shows between two locks
    is then more hair, and no light shows under one. Hair is one more
    mesh, carried by the head's bone, with no image: each vertex says
    where it is on its lock and how deep it lies under the hair's
    outside, and `shading.ts` draws it in the same light as the skin:
    strands showing across each lock, its colour going to its tips'
    along it, a streak of shine along each ridge in the tips' colour,
    shade between locks and under them. The colours are
    part of the look (`hair` in a style), so the figures of a crowd
    share a cut and each has its own colour. `HAIR_CUTS`
    (`figure/hairCuts.ts`) lists the cuts there are: the Stagehand's
    own, `swept`, written from his sheet as long bands running from a
    parting and the crown to flicked ends; `crop`, `buzz`, `slick`,
    `fringe`, `spikes`, `mohawk`, `curls`, `tail` and `bob`; and
    `layered`, which was not written but read. `tasks/avatar-figure`'s
    `locks` command reads the hair of a model made lock by lock, as
    the usual avatar tools make it, into a cut: each lock's line and
    widths and nothing of its mesh, 81 locks in 28 kB where the model
    has 24,400 triangles. A cut costs from 1,050 triangles (`buzz`)
    to 5,300 close to, and is made coarser with the rest of the
    figure for a view that shows less (`setDetail`, and each size in
    a crowd): a quarter or less far off. Hair does not move by itself
    yet, and a cut cannot fall past the shoulders: it is laid on the
    head and knows nothing of the body under it.
    `/dev/figure-avatar?cut=bob&hairColour=7a4a2a` tries a cut and a
    colour;
    `compare` takes `--cut`, and its views `ear`, `ear-front`,
    `ear-back` and `nape` look closely at the hair round an ear and
    on the neck.
-   **Strand hair.** A figure can also wear hair as strands, one per
    follicle (`figure/strands/`), as strand reconstructions of hair from
    a photo export it. `wearStrands(figure, { groom })` reads a groom from
    a `.data` or `.hair` file (`readStrandFile`, then `toGroom`, which
    gives every strand the same number of places, 16 unless asked, and
    puts the strands in an order of no place). It is set on the figure's
    head by its roots: an ellipsoid fitted to them stands for the other
    head's scalp, each root goes to the same place on the figure's, and
    its strand is stretched as the two heads differ along each axis and
    kept off the skin. Without a groom one is grown on the head (16,000
    strands combed from a whorl at the crown, cut in ragged locks; a
    stand-in until there is a real one). The groom is carried by the head
    bone. It is drawn as one draw: a ribbon turned to the camera per
    strand, made on the graphics card from a float texture of the places,
    lit along the hair with a soft sheen, darker deep in the hair. Further
    off, the first strands are drawn wider and the rest not at all, and
    strands are drawn with fewer places, so the hair covers the head as
    before. Tips thinner than a pixel are drawn a pixel wide on some
    strands and not on others, so the hair stays opaque and needs no
    sorting. Counts for the grown groom through the lobby's camera at
    1080p: 1.5 m 171,500 triangles, 3.3 m 78,000, 6 m 42,900, 10 m 8,600,
    20 m 2,600, and about 228,000 close up; the hair file avatars wear is
    under 6,000. So it is for a close look at one avatar, not for crowds.
    To draw it: `cd tasks/avatar-figure && npm run strands`. Its
    options: `--groom file.data` reads a reconstruction's groom,
    `--hair file` draws the hair file instead, `--renderer webgpu`
    draws through WebGPU, and `--export groom.data` writes the grown
    groom out in the reconstruction's frame.
-   **Two forms of a figure.** `styleFigure` makes a figure in one of two
    forms. The _full_ form keeps every expression, played as a VRM's
    are: for a figure seen close, such as a visitor's own. The _basic_
    form blinks and opens its mouth, each by one number (`figure.face`),
    and does nothing else with its face. It carries no morph targets,
    which saves about 1.1 MB of memory and 1.5 MB on the graphics card
    for each figure, and it is the form a world draws. At rest the two
    are the same character, vertex for vertex and pixel for pixel.
-   **Looks, and crowds.** A style has two halves. Its _shape_ is what is
    done to the mesh: worn expressions, features, nose, head, ears, the
    outline of the eyes, where the brows lie, which cut its hair is.
    Its _look_ is everything drawn on the mesh: colours, its hair's
    among them, how heavy the lines are, irises and catchlights,
    underwear. A look is one row of a small table the
    shaders read (`figure/looks.ts`), so figures that share a shape can
    be drawn as one mesh, each with a look of its own.
    `createFigureCrowd` (`figure/crowd.ts`) draws any number of one
    character in three draw calls, four if it has hair; each figure
    has its own place, pose
    (a row of a table of poses taken from the figure itself), look, and
    moment to blink. `variedLook` gives a look that differs a little
    from a style's (and `variedFigure` a person of the character: that
    look, with a body and a height of its own, for a cast, which draws
    figures of many shapes). A figure in a crowd is drawn by the same shaders
    from the same numbers as one by itself. Told who is looking
    (`crowd.update(time, view)`), a crowd leaves out every figure no
    part of which can be in the picture, by a ball round all it reaches
    in its pose, and draws the rest nearest first, so that a figure
    behind another is not shaded only to be drawn over; neither changes
    a pixel. A figure between two poses has them made one by each of
    its vertices, eight cells of the table of poses a bone; asked to
    (`blend: "figure"`), a crowd makes them one for the whole figure
    each time it is shown, and a vertex then reads three cells a bone,
    which is less for the card and more for the page. The basic form's materials
    are also ones the lobby's own crowd takes
    (`lobby/webgpu/crowdMaterial.ts`). `/dev/figure-avatar` shows both (`form=basic`, `crowd=60`), and
    `tasks/avatar-figure`'s `compare` draws them (`--form basic`,
    `--crowd 60`, and `--as-crowd` to check a crowd of one against the
    figure alone).
-   **Many characters as one.** Every character made from a figure has
    the figure's own triangles, at every size: what makes it that
    character is where its vertices are, what is kept beside them, and
    a few dozen measurements its face is drawn by. `createFigureCast`
    (`figure/cast.ts`) keeps those in tables, a row a character
    (`characterOf` takes them off a styled figure, as plain numbers),
    and draws every figure of every character from one set of meshes:
    three draws for each size on screen and one more for each head of
    hair worn at that size, however many characters stand in it and
    however unlike they are. A vertex looks its own place up by its
    number and its figure's character; the face's shaders read the
    character's measurements from a row where a figure alone is handed
    them. Poses are the figure's own, one table for every character:
    a character built to other proportions has its bones elsewhere,
    and each of its figures' poses is put right for that when the
    figure is posed, once for the whole figure. Characters of one
    shape share a row whatever their hair, and hair that came out the
    same (the same cut on the same head) is one mesh. Seven unlike
    characters come out pixel for pixel as seven crowds draw them, in
    34 draws where the crowds take 88, with four shaders written where
    the crowds have sixty. A character can wear things
    (`cast.add(character, [hair])`): each is one mesh for everyone in
    the cast who wears it, carried by the figure's bones, and the skin
    it says it covers (`hides`) is left out of its wearers' bodies at
    every size (a coarser body leaves out what was made from covered
    triangles). Which bones carry a vertex of it is read from a table
    by the vertex's number, so one shader draws it at every size. Hair
    from its file is worn so (`figure/castHair.ts`): it takes its
    wearer's brow colour (`cast.wearer.brows`) and is thinned by size
    (`level`) from an order its own file keeps, as the figure's does. A figure stands between up to four poses
    by their shares, can be shown arriving (built up from the feet, as
    the lobby shows arrivals), and can be left undrawn and keep its
    place. A material that may leave a pixel out has the card shade
    every pixel of it in full, hidden or not, so a cast that shows
    arrivals keeps each material twice, and draws with the ones that
    leave pixels out (`arrivingMaterials`) only while someone is
    arriving. Under a bodysuit, a body's pixels work out the cloth
    alone, not the skin and underwear it covers: the same picture,
    less work for each pixel.
-   **Detail by size on screen.** A figure is about 11,350 triangles,
    all of which show when it fills the screen. Smaller, most of them are
    under a pixel. The figure's file says for every vertex what a view
    would lose by drawing the figure without it, in metres
    (`figure/detail.ts`; worked out when the file is built, from how far
    the surface, its shading, every expression and every joint bent as
    far as it goes would end up from where the whole mesh puts them: an
    elbow or a knee two thirds of a turn, a finger to a fist, a spine a
    little). `figure.setDetail` draws a figure with only what a view can
    show, and a crowd does it for each of its figures from who is
    looking (`crowd.update(time, view)`): anything costing under a pixel
    of the picture as it is shown is left out (`DETAIL_PIXELS`). A
    figure half the screen high is then drawn with two thirds of its
    mesh, one a sixth as high with a quarter, one a twelfth as high with
    an eighth, and the smallest with a twentieth. Standing, walking,
    waving and dancing, figures drawn so and figures drawn whole are
    not told apart at the sizes a lobby shows them; it was a quarter of
    a pixel, which drew three times the triangles for the same picture.
    A cast also keeps every figure within a most of triangles, hair
    and all (`FIGURE_TRIANGLES`, 2,000): a figure whose size shows more
    is drawn with that many all the same, its face kept three levels
    finer than its body and hair (`FACE_AHEAD`), because a face is
    looked at and is small. Across a room that is most figures, and at
    their size the picture is not told apart. But no figure is ever off
    by more than three pixels for it (`WORST_PIXELS`): one that fills
    the picture, nearer than six metres on a screen 1080 pixels high,
    is drawn with as many as keep it within them.
    Where a picture is drawn larger than it is shown and brought down,
    as the lobby's is, the size it is shown at is what counts. Three
    things in how a file is built keep its small sizes small. Where the
    surface has a seam (a hard edge round a nail, an eye's white
    against its lid) its two sides are two vertices in one place, and
    they go together, so a seam costs nothing to thin
    (`collapseOrderAcrossSeams`): left as two edges that touch, each
    finger kept 28 vertices for ever. The rims of the eyes and the
    mouth, the lid's lines and the brows hold until an eye is a few
    pixels wide, and then thin like the rest. And what is by then too
    small to show goes whole (`goesWhole`): teeth and tongue when a
    mouth open wide is two pixels tall; an eye, a brow and the mouth
    when an eye is under a pixel, after which a face is skin alone and
    its ink is not drawn at all. The coarser meshes are other lists of
    triangles over the same vertices, so nothing else is stored or
    loaded for them. In the file a coarser mesh's vertices lie all
    through the others (a mesh of a quarter of them still names the
    first and the last), and there are cards, phones' above all, that
    place every vertex between the first and the last a draw names; so
    a crowd draws from a copy of the vertices put in the order of the
    size they go at, where each size's are a run from the start. What a crowd costs on a given machine is measured
    with `tasks/avatar-figure`'s `bench` command: it stands 200 figures
    as the lobby would see them, draws them whole, by size, only those
    in the picture, in the lobby's larger picture and with next to no
    pixels, and says how long a frame of each takes there and what the
    pixels and the vertices each cost. `bench -- --room` measures a
    room as a lobby has one, visitors each with a look, a body and a
    height of their own:
    how long it takes to get them there (the file, the characters made
    on the page and by workers and how long the page stood still for
    either, every visitor's own body, their hair, each way's first
    picture and the shaders
    written for it, and for a cast how long compiling them ahead of
    that picture took) and a frame of them undressed with hair grown
    on them, as crowds and as one cast; in bodysuits and the hair from
    its file, whole and then as the lobby draws them, each as fine as
    its size shows and none over the most a figure may have; that with
    no most; with colours read once a vertex, with
    nothing worked out for a pixel (which tells what the pixels cost at
    most), and with twice as much left out by size.
-   **From a picture to a character.** A style is fitted to a picture of
    the character with `tasks/avatar-figure`'s `compare` command. It
    draws the styled figure from fixed views and sets it beside the
    picture, framed alike, and it shows each eye of the picture under a
    grid in eye widths, the unit a style is written in, and both faces
    and both noses under one for the head's own shape and the nose's.
    Given a picture of the whole character (`--body`), it draws the
    figure's outline over it, both from crown to sole under a grid in
    parts of that height: what a build is read off.
    Given a picture from the side as well (`--side`), it draws the
    figure's outline over it, both set by the place where the nose
    meets the lip, under a grid from that place: where a nose's tip,
    the lips and the chin are read off. The numbers are read off the
    grids into the style, the command is run again, and what still
    differs shows side by side; the command also prints what the
    figure itself measures, in the same words. The picture needs a
    front view with the eyes open; what that cannot show (how far the
    nose, lips, chin or ears stand out) wants the side view. `--hair` tries another
    model's hair on the figure, fitted to its head, to judge a
    hairstyle by.
-   **A described humanoid.** A sculpted character is not hand-placed
    shapes but a description (`humanoid/description.ts`): where its joints are,
    how thick its torso and limbs are, what underwear it wears, its
    palette, and its own head, hair and outfit. `buildHumanoid` makes the
    body from those numbers, complete under the clothes, in the T-pose
    avatars are animated from; dressed, only the parts that show are
    kept. The body is data today; the head, hair and outfit are still
    builders per character (`sculpts/stagehand.ts`) and are to move into
    the description too.
-   **The sculpt as meshes.** `meshSculpt.ts` cuts the same sculpt into
    ordinary triangles, once, when the avatar is built, at whatever
    density is asked for. What the tracer finds per pixel by sampling the
    sculpt (how open a point is to the light, which lock of hair it lies
    on) is stored on the vertices, and the tracer's own shading
    (`shading.ts`) runs on the mesh: still no textures, and no tracing.
    This is the route to an avatar that can be worn; it is not rigged or
    offered in the picker yet. `/dev/raymarched-avatar` shows either when
    running locally: `mode=mesh` (default, with `coarse`) or `mode=trace`
    (with `scale`), plus `naked=1`, `zoom=face` and `yaw`.

The lobby offers a figure as the avatar "Figure" (the Stagehand) and as
"Usher" (his colleague, brown-haired), each in the white bodysuit and the one
head of hair every figure avatar wears. Its URL names a variation,
`/avatars/procedural/figure?look=7` (`figureAvatarUrl` in `catalogue.ts`), so
everyone who sees it builds the same one.

A visitor can also make their own on the picker's **Custom** tab
(`lobby/MadeAvatarPanel.tsx`): start from the Stagehand or the Usher, then
sliders for skin (fairest to deepest through the character's own), hair,
eyes and bodysuit colours, build, weight and height (`procedural-avatar/made.ts`).
The address holds every slider,
`/avatars/procedural/figure?made=1.<skin>.<hair>.<eyes>.<suit>.<build>.<weight>.<height>`,
and is what is saved as the visitor's avatar, so everyone builds the same
person (`madeFigure` in `figure/vary.ts`). Colours and height are a figure's
look and cost nothing per figure. Build and weight change its shape, so they
come in a few whole steps (30 shapes a character at most), and visitors who
pick the same steps share one in a crowd. Spaces show the default avatar in
its place, as for every figure avatar.

A variation is a person of the character (`figure/vary.ts`,
`variedFigure`): the same face and hair, with a complexion, a body and a
height of its own. Which person a visitor is comes from who they are (their
account, or for a visitor without one a name kept on their device:
`lobbyAvatarUrl` in `lobby/avatarSelection.ts`), so it is theirs on every
visit and a room of visitors who all picked "Figure" is a room of different
people.

-   **Complexion.** A place on the line from the fairest skin through the
    character's own to the deepest (`SKIN_SPREAD`, 0.7 of the way either
    side; 0 gives everyone the character's own), worked out where equal
    steps look equal, so skin made deeper stays skin and does not turn grey
    or orange. A blush deepens with the skin it shows on. Irises, brows and
    hair are another brown each, as before.
-   **Body.** One of six the character comes in (`FIGURE_BODIES`): as
    drawn, lean, slight, broad, full and heavy. Each is the character's own
    build with a little more or less muscle and fat (its sliders) and its
    own frame (`frame` in a build: how much broader or narrower across the
    shoulders, and larger or smaller round the chest, waist, hips, neck,
    arms and legs, a few parts in a hundred each). They are six and not one
    for each figure because a body is a shape: a third of a megabyte of
    tables on the card for everyone who has it, and a tenth of a second to
    make, once. Drawing costs nothing more: every body is drawn from the
    same triangles in the same draws.
-   **Height.** Within four parts in a hundred of the character's, most
    near the middle (`HEIGHT_SPREAD`).

Figure avatars wear no clothes: each wears a bodysuit (`figure/suit.ts`), and a
suit is no mesh. It is part of a style (`suit`; the lobby gives everyone
`BODYSUIT`: white and close-fitting, a stand-up collar, a black stripe from
the collar down the upper back, black panels down the sides and along the
inside of the sleeves, white shoes on dark soles), and the body's own shader
draws it on the body's surface, from where each point of the figure rests:
the top to its collar and cuffs, the trousers to the ankle, the shoes, the
stripe, the panels and the seams. How it is cut is a handful of numbers in
shares of the wearer's own limbs (a sleeve to 0.5 ends at every wearer's
elbow; `fitSuit` turns them into metres on one character), kept in seven cells
of the wearer's look beside the five its skin and underwear take, so every
figure can wear another cut and other colours and all of them are still one
draw. Its edges are as soft as a pixel at any size, and a seam narrower than
a pixel fades by how much of the pixel it covers, so a far figure does not
flicker.

That is what makes it cheap. A figure in a suit is a bare figure to draw:
nothing to fetch for it, no picture on the card, no second mesh, no skin to
leave out under cloth. Thirty visitors, each a look of their own, arriving at
once (a browser drawing in software, 1280 by 720) are 8 draws and two files
(478 kB: the figure and its hair), with 9 MB of tables and 0.8 MB of meshes on
the card, and the longest frame while they arrive is 23 to 58 ms. Figure
avatars used to wear outfits, meshes with their folds painted in pictures;
the same thirty in those were 38 draws, nine files (1,978 kB) and 75 MB of
pictures, and stopped the picture for 180 to 370 ms as they arrived. The
outfits are gone.

Each pixel of a body reads twelve cells of its look where a bare one reads
five, and works the suit out; `bench -- --room` times a room in suits and says
what all of a figure's pixels cost at most (in software a frame took 287 ms,
and 181 with nothing worked out for any pixel).

One number of a suit is not only drawn. Skin goes down into the cleft between
the cheeks and cloth is drawn across it, so a suit's `ease` (0 to 1) lays the
body's own surface across its seat as cloth lies: each point of the seat that
lies in from the straight line between the points either side of it, at its
own height, is moved out towards that line by that share, and the shade its
crease had is lifted by as much (`easeSeat`). It is done once, when a
character is made; ninety of the Stagehand's 3,900 body vertices move, none
forwards, none outside the seat. A wearer of a suit eased otherwise is another shape, so `ease` is the
one part of a suit that tells characters apart (`shapeKeyOf`). `BODYSUIT` has
0.75; 0 is as close as skin. `/dev/figure-avatar?suit=1` shows a figure in the
suit when running locally.

A room of figure avatars is a room of descriptions, few alike, so the lobby
draws them as one family (`lobby/webgpu/figureFamily.ts`) and not, as it draws
avatars from files, each kind as a crowd of its own. One bare figure is read
and its clips baked once; each visitor's character is made off the page's own
thread and kept between visits (`figure/maker.ts`), and joins a cast as a row
of its tables. On the machine it was measured on, thirty visitors each with a
look of their own are there in a second to a second and a half where reading,
styling and baking each took twenty-one, and are drawn in 8 draws where that
took 150; their poses take 3 MB where each kind's own took 10. The picture is
the same: with poses kept as exactly either way, 13 pixels of 68,000 differ,
by one level of colour (a crowd of its own keeps poses at half precision,
which moves an arm by a millimetre or so). Hair is drawn with fewer triangles
the smaller its wearer is on screen, by the same rule as the figure.
`?figures=apart` draws them the old way for a visit, to compare, and
`?detail=0.25` draws the family to within that much of a pixel, as it was
(one, left out; 0 draws everyone whole). `?triangles=0` draws each figure with
as many triangles as its size shows, however many, as it was; `?worst=0`
holds every figure to the most, however near.

The first time anything is drawn, the card has to have compiled the shaders
it is drawn with, and the picture waits on that. The family has it done
before: what every figure avatar is drawn with is compiled in the background
as soon as there is a family, and what a visitor wears before that visitor
is added (`FigureCast.rehearse`), so a visitor comes in a moment later and
the picture does not stop for it. The picture is the same to the pixel. The
engine compiles ahead one call at a time, so everything that compiles ahead
on the lobby's renderer takes turns (`lobby/webgpu/compileInTurn.ts`), and a
cast compiles together whatever was asked for while it waited.
`?shaders=late` leaves the compiling to the first picture for a visit, to
compare.

A figure's colours are a row of a table, and every pixel of a body or of a
head of hair reads its figure's cells of it. They can be read by each vertex
instead and handed on to its pixels as they are (`looksOnce`): the same
picture to the pixel, with the table read where there are fewer to read it.
Which that is depends on the size a figure is drawn at (a small one has more
vertices than pixels) and on the card, and in a software browser neither way
was the quicker, so pixels go on reading it. `?looks=vertex` has vertices
read it for a visit, and `bench -- --room` times a room both ways.

Hair is worn from one small prebuilt file (`figure/hairFiles.ts`): Sakurada's,
taken from another model by `npm run hair`. It is one mesh for everyone, in
each wearer's own brow colour, carried by the head's bone, and every figure
avatar wears it whichever variation it is. In the family it is something a
character wears (`figure/castHair.ts`), so a room's hair is one draw at each
size, and no character has to have hair grown on it to arrive. The cuts a
figure can grow (see above) are not worn in the lobby.

The hair is 5,998 triangles whole, in 84 locks, each a closed piece. Its file
says when each of its vertices can go, as the figure's does (`npm run hair --
--order` works that out for a file as it lies, and `npm run hair` for one it
makes), by the figure's own way of thinning: vertices are folded along the
surface and no piece is ever opened, so a lock thins to a few triangles as
long and as wide as it was and the hair keeps its outline and its cover.
Thinned as far as it goes that is still four or five triangles a lock, 380 on
a head a few pixels wide. But most locks lie on other locks, so far off a
lock goes whole once the rest of the hair lies within half the size's
tolerance of all of it, over it or under it (`locksGo`): what shows in its
place is the hair it lay on. Eighty of the 84 are still there at twenty
metres, 59 at forty, 30 on the smallest head. (Cut down by a general
simplifier, as it was before, far hair lost locks whatever lay under them:
holes opened to the scalp at twenty metres and the head was all but bald at
forty.) At ten and twenty metres in the lobby a head of it is 410 triangles,
at forty 290, and never fewer than 130.

By its size on a screen 1080 pixels high, through the lobby's camera, a
figure avatar in its suit and hair is drawn with:

| Where it stands  | Pixels tall | Triangles | By its size alone | At first |
| ---------------- | ----------: | --------: | ----------------: | -------: |
| Your own, at 3 m |         495 |     6,500 |            11,100 |   17,300 |
| 6 m              |         283 |     2,600 |             7,200 |   17,000 |
| 10 m             |         175 |     1,850 |             4,100 |   16,000 |
| 20 m             |          89 |     1,630 |             2,100 |   11,800 |
| 40 m             |          45 |     1,130 |             1,250 |    7,900 |

Whole, it is 17,350 (body 7,340, hair 5,998, face 3,272, ink 736), which is
what is drawn when one fills the screen. The catalogue's Summer, one mesh
from a file, is 2,756 at any of these distances but the last, where the
lobby draws its far mesh of 938. So from six metres to thirty a figure is
drawn with fewer triangles than Summer, and nearer than six with more: at
that size 2,000 would show. Between thirty metres and forty-five Summer's
far mesh is the lighter; beyond that the figure is again (810, and 650 on
the smallest). A room of 200 visitors within 24 metres, 77 of them in the
picture (`bench -- --room`), is 155,000 triangles in 30 draws, where by size
alone it was 237,000 and the same 77 as Summers are 212,000.

The hair file in the repository was made for the figure as it was then. Made
again from the same model now, it comes out a few triangles different. So it
is kept as it lies and packed where it lies, not made again (giving it its
order changes none of its own numbers); making it again changes how its
wearers look, and the test that pins its numbers (`figure/packed.test.ts`)
says so.

To see many at once when running locally, open the lobby with
`?crowd=40`: a staged crowd, seen by you only, each a person of its own.
`?wear=figure` wears it for that visit without saving it.

Saved as your avatar, a generated character is used in the lobby. Gallery
spaces don't build them yet and show the default avatar there.

:::
