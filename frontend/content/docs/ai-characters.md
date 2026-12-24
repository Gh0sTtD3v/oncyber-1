---
title: AI characters
description: Avatars visitors talk to out loud. Make bots in the AI bots dashboard with your own OpenAI key, then pick one for an avatar in Studio.
order: 6
---

# AI characters

Any avatar placed in a world can become an AI character: visitors with a mic
walk up and talk to it out loud, and it answers in its own voice. Its words
appear in the world's chat as a transcript.

You bring your own OpenAI account. Oncyber only keeps your key safe and
starts each conversation; nobody else sits in between or bills for it.

## Make a bot

Open the **AI bots** dashboard at [/ai-bots](/ai-bots) and sign in.

1. Paste your **OpenAI API key** (create one at platform.openai.com). The
   server checks it with OpenAI and keeps it; the dashboard only ever shows
   its last characters again. All your bots use it.
2. Click **New bot** and give it a **name**, **instructions** (who it is,
   how it talks) and a **voice**.
3. Add **knowledge**: .txt, .md, .csv, .json, .html or .pdf files it can
   answer from. They're read in your browser and only their text is sent.

Each bot has an ID (`bot_…`) you can copy.

## Put it in a world

In Studio, select an avatar (or place one with **AI for new avatars** on in
the avatar picker), switch **AI** on, and choose your bot from the **Bot**
menu, which lists your bots by name and ID.

A bot only talks in worlds its owner edits, so nobody can spend your key by
putting your bot's ID in their world.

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
-   **Signed-out visitors** can only talk to it when you allow it.

## What it costs

Every conversation is billed by OpenAI to the account whose key the bot's
owner set. Set a monthly spending limit there: when it's reached, characters
say so instead of answering. Oncyber also limits how many conversations one
visitor and one world can start in a short time.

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
-   At most 12,000 characters of knowledge go into the instructions, across
    all of a bot's files.

:::
