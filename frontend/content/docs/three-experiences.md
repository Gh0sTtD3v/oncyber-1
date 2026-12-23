---
title: Bring your own world
description: Make a 3D experience or game with three.js and publish it on Oncyber with one command.
order: 3
---

# Bring your own world

Any 3D experience you make with three.js (or another engine) can run inside
Oncyber: a game, a show, a place to hang out. You write the world; Oncyber
brings the people.

## What you get

-   **Visitors arrive as themselves.** They walk in from the lobby with the
    same identity, avatar and friends, and keep chatting and talking while
    they're in your world.
-   **One way to move.** The lobby and both starters share a thumbpad
    on phones. Steer as you walk or drag the view with a second finger.
    Desktop visitors keep the same movement keys.
-   **Safe by default.** Your world runs in a sandbox. It never touches a
    visitor's account or wallet; Oncyber's page owns all of that.
-   **Light by default.** Your models are compressed when you publish
    (KTX2 textures, compressed meshes), so they load fast on phones too.

## Publish one

You need Node 22.18 or newer and oncyber 0.3.0 or newer
(`npx oncyber --version`). If npm still has an older release, follow
the [SDK archive instructions](https://github.com/oncyberio/oncyber/blob/main/games/cli/README.md#install).

```sh
npx oncyber@latest new my-world --name "My World" --experience   # a place; leave out --experience for a game
cd my-world && npm install
npm install --save-dev playwright   # the check's browser (`npx playwright install chromium` only if none is installed)
npx oncyber check      # it runs your world in a real browser
npx oncyber login      # once
npx oncyber publish    # prints oncyber.io/games/my-world
```

A new world starts as a draft: it works at its link and shows under "My
games" in your profile, marked Draft. Send friends the link: a world made
with `--experience` is one place for everyone who opens it. Oncyber's staff
pick what the homepage shows.

:::details For coding agents

Read [/games/llms.txt](/games/llms.txt) first: what a world must do, what is
optional (lobby arrival, avatars, animations, walking, parties, voice, your
own models, saved data), and the SDK helper for each. `npx oncyber docs`
prints the same guide in a terminal.

:::

## Help build it

This is open work. Start with [Contribute](/docs/contributing), and see
[Multiplayer](/docs/multiplayer) and [Avatars](/docs/avatars) for how
identity and presence work in Oncyber's own spaces.
