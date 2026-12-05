/** @jest-environment node */
// On a games-dev preview, NEXT_PUBLIC_GAMES_PREVIEW comes from next.config.js:
// Next writes it into the build where code names it, and it is not in the
// `process.env` object the server reads at run time. gamesPreviewEnabled's
// own default reads it by name; given that object it finds nothing. Here the
// mock answers the same way.
jest.mock("../gamesPreview", () => ({
    ...jest.requireActual("../gamesPreview"),
    gamesPreviewEnabled: (env?: Record<string, string | undefined>) =>
        env === undefined,
}));

import { ADMINS } from "@utils/siteAdmins";
import {
    mayPublish,
    publishingEnabled,
    publishingGate,
} from "./publishedGames";

describe("publishing where game pages are shown by the build", () => {
    const saved = process.env.GAMES_PUBLISHING;
    afterEach(() => {
        if (saved === undefined) delete process.env.GAMES_PUBLISHING;
        else process.env.GAMES_PUBLISHING = saved;
    });

    test("is on, and open with nothing set", () => {
        delete process.env.GAMES_PUBLISHING;
        expect(publishingEnabled()).toBe(true);
        expect(publishingGate()).toEqual({ mode: "open" });
        expect(mayPublish("0xsomeone")).toBe(true);
    });

    test("off still lets the site's admins publish", () => {
        process.env.GAMES_PUBLISHING = "off";
        expect(publishingEnabled()).toBe(true);
        expect(mayPublish(ADMINS[0])).toBe(true);
        expect(mayPublish("0xsomeone")).toBe(false);
    });

    test("an environment given as an object is read as given", () => {
        expect(publishingEnabled({ GAMES_PREVIEW: "1" })).toBe(false);
    });
});
