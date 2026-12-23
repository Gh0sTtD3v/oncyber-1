import type { Persona } from "@features/cafeTerrace/townsfolk";
import type { ParkTurn } from "./parkCast";

import { simple, smallTalk, question, repeats } from "./smallTalk";
export { repeats } from "./smallTalk";
const rides = [
    [
        /\b(haring|painted carousel)\b/,
        "01",
        "Painted Carousel",
        "Keith Haring",
        "Look for the yellow screens beside the white wheel. Ride a figure, then press Space to switch.",
    ],
    [
        /\b(chairs?|scharf|chair swing)\b/,
        "02",
        "Chair Swing",
        "Kenny Scharf",
        "Take the left fork just inside the gate. Press Space to switch rows on the Chair Swing.",
    ],
    [
        /\b(wheel|gondolas?|basquiat)\b/,
        "03",
        "Ferris Wheel",
        "Jean-Michel Basquiat",
        "Walk to the white wheel at the far end of the main path. A gondola has two seats.",
    ],
    [
        /\b(boats?|river|attersee|paddle|paddling|rafting)\b/,
        "04",
        "Swing Boats",
        "Christian Ludwig Attersee",
        "Take the dirt path past the concert shell to the tall red frame by the crosswalk.",
    ],
    [
        /\b(brauer|carousel of dreams|animal carousel|bird mounts?|flying birds?|take flight|firebird|fly a bird|fly on a bird)\b/,
        "05",
        "Carousel of Dreams",
        "Arik Brauer",
        "Look for the painted animals beyond the Concert Stage. Switch figures with Space until you see Take flight.",
    ],
    [
        /\b(dali|dalidom|mirrors?|mirror room)\b/,
        "06",
        "Dalídom",
        "Salvador Dalí",
        "Take the dirt path past the boats. Walk between the curtains and stand in the centre under the triangular mirrors.",
    ],
    [
        /\b(tree|hockney|waltz|waltzing)\b/,
        "07",
        "Enchanted Tree",
        "David Hockney",
        "Look for the blue striped pavilion past the red spikes. Step inside and choose Waltz.",
    ],
    [
        /\b(maze|labyrinth|lichtenstein|glass maze)\b/,
        "08",
        "Glass Labyrinth",
        "Roy Lichtenstein",
        "Walk into the coloured walls behind the Concert Stage. Choose Show trail and follow the gold dots to the other door.",
    ],
    [
        /\b(pencils?|brus|lost hat|night flight|reels?)\b/,
        "09",
        "Pencil Pavilion",
        "Günter Brus",
        "Beyond the boats, look for the blue roof. Choose Next reel to browse The lost hat, Night flight and The chase. Crank starts the story.",
    ],
    [
        /\b(inflatable|traumstation|dodge game|balloons?)\b/,
        "10",
        "Inflatable Sculpture",
        "André Heller",
        "Follow the left path past the flying chairs. Step inside the red spikes and choose Enter for the dodge game.",
    ],
    [
        /\b(chapel|wedding|marry|certificate)\b/,
        "11",
        "Wedding Chapel",
        "André Heller",
        "Follow the right fence to the two figures. At the altar use Choose partner to invite someone or name a dedication.",
    ],
    [
        /\b(deix|palace of the winds)\b/,
        "13",
        "Palace of the Winds",
        "Manfred Deix",
        "Head beyond the Ferris wheel. Choose Open at the stage, then try Trio or Solo.",
    ],
    [
        /\b(flower dial|flowers?|meadow)\b/,
        "17",
        "Flower Dial",
        "",
        "Just past the painted animals, look for the dial on the left. Choose Open the flowers to visit the meadow.",
    ],
    [
        /\bshadow ballet\b/,
        "18",
        "Shadow Ballet",
        "",
        "Find the little stage at the back of the park. Choose Play, then try Next dance.",
    ],
    [
        /\b(picture puzzle|vexierbild)\b/,
        "19",
        "Picture Puzzle",
        "",
        "Make the eyes, noses and mouths line up. Turn the highlighted row and use Next row to move down. Shuffle appears once they match.",
    ],
    [
        /\b(night owl|owl)\b/,
        "20",
        "Night Owl",
        "",
        "Look by the right fence. Choose Watch eyes, then repeat the owl’s pattern with Left and Right.",
    ],
] as const;
function topic(text: string) {
    // The spiral has its own unnumbered map link, distinct from the glass maze.
    if (/\b(spiral|schmogner|age d or|rimbaud)\b/.test(text))
        return [
            /spiral/,
            "",
            "Spiral Labyrinth",
            "Susanne Schmögner",
            "Choose Spiral Labyrinth on the map. Visit center takes you to Arthur Rimbaud’s L’Âge d’or. Take poem or Walk deeper, then choose Exit spiral to leave.",
        ] as const;
    return rides.find((row) => row[0].test(text));
}
/** The stop number a line is about ("03"), for a worker pointing toward it. */
export function stopOf(line: string): string | undefined {
    const text = line.toLowerCase();
    const said = /\bstop (\d\d)\b/.exec(text);
    if (said) return said[1];
    return topic(text)?.[1] || undefined;
}
const music = [
    [
        /\b(por una cabeza|gardel|opening tango)\b/,
        "Por Una Cabeza",
        "Carlos Gardel",
        "the opening tango",
    ],
    [
        /\b(morning mood|grieg|grier|peer gynt)\b/,
        "Morning Mood",
        "Edvard Grieg",
        "the flute and oboe trading the morning melody",
    ],
    [
        /\b(sobre las olas|over the waves|rosas)\b/,
        "Sobre las olas",
        "Juventino Rosas",
        "the waltz, one strong beat and two light ones",
    ],
    [
        /\b(odeon|nazareth)\b/,
        "Odeon",
        "Ernesto Nazareth",
        "the grand piano with the orchestra in this Brazilian tango",
    ],
    [
        /\b(entertainer|joplin)\b/,
        "The Entertainer",
        "Scott Joplin",
        "the closing ragtime piece",
    ],
] as const;
function attribution(place: NonNullable<ReturnType<typeof topic>>) {
    const [, number, title, artist] = place;
    const credit = artist
        ? title + " is by " + artist
        : title + " is a Park edition attraction";
    return (
        credit +
        (number
            ? ". Look for stop " + number + "."
            : ". Use its own link on the map.")
    );
}

const specific =
    /\b(who|painted|made|created|artist|designed|built|whose|creator|wrote|composed|composer)\b/;
export function guideAnswer(
    person: Persona,
    turns: ParkTurn[]
): string | undefined {
    const raw = turns.at(-1)?.text || "";
    const q = question(person, raw);
    const chat = smallTalk(person, turns, q);
    if (chat) return chat;
    const recent = turns.slice(0, -1).reverse();
    const prior = simple(recent[0]?.text || "");
    const say = (...choices: string[]) =>
        choices.find((s) => !repeats(turns, s));
    // Use only private turns and explicit references. In particular "can I"
    // on its own does not mean the gallery.
    const here = person.cast === "luna-music";
    if (
        /\bcarousel\b/.test(q) &&
        !topic(q) &&
        /\b(which|where|who|ride|made|painted)\b/.test(q)
    )
        return "Keith Haring’s Painted Carousel is stop 01 by the wheel. Arik Brauer’s Carousel of Dreams is stop 05, with the flying birds.";
    if (
        /\b(where|find|which way|get to)\b/.test(q) &&
        /\b(lemonade|limonade|drink|bottle)\b/.test(q)
    )
        return here
            ? "This is the can game. Look for the Limonade stands by the Chair Swing or on the west walk."
            : "Look for the Limonade stands by the Chair Swing or on the west walk.";
    const gallery =
        /\b(cans|soup can|gold can|can game|can stand|can booth|schiessbude|schießbude|shooting (?:gallery|stand|booth)|gallery)\b/;
    const atStand =
        here &&
        !topic(q) &&
        !/\b(music|marching|orchestra|song|concert|band|stage|pip)\b/.test(q) &&
        /\b(this (game|stand|booth)|your (game|stand|booth)|play here|play this|dolls?|toys?|plushies|what do you do here|round|high scores?|leaderboard|gold|streak)\b/.test(
            q
        );
    // A direct question about another place ends the counter conversation.
    const followGallery =
        /\b(cans|can game|gold can|schießbude|play stand|watch stand|two stands|west stands)\b/.test(
            prior
        ) &&
        /^(and |but )?(how|can (i|we)|what|do (i|we)|is it|why|where|who|when|how long|with a friend)\b/.test(
            q
        ) &&
        !/\b(orchestra|band|concert|conductor|conduct|stage|drinks?|lemonade|pip|wheel|luna luna)\b/.test(
            q
        ) &&
        !topic(q) &&
        !music.some(([p]) => p.test(q));
    if (gallery.test(q) || atStand || followGallery) {
        if (/\b(dolls?|toys?|prizes?|plushies|take home)\b/.test(q))
            return say(
                "The little dolls stay here, above the cans. Look for the tiny sunglasses!",
                "The plushies stay on their hooks. You can check your place on the high scores sheet."
            );
        if (
            /\b(high scores?|leaderboard|score sheet|scores|rank|paper)\b/.test(
                q
            )
        )
            return "Press I for High scores at the gallery counter. Press I again to put the sheet down.";
        if (/\b(again|restart|replay|go back|exit|leave)\b/.test(q))
            return "After the round, R plays again and E takes you back from the can game.";
        if (/\b(where|find|which way)\b/.test(q))
            return say(
                here
                    ? "Right here at the Schießbude! Pick either open stand under the hanging dolls."
                    : "Take the west walk past the Chair Swing. Look for Fritzi’s two stands under the hanging dolls at the Schießbude.",
                "The can game is on the west side, between the Chair Swing and the red spikes."
            );
        if (
            /\b(two|friends?|together|watch|multiplayer|busy|turns?|both|players|people|share)\b/.test(
                q
            )
        )
            return say(
                "Two can play at once, one per stand. Choose Play stand 1 or 2. Watch stand lets you follow a friend’s round.",
                "The can game has two stands. If both are busy, choose Watch stand and join when one opens."
            );
        if (
            /\b(streaks?|points?|score|clear)\b/.test(q) &&
            !/\b(gold|bonus)\b/.test(q)
        )
            return "Each fallen can earns 10 points times your streak, up to five times. Clearing the shelf adds 50 more.";
        if (/\b(gold|bonus|tips?)\b/.test(q))
            return say(
                "A gold can adds 30 points. Your first five gold hits also add half a second each.",
                "The gold can still gives 30 extra points after five hits, but the time bonus stops."
            );
        if (/\b(how long|time|timer|seconds|duration)\b/.test(q))
            return "The can game starts with 15 seconds. The clock starts on your first shot.";
        return say(
            "Choose Play stand at the counter. Click or tap a can to start your 15 seconds, or use the arrows and Space.",
            "Look for the gold can for extra points. Clear all the cans for a fresh rack."
        );
    }
    if (/\b(pip|tour guide|guided tour|park tour)\b/.test(q))
        return "Find Pip near the entrance and choose Tour with Pip. Next stop continues the walk, and End tour lets you leave early.";
    if (
        person.cast === "luna-boats" &&
        /\bluna luna\b/.test(q) &&
        /\b(special|love|favourite|favorite)\b/.test(q)
    )
        return "For me it’s hearing people laugh on the river, then seeing them look up at Basquiat’s wheel. Here you can ride the art.";
    if (
        /^(?:where can (?:i|we) go|what can (?:i|we) do|any rides?) (?:with (?:a|my) friend|for two|together)$/.test(
            q
        )
    )
        return say(
            "You can share a gondola on the Ferris wheel. Pick the same one at the platform.",
            "Try the flower dial. You can lie in the meadow together."
        );
    if (person.cast === "luna-music") {
        if (
            /\b(bottles?|spoon|high note)\b/.test(prior) &&
            !topic(q) &&
            !music.some(([p]) => p.test(q))
        ) {
            if (
                /^(?:which|what)(?: one| song| piece| tune| are you playing)?$/.test(
                    q
                )
            )
                return say(
                    "Odeon, by Ernesto Nazareth. It’s a Brazilian tango.",
                    "I’m working on the piano part of Odeon."
                );
            if (/^(?:what|which) note/.test(q))
                return "The highest one in the tune. I need a nearly empty bottle for that one.";
            if (
                /^(?:how|why|tell me more|can you show me|what do you mean)/.test(
                    q
                ) &&
                /\b(bottle|bottles|spoon|ring|sound|high note|notes)\b/.test(q)
            )
                return "I tap the glass with a spoon. Empty a little lemonade and the note gets higher.";
        }
        if (
            /\b(your fav(?:ou?rite)? (?:song|piece|tune)|what (?:song|music) do you like)\b/.test(
                q
            )
        )
            return say(
                "Odeon. I love the way the melody dances over that steady left hand.",
                "Morning Mood is a close second. Listen for the oboe answering the flute."
            );
    }
    if (
        /\b(when|year|where|city|country)\b/.test(q) &&
        /\b(luna luna|fairground|what year|what city|are we|this park)\b/.test(
            q
        ) &&
        !/\b(wheel|carousel|boats?|stage|tent)\b/.test(q)
    )
        return say(
            "Hamburg, summer of 1987. We’re on the Moorweide, near Dammtor station.",
            "The fair opened here in Hamburg in June 1987."
        );
    if (
        specific.test(q) &&
        /\b(luna luna|this park|this fair|the whole park)\b/.test(q) &&
        !topic(q)
    )
        return say(
            "André Heller brought the artists together here in Hamburg in 1987.",
            "Heller brought together more than thirty artists. Haring designed a carousel and Basquiat the wheel."
        );
    if (
        /\b(how|can i|controls?)\b/.test(q) &&
        /\b(camera|orbit|view|zoom|first person|third person)\b/.test(q)
    )
        return say(
            "Use the view button to switch perspective. In the outside ride view, drag to look around.",
            "On touch, tap the view button, then swipe around your seat."
        );
    if (
        /\b(playlist|programme|program|what songs|which songs|what pieces|all five|what do they play)\b/.test(
            q
        )
    )
        return say(
            "They play Por Una Cabeza, Morning Mood, Sobre las olas, Odeon and The Entertainer, then the brass band takes over.",
            "Gardel opens, then Grieg, Rosas, Nazareth and Joplin. Press the left and right arrows at the stage to choose."
        );
    if (
        /\b(pause|playback|stop the music|leave|exit)\b/.test(q) &&
        /\b(concert|orchestra|band|stage|conduct|mixer)\b/.test(
            q + " " + prior
        ) &&
        !topic(q)
    )
        return "At the podium, Space controls playback and E leaves the mixer. If sound is off, choose Sound first.";
    if (/\b(marching|parade|marches|switch bands?|change bands?)\b/.test(q))
        return "At the Concert Stage choose Conduct the orchestra. Press 8 to switch between the orchestra and marching band. Left and right change tunes.";
    if (
        /\b(tempo|bpm|faster|slower)\b/.test(q) &&
        /\b(tempo|bpm|band|concert|orchestra|song|music|conduct)\b/.test(
            q + " " + prior
        )
    )
        return "With no section selected, up and down change the tempo. Press 0 to leave a section, or click the BPM number to restore the song’s tempo.";
    if (
        /\b(fader|mix|volume|instrument|section|mute|solo|swap|louder|quieter|softer|reset)\b/.test(
            q
        ) &&
        /\b(orchestra|band|concert|stage|mix|music|baton|conduct|fader|instrument|section|musicians?)\b/.test(
            q + " " + prior
        ) &&
        !/\bmusic machine\b/.test(q)
    ) {
        if (/\b(solo|swap|mute)\b/.test(q))
            return "Select a section on stage, then choose Swap, Solo or Mute. Press 0 to go back to all six sections.";
        return "Pick a section with the baton, then drag its fader or use up and down for volume. R resets the mix.";
    }
    const follow =
        /\b(it|that|this one|there|him|her|that one|more|they|another|how many|together|what about|who|which way|how do we)\b/.test(
            q
        );
    // A short follow-up can refer to an earlier turn, e.g. when a
    // musician described how she plays a tune without naming it twice.
    // Stop at the first explicit topic so changing the subject always wins.
    const reference =
        follow ||
        /^(?:which song|what song|what tune|by whom|can i play|who wrote|can i try|can we|what next|why|how many|how do i play|how do i|teach me|can you teach me)\b/.test(
            q
        );
    const mentioned = reference
        ? recent
              .slice(0, 5)
              .map((t) => simple(t.text))
              .find((t) => topic(t) || music.some(([p]) => p.test(t))) || ""
        : "";
    const named = topic(q);
    const namedSong = music.find(([pattern]) => pattern.test(q));
    const song =
        namedSong ||
        (!named && music.find(([pattern]) => pattern.test(mentioned)));
    if (
        song &&
        /\b(try|play|conduct|stage|where|hear)\b/.test(q) &&
        !/\b(who|wrote|what instrument|is it a|what kind|after|next)\b/.test(q)
    )
        return say(
            "At stop 12 choose Conduct the orchestra. Use left and right to pick " +
                song[1] +
                ", then choose a section and drag its fader.",
            "Choose " +
                song[1] +
                " with the left or right arrow. Press Space for play or pause."
        );
    if (song && /\b(after|next)\b/.test(q)) {
        const next = music[(music.indexOf(song) + 1) % music.length];
        return say("Next comes " + next[1] + " by " + next[2] + ".");
    }
    if (
        song &&
        /^(?:why|why that one|what do you like about it)$/.test(q) &&
        song[1] === "Odeon" &&
        person.cast === "luna-music"
    )
        return "It sounds like two people playing together. I can just about manage the tune on my bottles.";
    if (
        song &&
        (/\b(about|piano|song|piece|music|played|plays|instrument|style|what|which|composer|more)\b/.test(
            q
        ) ||
            specific.test(q))
    ) {
        return say(
            song[2] + " wrote " + song[1] + ". Listen for " + song[3] + ".",
            song[1] +
                " is by " +
                song[2] +
                ". Head to the stage at map stop 12 to hear it."
        );
    }
    if (
        /\b(conduct|baton|orchestra|concert|stage|play the piano|change (the )?(song|piece|tempo))\b/.test(
            q
        ) &&
        !named
    ) {
        if (/\b(where|which way|find)\b/.test(q))
            return "The Concert Stage is just inside the gate on your right, at map stop 12. Walk up to the podium.";
        return say(
            "At stop 12 choose Conduct the orchestra. Left and right change songs. Select a section with the baton and drag its fader.",
            "Select a musician or use 1 to 6 for a section. Up and down adjust its volume, and R resets the mix."
        );
    }
    const place = named || (!namedSong && topic(mentioned));
    if (
        person.cast === "luna-boats" &&
        (!place || place[1] === "04") &&
        !song &&
        /^(?:can you |will you )?(teach me|how do i start|how do i pump|how do i steer)$/.test(
            q
        )
    )
        return "Pump with W and S. On the river, tap Space to paddle and use A and D to turn.";
    if (!place) return;
    const [, number, title, artist, route] = place;
    if (
        /\b(who|whose|artist|creator|designed|created|built|made)\b/.test(q) &&
        !/\b(who can|who do i|who is playing)\b/.test(q)
    ) {
        if (number === "" && /\b(poem|age d or|wrote)\b/.test(q))
            return "Arthur Rimbaud wrote L’Âge d’or. You can take the poem at the centre of Susanne Schmögner’s Spiral Labyrinth.";
        return say(
            attribution(place),
            artist
                ? artist + " made " + title + ". " + route
                : title + " belongs to the Park edition. " + route
        );
    }
    if (/^(?:what s|whats|what is) up with\b/.test(q))
        return say(attribution(place) + " " + route, route);
    if (
        /\b(map (?:number|stop)|what (?:number|stop)|which (?:number|stop))\b/.test(
            q
        )
    )
        return number
            ? title + " is stop " + number + " on the map."
            : "Use the separate Spiral Labyrinth link on the map.";
    if (!artist || !number || number === "13") {
        if (number === "17" && /\b(friend|together|two)\b/.test(q))
            return "Each of you can open the flowers at the dial. You can lie together in the meadow.";
        return say(route, attribution(place));
    }
    if (
        number === "05" &&
        /\b(fly|flight|birds?|higher|descend|up|down|steer|return|land|hover|firebird)\b/.test(
            q
        )
    )
        return /\b(up|down|return|land|hover|descend|higher)\b/.test(q)
            ? "On a flying bird, Space lifts you and B takes you down. Let go to hover and use R to return to the carousel."
            : "Switch figures with Space at the Carousel of Dreams until you see Take flight. Press R, then W to fly forward and A or D to steer.";
    if (
        number === "10" &&
        /\b(lives|hit|game|play|dodge|serve|round|score)\b/.test(q)
    )
        return "Choose Enter for dodge. In multiplayer you get three lives at a time and keep scoring across 44 serves. Solo practice ends after three hits.";
    if (number === "06" && /\b(spread|wings|fold)\b/.test(q))
        return "Stand in the middle of Dalídom. Use R for Spread, then R again to fold your wings.";
    if (number === "11" && /\b(save|certificate|paper)\b/.test(q))
        return "After the ceremony, stay by the altar and choose Save certificate.";
    if (number === "07" && /\b(together|partner|friend|dance|how)\b/.test(q))
        return "Inside the Enchanted Tree, choose Waltz. To dance with a friend, each of you should choose Waltz.";
    if (number === "08" && /\b(stuck|lost|exit|help|through|trail)\b/.test(q))
        return "Choose Show trail and follow the gold dots through the Glass Labyrinth to the opposite door.";
    if (
        number === "04" &&
        /\b(tell me about|what are|what is|what happens|special about)\b/.test(
            q
        )
    )
        return "Christian Ludwig Attersee painted the Swing Boats. Pump with W and S and swing high enough to launch onto our river.";
    if (
        number === "04" &&
        /\b(together|two|friend|how many|share|both)\b/.test(q)
    )
        return "The river trip is for one rower. For two seats together, try the Ferris wheel.";
    if (
        number === "04" &&
        /\b(paddle|paddling|row)\b/.test(q) &&
        !/\b(where|find)\b/.test(q)
    )
        return "Press Space to paddle or tap Paddle on your phone. Turn before the bend and let the current help you.";
    if (
        number === "03" &&
        /\b(together|two|friend|how many|share|both)\b/.test(q)
    )
        return say(
            "Two of you can share a gondola. Choose Join gondola when there’s a seat free.",
            "There are two seats per gondola. Wait at the platform for the Join gondola prompt."
        );
    if (
        number === "06" &&
        /\b(inside|work|see|why|triangles|shape|wings|do there)\b/.test(q)
    )
        return say(
            "Every triangle points a different way. Stand in the middle, look up and count how many copies you can see.",
            "The silver joints hold angled mirrors. Try a step sideways, then spread your wings with R."
        );
    if (
        number === "04" &&
        /\b(steer|paddle|ride|how|help)\b/.test(q) &&
        !/\b(get|where|find)\b/.test(q)
    )
        return say(
            "Pump with W and S. Once you reach the river, steer with A and D, and aim at the ramps.",
            "Start your turn before the bend. Time your paddle stroke for the landing after a ramp."
        );
    // The per-counter wheel directions live in parkCast, just like ride
    // preferences and the visitor's latest activity.
    if (number === "03") {
        if (named && /\b(where|map|stop|find)\b/.test(q))
            return say(
                route,
                "Choose stop 03 on the map for the Ferris Wheel."
            );
        return;
    }
    if (
        /\b(where|how|number|map|stop|find|directions|which way|what|tell|about|help|visit|play)\b/.test(
            q
        ) ||
        named
    )
        return say(
            route,
            "Choose stop " + number + " on the map for " + title + ". " + route
        );
}

export function freshLine(person: Persona, turns: ParkTurn[], line: string) {
    if (!repeats(turns, line)) return line;
    const q = simple(turns.at(-1)?.text || "");
    const place = topic(q) || topic(simple(turns.at(-2)?.text || ""));
    const choices = place
        ? [
              place[4],
              attribution(place),
              place[1]
                  ? "On the map it’s " + place[1] + ", " + place[2] + "."
                  : "Use Exit spiral to go back outside.",
          ]
        : /^(hi|hello|hey|moin)\b/.test(q)
        ? [
              "Moin again! What’s on your mind?",
              "Hello again. How’s your walk going?",
              ...person.lines,
          ]
        : [
              "I don’t know enough about that to give you a good answer. What made you ask?",
              "I’d be guessing. I know my corner of the fair best.",
              "I’m afraid that’s outside my patch.",
          ];
    return (
        choices.find((s) => !repeats(turns, s)) ??
        "I’m out of ideas on that one."
    );
}
