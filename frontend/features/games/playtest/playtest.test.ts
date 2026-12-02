/** @jest-environment node */
import { quote } from "./pricing";
import { readReview, reviewInputProblem } from "./review";
import {
    CLAIM_TIMEOUT_MS,
    isWorker,
    pickJob,
    storedReport,
} from "./playtestServer";

jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));
jest.mock("@features/games/publish/publishedGamesServer", () => ({}));
jest.mock("@features/credits/creditsServer", () => ({}));

const image = "data:image/jpeg;base64,AAAA";

describe("play tester on the site", () => {
    test("local play is free; the cloud and the reviewer cost credits", () => {
        expect(
            quote({ cloud: false, profiles: 2, seconds: 60, reviewShots: 0 })
                .credits
        ).toBe(0);
        // 3 + 2 screens x 2 started minutes x 2, and 3 + 6 shots x 2.
        expect(
            quote({ cloud: true, profiles: 2, seconds: 70, reviewShots: 6 })
        ).toEqual({
            credits: 26,
            cloud: 11,
            review: 15,
            minutes: 4,
            shots: 6,
        });
        expect(
            quote({ cloud: false, profiles: 1, seconds: 0, reviewShots: 50 })
                .shots
        ).toBe(8);
    });

    test("review requests: pictures only, not too many", () => {
        const shot = { name: "start", profile: "phone" as const, image };
        expect(
            reviewInputProblem({ game: "g", shots: [shot], known: [] })
        ).toBeNull();
        expect(reviewInputProblem({ game: "g", shots: [], known: [] })).toMatch(
            "no screenshots"
        );
        expect(
            reviewInputProblem({
                game: "g",
                shots: [{ ...shot, image: "data:text/html;base64,AA" }],
                known: [],
            })
        ).toMatch("not a JPEG");
    });

    test("the reviewer's answer is read defensively", () => {
        const shots = [{ name: "end", profile: "phone" as const, image }];
        expect(
            readReview(
                'Here: {"findings":[{"shot":"end","profile":"phone","message":"Score is cut off"},{"shot":"x","profile":"tv","message":"Odd"},{"message":""}]}',
                shots
            )
        ).toEqual([
            { shot: "end", profile: "phone", message: "Score is cut off" },
            { shot: "", profile: "", message: "Odd" },
        ]);
        expect(readReview("no json", shots)).toEqual([]);
    });

    test("workers take the oldest queued job, or one a worker dropped", () => {
        const now = 10 * CLAIM_TIMEOUT_MS;
        const list = [
            { id: "b", data: { status: "queued", createdAt: 2, attempts: 0 } },
            {
                id: "a",
                data: {
                    status: "running",
                    createdAt: 1,
                    claimedAt: now - 1000,
                    attempts: 1,
                },
            },
            {
                id: "c",
                data: {
                    status: "running",
                    createdAt: 0,
                    claimedAt: 0,
                    attempts: 2,
                },
            },
        ];
        expect(pickJob(list, now)?.id).toBe("b");
        list[1].data.claimedAt = now - CLAIM_TIMEOUT_MS - 1;
        expect(pickJob(list, now)?.id).toBe("a");
    });

    test("only the deployment's long secret makes a worker", () => {
        const env = { PLAYTEST_WORKER_SECRET: "s".repeat(32) };
        expect(isWorker("s".repeat(32), env)).toBe(true);
        expect(isWorker("nope", env)).toBe(false);
        expect(isWorker("short", { PLAYTEST_WORKER_SECRET: "short" })).toBe(
            false
        );
    });

    test("stored reports keep numbers and findings, no pictures", () => {
        const stored = storedReport({
            status: "passed",
            findings: [
                {
                    code: "FLICKER",
                    severity: "warning",
                    profile: "phone",
                    message: "x",
                    fix: "y",
                },
            ],
            profiles: {
                phone: {
                    frames: { fps: 30 },
                    software: true,
                    renderer: "r",
                    bootMs: 900,
                    shots: [{ name: "start", file: "/tmp/a.png" }],
                },
                evil: {},
            },
        });
        expect(stored).toEqual({
            status: "passed",
            findings: [
                {
                    code: "FLICKER",
                    severity: "warning",
                    profile: "phone",
                    message: "x",
                },
            ],
            profiles: {
                phone: {
                    frames: { fps: 30 },
                    software: true,
                    renderer: "r",
                    bootMs: 900,
                    shots: ["start"],
                },
            },
        });
    });
});
