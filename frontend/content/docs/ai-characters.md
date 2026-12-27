---
title: AI characters
description: Avatars visitors talk to out loud or message, that walk around and guide them to artworks. Make bots in the AI dashboard with your own OpenAI key, then pick one for an avatar in Studio.
order: 6
---

# AI characters

Any avatar placed in a world can become an AI character: visitors with a mic
walk up and talk to it out loud, and it answers in its own voice. Its words
appear in the world's chat as a transcript and in a speech bubble over its
head. Visitors can also message it in the chat, and it can walk around the
world, come to a visitor or take them to an artwork.

You bring your own OpenAI account. Oncyber only keeps your key safe and
starts each conversation; nobody else sits in between or bills for it.

## Make a bot

Open the **AI** dashboard at [/ai](/ai) and sign in.

1. Paste your **OpenAI API key** (create one at platform.openai.com). The
   server checks it with OpenAI and keeps it; the dashboard only ever shows
   its last characters again. All your bots use it.
2. Click **New bot** and give it a **name**, **instructions** (who it is,
   how it talks) and a **voice**.
3. Add **knowledge**: .txt, .md, .csv, .json, .html or .pdf files it can
   answer from. They're read in your browser and only their text is sent.
4. Optionally upload a **picture** for its name tag and the people list.
   Without one, it shows the avatar's own picture.

Each bot has an ID (`bot_…`) you can copy.

## Put it in a world

In Studio, select an avatar (or place one with **AI for new avatars** on in
the avatar picker), switch **AI** on, and choose your bot from the **Bot**
menu, which lists your bots by name and ID.

A bot only talks in worlds its owner edits, so nobody can spend your key by
putting your bot's ID in their world.

## Walking and guide spots

A character can walk around the world: to the visitor talking to it, to an
artwork, around nearby, or back to where you placed it. It does so when a
visitor asks ("come here", "show me the painting by the window"), out loud
or in a message; every bot is told it can, so its instructions don't have to
say so.

It also knows the world's artworks: each one's title, artist, year, medium,
description and curator notes, from the artwork's details in Studio. Fill
those in and it can tell visitors about them.

-   **Guide spots.** Each artwork has a guide spot, where a character stands
    to present it. Select the artwork in Studio and open **Guide spot** to
    move or turn it; a see-through guide shows where it is. Without one, it
    stands in front of the artwork.
-   **Where it can walk.** It walks on the world's walkable area, worked out
    from the world's floors and walls. In Studio, **World settings ›
    Walking** shows that area and lets you change how far it keeps from
    walls, how high a step it can take and how steep a slope it can climb.
-   **Walk speed and stride.** Set per character in its AI section, so its
    feet match the ground.

## What visitors get

-   **Multiplayer or private.** By default a character is multiplayer: one
    conversation for the whole room, everyone nearby hears it, and what is
    said shows in everyone's chat. Switch on **Private** for single player:
    each visitor talks to it alone, only they hear it, and what is said
    stays in their own chat. Each visitor within its range is then a
    conversation of its own, so it costs more in a busy world.
-   **Hearing range.** It only hears people within its range (5 m unless you
    change it). Farther away, their voice never reaches the model: no
    transcript, no answer, no cost. **Global** lets it hear everyone in the
    world.
-   **Answer only when named.** Useful with several characters, or a busy
    room: it stays quiet until someone says its name, or one of the other
    spellings you list. When several are named, the first one named answers.
-   **Messages.** Visitors can message a character in the chat, as they
    would another visitor: pick it from the chat's conversations, or press
    **U** for the people list and choose it under **AI characters**. It
    answers in text, from the same instructions, knowledge and artworks,
    and can walk or play an animation as it does when talking. A
    conversation lasts until the visitor leaves the world.
-   **Signed-out visitors** can only talk to it or message it when you allow
    it.

## What it costs

Every conversation and every message is billed by OpenAI to the account
whose key the bot's owner set. Set a monthly spending limit there: when it's reached, characters
say so instead of answering. Oncyber also limits how many conversations one
visitor and one world can start or send in a short time.

:::details How it works

-   Keys are stored sealed on the server (`utils/ai/userOpenAiKey.ts`), one
    per account, and never sent to a browser. Bots and their knowledge are
    stored server-side too (`utils/ai/aiBots.ts`, `utils/ai/botKnowledge.ts`).
-   To start a conversation, the server reads the avatar's bot from the saved
    world, checks the bot's owner edits that world, builds the instructions
    from the bot and its files, and asks OpenAI for a one-minute token for
    that one session (`utils/ai/realtimeSession.ts`).
-   One visitor's browser runs each character for the whole room: it hears
    the people in range, plays the character's voice and mixes it into what
    the room hears (`features/ai-avatar/voice/`).
-   A message is answered by the server the same way, with the
    conversation so far (`pages/api/_v2/ai/avatarText.ts`,
    `utils/ai/textReply.ts`). OpenAI is asked not to store it. The server
    checks each walk or animation the model asks for; the visitor's page
    carries it out, through the room's host for a shared character.
-   Walking uses a navigation mesh built in the browser from the world's
    collision triangles (`features/ai-avatar/navmesh/`).
-   At most 12,000 characters of knowledge go into the instructions, across
    all of a bot's files.

:::
