// The catalog as tests know it: the games the repository once served
// (Ace, Bloom Garden, Padel and the rest), kept as examples of every shape
// an entry takes: a room of its own, a relay, peers, media, a social room.
// The real catalog (catalog.generated.ts) lists no game today: Oncyber's
// games are published from a repository of their own. A test that needs
// catalogued games mocks the generated file with this one:
//
//     jest.mock("@features/games/catalog.generated", () =>
//         jest.requireActual("@features/games/testing/catalog.fixture")
//     );
import type { GameEntry } from "../catalog";

export const GAMES: Record<string, GameEntry> = {
    ace: {
        id: "ace",
        title: "ACE! Tennis",
        tagline: "an arcade tennis match",
        description:
            "Charge it up, time it right, hear the crowd go wild. Play the house solo, or bring a party for 1 v 1, doubles or a tournament.",
        thumbnail: "/game-builds/ace/thumbnail.jpg",
        players: {
            min: 1,
            max: 8,
        },
        partySizes: [2, 3, 4, 5, 6, 7, 8],
        devices: ["desktop", "phone", "gamepad"],
        tags: ["sports", "arcade", "party"],
        room: null,
        relay: false,
        crowdLabel: "at the courts",
        socialRoom: "oncyber-ace-social-v1",
        controlsStyle: {
            top: 14,
        },
    },
    "crane-valley": {
        id: "crane-valley",
        title: "Crane Valley",
        tagline: "fly the evening mail plane through an autumn valley",
        description:
            "Fly a small floatplane up a river valley at golden hour: over the lake, the gorge, the village and the shrine's gates, out over the pass. Catch the paper cranes on the way.",
        thumbnail: "/game-builds/crane-valley/thumbnail.jpg",
        players: {
            min: 1,
            max: 1,
        },
        partySizes: [],
        devices: ["desktop", "phone", "gamepad"],
        tags: ["flight", "arcade", "relaxing"],
        room: null,
        relay: false,
        crowdLabel: "over the valley",
        socialRoom: "oncyber-crane-valley-social-v1",
    },
    "face-lab": {
        id: "face-lab",
        title: "Face Lab",
        tagline: "a figure that wears your face",
        description:
            "Turn your camera on and a figure blinks, talks, raises its brows, looks around and turns its head with you. Only what your face is doing reaches the game; the picture stays on the page.",
        thumbnail: "/game-builds/face-lab/thumbnail.jpg",
        players: {
            min: 1,
            max: 1,
        },
        partySizes: [],
        devices: ["desktop", "phone"],
        tags: ["lab", "face", "camera"],
        room: null,
        relay: false,
        crowdLabel: "",
        media: ["face"],
    },
    garden: {
        id: "garden",
        title: "Bloom Garden",
        tagline: "raise bloomlings with other players",
        description:
            "Hatch a bloomling, feed it, pet it and watch it grow up. Race and bump with other players' bloomlings.",
        thumbnail: "/game-builds/garden/preview.jpg",
        players: {
            min: 1,
            max: 32,
        },
        partySizes: [],
        devices: ["desktop", "gamepad"],
        tags: ["pets", "social", "cozy"],
        room: "oncyber-bloom-garden-v1",
        relay: true,
        crowdLabel: "in the garden",
        controlsStyle: {
            top: 14,
            left: "auto",
            right: 16,
        },
    },
    "lantern-tag": {
        id: "lantern-tag",
        title: "Lantern Tag",
        tagline: "catch the lanterns before they fade",
        description:
            "Lanterns light up around a night-time courtyard. Walk to one to catch it before it fades. A round lasts 90 seconds; play alone against the night or with your party.",
        thumbnail: "/game-builds/lantern-tag/thumbnail.jpg",
        players: {
            min: 1,
            max: 8,
        },
        partySizes: [2, 3, 4, 5, 6, 7, 8],
        devices: ["desktop", "phone", "gamepad"],
        tags: ["party", "arcade", "tag", "night"],
        room: null,
        relay: false,
        crowdLabel: "in the courtyard",
        socialRoom: "oncyber-lantern-tag-social-v1",
    },
    "loop-rally": {
        id: "loop-rally",
        title: "Loop Rally",
        tagline: "neon car racing through loops",
        description:
            "Race neon cars on a raised track through a night city: loops, banked curves and hills. Hit the arrows to boost, drift to charge another. Every track, city and car is built from a seed.",
        thumbnail: "/game-builds/loop-rally/thumbnail.jpg",
        players: {
            min: 1,
            max: 1,
        },
        partySizes: [],
        devices: ["desktop", "phone", "gamepad"],
        tags: ["racing", "arcade", "cars"],
        room: null,
        relay: false,
        crowdLabel: "at the track",
        socialRoom: "oncyber-loop-rally-social-v1",
    },
    padel: {
        id: "padel",
        title: "Glasshouse · Padel",
        tagline: "doubles padel with NPC partners",
        description:
            "Walk the club as your avatar, then play doubles on a glass court with an NPC partner against two NPC opponents.",
        thumbnail: "/game-builds/padel/thumbnail.jpg",
        players: {
            min: 1,
            max: 1,
        },
        partySizes: [],
        devices: ["desktop", "gamepad"],
        tags: ["sports", "club"],
        room: "oncyber-padel-club-v2",
        relay: false,
        crowdLabel: "at the club",
        controlsStyle: {
            top: 14,
        },
    },
    "party-plaza": {
        id: "party-plaza",
        title: "Party Plaza",
        tagline: "a sunny party plaza with six mini games",
        description:
            "Walk under the balloon arch into a party plaza for up to 200 people. Step on a stage in front of a big screen to play its mini game with whoever joins: jump, dodge, grab gems, pump and react.",
        thumbnail: "/game-builds/party-plaza/thumbnail.jpg",
        players: {
            min: 1,
            max: 200,
        },
        partySizes: [],
        devices: ["desktop", "phone", "gamepad"],
        tags: ["party", "social", "minigames"],
        room: "oncyber-party-plaza-v1",
        relay: true,
        crowdLabel: "at the plaza",
        peers: 200,
    },
};
