# Changing a space you already have

A space is a gallery or a world made in Oncyber's studio, at
`oncyber.io/<link>` or `oncyber.io/spaces/<id>`. Its owner, and anyone the
owner made an editor, can let an agent change it from a terminal. Nothing
is published on its own: what you push is the space, and visitors see it
on their next load (a world script lands in open spaces without one).

There are two things to change, each as a file:

-   **Its content**: the artworks on the walls, the kitbash (terrain,
    meshes, lights, water, where visitors arrive) and its info (name,
    description, sky and light).
-   **Its world script**: code that runs on top of it for every visitor. A
    mini game, characters, things that move or glow, a quiz at each
    artwork, a HUD.

Neither is a game: there is no `oncyber check` or `oncyber publish` for a
space. For something a script can't do (its own renderer, its own server,
rounds for a party), make a game (`npx oncyber new <id>`), and link it from
the space's description.

## Sign in and find the space

```sh
npx oncyber login            # once; --code where no browser reaches you
npx oncyber world spaces     # this account's spaces: name, link, id, visits
```

`<space>` in every command below is the space's link (`my-gallery`), its
address (`https://oncyber.io/my-gallery`) or its id. Only spaces the account
owns or edits can be changed; the site refuses the rest.

## Ask first

Visitors see a push at once. Before the first one, say in one message
what you will change and ask anything you can't tell (which artworks, how
the game should feel, whether it is for everyone or for a party). Take a
snapshot before a large change; a push of ten changes or more takes one by
itself.

## Its content

```sh
npx oncyber world pull <space>       # -> <id>.world.json, and <id>.world.base.json
# change <id>.world.json
npx oncyber world push <space>       # sends what differs from the pull
npx oncyber world snapshot <space> "before the new hang"
```

`<id>.world.json` is `{ "id", "info", "artworks", "kitbash" }`. Leave
`<id>.world.base.json` alone: the push compares with it, and a pull
rewrites both.

-   **`artworks`**, by id. Each has `position`, `rotation` (radians) and
    `scale` as `{ x, y, z }`, and `data`, the work it shows. Move, turn,
    resize or take away the ones there; adding a new work needs its file
    uploaded, which is the studio's to do.
-   **`kitbash`**, by id. Each item has a `type` (`terrain`, `mesh`,
    `lighting`, `water`, `spawn`), `kit: "cyber"`, its own `id` and the
    fields of its type. A new item must have them all, or the push is
    refused with the field that is wrong. Copy an item of the same type
    from the file and change it.
-   **`info`**: `headline` (its name), `description`, the sky and light in
    `roomParameters`. Only the space's owner may change info (an editor's
    push that changes it is refused whole: leave info as pulled), and the
    site keeps a few fields for itself (its link, its room, its pictures):
    a push says so and leaves them out.

A push the site refuses says why and writes nothing; the file keeps your
change to fix and push again.

## Its world script

One script to a space. It runs for every visitor, in a sandbox beside the
space: it has no network, no page and no visitor's account, and changes the
space only through what it is given (`world script reference` lists it).

```sh
npx oncyber world script reference     # everything a script may use: read it first
npx oncyber world script pull <space>  # -> <id>.world-script.js (a starter if it has none)
npx oncyber world script check <file>  # parses as a script, with only what it is given
npx oncyber world script push <space>  # open spaces add it to what is running
npx oncyber world script push <space> --rewind   # open spaces start it again
npx oncyber world script clear <space> # the space has no script
```

-   The first line, `// name: <name>`, names it.
-   `<file>.base.json` records the save the file builds on. A push that
    builds on an older save than the space has is refused: someone
    changed it meanwhile. Pull into another file, carry the change over,
    push that.
-   `<file>.style.json` is the space's look (palette, mood): what the
    script makes is drawn in it. Pull writes it when the space has one;
    push saves it with the script when it is there. Without one, things
    are plain.
-   Push without `--rewind` when the change can be added to what is
    running (a new thing, a tweak). Use `--rewind` for new rules or a new
    game: each open space starts it from the beginning.
-   `check` does not run it: open the space after a push and look. In a
    space that is open, a push that throws is not swapped in; it keeps
    what was running.

The space's AI sidebar writes the same scripts, through the same save. It
is in early access, because each request is paid for; writing one yourself
and pushing it is open to every space's owner and editors.
