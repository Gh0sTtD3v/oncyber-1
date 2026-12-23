/** @jest-environment node */
import crypto from "crypto";

// The procedures run as they are, on an in-memory Firestore.
const mockDocs = new Map<string, Record<string, any>>();
const mockSnap = (path: string) => ({
    exists: mockDocs.has(path),
    data: () => mockDocs.get(path),
});
jest.mock("@utils/firebaseAdmin", () => ({
    db: {
        collection: (name: string) => ({
            where: (field: string, _op: string, value: unknown) => ({
                limit: () => ({
                    get: async () => ({
                        docs: [...mockDocs.entries()]
                            .filter(
                                ([path, data]) =>
                                    path.startsWith(`${name}/`) &&
                                    data[field] === value
                            )
                            .map(([path, data]) => ({
                                ref: { path },
                                data: () => data,
                            })),
                    }),
                }),
            }),
            doc: (id: string) => ({
                path: `${name}/${id}`,
                set: async (data: Record<string, any>) =>
                    void mockDocs.set(`${name}/${id}`, data),
            }),
        }),
        runTransaction: (run: (transaction: any) => Promise<unknown>) =>
            run({
                get: async (ref: { path: string }) => mockSnap(ref.path),
                update: (ref: { path: string }, data: Record<string, any>) =>
                    void mockDocs.set(ref.path, {
                        ...mockDocs.get(ref.path),
                        ...data,
                    }),
            }),
    },
}));

import jwt from "jsonwebtoken";
import { authorize, APPROVAL_TTL_MS, CODE_TTL_MS } from "./authorize";
import { exchange } from "./exchange";
import { claim } from "./claim";

const mint = (userId: string, input: object = {}) =>
    (authorize as any).call({ userId }, input) as Promise<{ code: string }>;
const trade = (input: object) => (exchange as any).call({}, input);
const secret = () => crypto.randomBytes(32).toString("base64url");
const challengeOf = (verifier: string) =>
    crypto.createHash("sha256").update(verifier).digest().toString("base64url");

beforeEach(() => {
    mockDocs.clear();
    process.env.SECRET_JWT_KEY = "test-secret";
});

describe("signing a terminal in", () => {
    test("a code from a redirect is traded once for a session", async () => {
        const { code } = await mint("acc-1");
        const answer = await trade({ code });
        expect(answer.userId).toBe("acc-1");
        expect(jwt.verify(answer.token, "test-secret")).toMatchObject({
            user: "acc-1",
        });
        await expect(trade({ code })).rejects.toThrow(/already-used/);
    });

    test("a code carried over by hand answers only the terminal that asked", async () => {
        const verifier = secret();
        const { code } = await mint("acc-1", {
            challenge: challengeOf(verifier),
        });
        // Whoever else sees the code has nothing.
        await expect(trade({ code })).rejects.toThrow(/Invalid/);
        await expect(trade({ code, verifier: secret() })).rejects.toThrow(
            /Invalid/
        );
        // And their tries do not spend it for the one who asked.
        const answer = await trade({ code, verifier });
        expect(answer.userId).toBe("acc-1");
        await expect(trade({ code, verifier })).rejects.toThrow(/already-used/);
    });

    const aged = (code: string, age: number) => {
        const path = `cliAuthCodes/${code}`;
        mockDocs.set(path, {
            ...mockDocs.get(path),
            createdAt: Date.now() - age,
        });
    };

    test("a code from a redirect does not last", async () => {
        const { code } = await mint("acc-1");
        aged(code, CODE_TTL_MS + 1);
        await expect(trade({ code })).rejects.toThrow(/expired/);
    });

    test("a code made for one terminal waits a day for it, no longer", async () => {
        const verifier = secret();
        const challenge = challengeOf(verifier);
        const { code } = await mint("acc-1", { challenge });
        aged(code, 6 * 60 * 60 * 1000);
        expect((await trade({ code, verifier })).userId).toBe("acc-1");
        const late = await mint("acc-1", { challenge });
        aged(late.code, APPROVAL_TTL_MS + 1);
        await expect(trade({ code: late.code, verifier })).rejects.toThrow(
            /expired/
        );
    });
});

describe("a sign-in by link, finished without the code", () => {
    const ask = (verifier: string) => (claim as any).call({}, { verifier });

    test("waits until the person approves, then answers the terminal that asked, once", async () => {
        const verifier = secret();
        expect(await ask(verifier)).toEqual({ pending: true });
        await mint("acc-1", { challenge: challengeOf(verifier) });
        // Someone else's secret gets nothing.
        expect(await ask(secret())).toEqual({ pending: true });
        const answer = await ask(verifier);
        expect(answer).toMatchObject({ pending: false, userId: "acc-1" });
        expect(jwt.verify(answer.token, "test-secret")).toMatchObject({
            user: "acc-1",
        });
        expect(await ask(verifier)).toEqual({ pending: true });
    });

    test("an approval given while the terminal was not asking is still there hours later", async () => {
        const verifier = secret();
        await mint("acc-1", { challenge: challengeOf(verifier) });
        const [path] = [...mockDocs.keys()];
        mockDocs.set(path, {
            ...mockDocs.get(path),
            createdAt: Date.now() - 6 * 60 * 60 * 1000,
        });
        expect(await ask(verifier)).toMatchObject({
            pending: false,
            userId: "acc-1",
        });
        // A day on, it is gone.
        const other = secret();
        await mint("acc-1", { challenge: challengeOf(other) });
        const [late] = [...mockDocs.keys()].filter((key) => key !== path);
        mockDocs.set(late, {
            ...mockDocs.get(late),
            createdAt: Date.now() - APPROVAL_TTL_MS - 1,
        });
        expect(await ask(other)).toEqual({ pending: true });
    });

    test("a link approved by a second account is refused, and never claimed", async () => {
        const verifier = secret();
        const challenge = challengeOf(verifier);
        await mint("acc-1", { challenge });
        // The same person approving again is fine.
        await mint("acc-1", { challenge });
        await expect(mint("acc-2", { challenge })).rejects.toThrow(
            /another account/
        );
        expect(await ask(verifier)).toMatchObject({ userId: "acc-1" });
        // Should two accounts' codes exist anyway, neither is handed out.
        const other = secret();
        mockDocs.set("cliAuthCodes/x1", {
            userId: "acc-1",
            challenge: challengeOf(other),
            createdAt: Date.now(),
            used: false,
        });
        mockDocs.set("cliAuthCodes/x2", {
            userId: "acc-2",
            challenge: challengeOf(other),
            createdAt: Date.now(),
            used: false,
        });
        await expect(ask(other)).rejects.toThrow(/more than one account/);
    });
});
