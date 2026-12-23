import type { Persona } from "@features/cafeTerrace/townsfolk";
import type { ParkTurn } from "./parkCast";

export const simple = (s: string) =>
    s
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();

export function repeats(turns: ParkTurn[], line: string) {
    const key = simple(line);
    return (
        !key ||
        turns.some((t) => t.from === "townsperson" && simple(t.text) === key)
    );
}

// Work only on a private turn already addressed to this character. Never
// match nicknames against room chat or modify the text seen by a model.
export function question(person: Persona, raw: string) {
    const words = simple(raw)
        .replace(/^(?:so|well|ok|okay) /, "")
        .split(" ");
    const name = simple(person.name);
    const isName = (word: string) =>
        word === name || (person.cast === "luna-music" && word === "fritz");
    if (isName(words[0])) words.shift();
    if (isName(words.at(-1))) words.pop();
    if (
        words.length > 1 &&
        /^(hey+|hi+|hello+|yo+|hiya|moin|hallo)$/.test(words[0])
    ) {
        words.shift();
        if (isName(words[0])) words.shift();
    }
    return words.join(" ");
}

// A small exchange per counter. The second line answers a short follow-up
// about the first. Keep their actual words in the thread as the only state.
const stories: Record<
    string,
    { opening: string; detail: string; pick: string; reason: string }
> = {
    "luna-music": {
        opening:
            "Hey! I’m stacking cans. I used to play Odeon on lemonade bottles here until someone drank my high note.",
        detail: "I tapped each bottle with a spoon. The less lemonade in it, the higher it rang.",
        pick: "I’d take the baton at the Concert Stage. Put on Odeon and bring up the piano.",
        reason: "I love the way the tune skips over that steady left hand. I can never keep both parts going on my bottles.",
    },
    "luna-gate": {
        opening:
            "Hey! I’m checking every ticket for four sevens. I’ve got three in a row twice today.",
        detail: "My gran used to save the lucky ones in a biscuit tin. I still keep the first one she gave me in my pocket.",
        pick: "I’d ride the Ferris wheel at the far end of the main walk. Take someone with you.",
        reason: "From up there you can see the whole fair light up, right down to my little window.",
    },
    "luna-mirror": {
        opening:
            "You’re just in time. I’ve been trying to get my reflection to take the rest of my shift.",
        detail: "Every time I point at the counter, she points right back at me. We’re getting nowhere.",
        pick: "I’d try the Dalídom. Stand right in the middle and look up.",
        reason: "One step to the side and all those little versions of you go in different directions.",
    },
    "luna-chairs": {
        opening:
            "Pretty good! I finally found the squeak in the flying chairs.",
        detail: "I listened for it every time the blue chair came round. Turned out it was my shoe.",
        pick: "The flying chairs, of course. Press Space to switch rows once you’re seated.",
        reason: "That first moment when your feet leave the ground gets me every time.",
    },
    "luna-boats": {
        opening: "Moin! Dry socks so far today. That’s a good shift down here.",
        detail: "First day on the landing I stood right by the bow. Took me the whole afternoon to dry out.",
        pick: "Take a swing boat out. Start with a long swing and keep an eye on the first bend.",
        reason: "I grew up on the Elbe. Give me a paddle and a stretch of water and I’m happy.",
    },
    "luna-orchard": {
        opening:
            "I’m tasting the lemonade. Haven’t decided if it needs more sugar or if I’ve just had too many lemons.",
        detail: "I used to sell apples at the docks. After a whole summer of that, even the sour ones tasted sweet.",
        pick: "I’d take a lemonade up to the blue tree pavilion and watch the waltz.",
        reason: "My feet know the steps better than I do. They start going every time I hear that tune.",
    },
};

// Only match an entire greeting. “What's up with the boats?” is a
// question about the boats. It must never be swallowed by a salutation.
function checkIn(q: string) {
    const line = q
        .replace(/ (today|man|dude|bro|there|rn)$/, "")
        .replace(/\bwhat s\b/g, "whats")
        .replace(/\bhow s\b/g, "hows")
        .replace(/\bu\b/g, "you")
        .replace(/\br\b/g, "are");
    return (
        /^(?:whats? ?up+|wh?[au](?:s+|z+)(?:a|u)p+|whaddup|su+p+|wsp|whats (?:good|happening|going on))$/.test(
            line
        ) ||
        /^(?:what (?:are )?you (?:up to|doing?)|wyd|hru|howdy)$/.test(line) ||
        /^(?:how (?:are )?you(?: doing?)?|how(?:s| is) (?:it goin[g]?|your day|life)|how are things|how do you do)$/.test(
            line
        ) ||
        /^(?:good |great |fine |i m good |im good )?(?:and you|you|wbu|hbu|how about you)$/.test(
            line
        )
    );
}
const followUp =
    /^(?:how|how come|why|really|what|go on|tell me more|and|then what|what happened|for real|wdym|what do you mean|how (?:do|did|can) (?:you|u) (?:do|play) (?:that|it)|show me|no way|seriously)(?: though)?$/;
const namePattern =
    /(?:^|[,!?.]\s*|^please )(?:my name is|call me|my name['’]s|i go by)\s+([\p{L}][\p{L}’'-]{0,27})(?=[!,.?\s]|$)/iu;
function introduced(text: string) {
    return text.match(namePattern)?.[1];
}

export function smallTalk(person: Persona, turns: ParkTurn[], q: string) {
    const story = stories[person.cast];
    if (!story) return;
    const previous = turns.at(-2)?.text;
    const last = turns.at(-1)?.text || "";
    const say = (...lines: string[]) =>
        lines.find((line) => !repeats(turns, line));
    const name = introduced(last);
    if (name && !/\b(?:who|what|where|how|why|when|can i|could i)\b/.test(q)) {
        return say(
            `Nice to meet you, ${name}. I’m ${person.name}.`,
            `Got it, ${name}!`
        );
    }
    if (
        /^(?:what(?: s|s| was| is) my name|do you remember (?:me|my name)|who am i|what did i (?:tell|ask) you to call me)$/.test(
            q
        )
    ) {
        const saved = turns
            .slice(0, -1)
            .reverse()
            .filter((t) => t.from === "visitor")
            .map((t) => introduced(t.text))
            .find(Boolean);
        return saved
            ? say(
                  "You told me to call you " + saved + ".",
                  "I remember, " + saved + "!"
              )
            : "I don’t think you’ve told me yet. I’m " + person.name + ".";
    }
    if (
        person.cast === "luna-music" &&
        /^(?:can i call you fritz|do you go by fritz|is it fritz or fritzi)$/.test(
            simple(last)
        )
    )
        return "Fritzi, but my friends call me Fritz. You can too.";
    if (checkIn(q))
        return say(
            story.opening,
            story.detail,
            person.lines[0],
            person.lines[2]
        );
    if (
        /^(?:who are you|what(?: s|s| is) your name|what do (?:u|you) do(?: here)?|tell me about yourself|do you work here)$/.test(
            q
        )
    )
        return say(
            `I’m ${person.name}, the ${person.role}.`,
            story.opening,
            story.detail
        );
    if (
        /^(?:what (?:do you recommend|should (?:i|we) (?:do|ride|try)(?: first| here| next)?|would you (?:do|pick|ride))|(?:what s|whats|what is) your fav(?:ou?rite)?(?: ride| attraction| place| part)?|any (?:tips|suggestions|recommendations))$/.test(
            q
        ) &&
        !turns.some(
            (t) =>
                t.from === "visitor" &&
                /quiet|afraid|dizzy|heights|gentle|thrill|fast|calm|scared|relax|adventure/.test(
                    simple(t.text)
                )
        )
    )
        return say(story.pick, story.reason, person.lines[2]);
    if (followUp.test(q)) {
        if (previous === story.pick) return story.reason;
        if (previous === story.opening) return story.detail;
    }
    if (
        /^do you (?:like|love|enjoy) (?:it|your job|working here)$/.test(q) &&
        previous?.includes(person.role)
    )
        return "I do. " + story.reason;
    if (
        /^(?:lol+|lmao|haha(?:ha)*|that s funny|good one|you re funny|hehe+)(?: man)?$/.test(
            q
        ) ||
        /^(?:😂|🤣)+$/u.test(last.trim())
    )
        return previous === story.opening
            ? story.detail
            : say(
                  "Ha! I’ll take that as a compliment.",
                  "You’re making me laugh now."
              );
    if (
        /^(?:i m |im |i am |doing )?(?:good|great|pretty good|fine|not bad|chilling|just chilling|having fun)(?: thanks)?$/.test(
            q
        )
    )
        return say(
            "Glad to hear it. Have you had a favourite ride so far?",
            story.pick
        );
    if (
        /^(?:i m |im |i am |feeling )?(?:tired|sad|lonely|not great|not good|having a bad day)$/.test(
            q
        )
    )
        return "I’m sorry. You can stay and talk with me for a bit if you like.";
    if (
        /^(?:thx|ty|thanks|thank you|thank u|cheers|danke)(?: so much| a lot| man| dude| bro)?$/.test(
            q
        )
    )
        return say("Any time!", "You’re welcome.", "My pleasure.");
    if (/^(?:bye|goodbye|see ya|cya|see you|tschuss)(?: later)?$/.test(q))
        return say("Tschüss! Enjoy the rest of the fair.", "See you around!");
}
