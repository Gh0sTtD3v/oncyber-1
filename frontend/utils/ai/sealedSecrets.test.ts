/** @jest-environment node */
import { openSecret, sealSecret, secretHint } from "./sealedSecrets";

// Made-up values: no real key appears in tests.
const KEY = "sk-proj-" + "x".repeat(24) + "a1b2";

beforeEach(() => {
    process.env.SECRET_JWT_KEY = "a-long-random-test-key";
});

it("seals a secret so only this server's key opens it", () => {
    const sealed = sealSecret(KEY);
    expect(sealed).not.toContain(KEY);
    expect(openSecret(sealed)).toBe(KEY);
    // Fresh each time.
    expect(sealSecret(KEY)).not.toBe(sealed);

    process.env.SECRET_JWT_KEY = "another-key";
    expect(openSecret(sealed)).toBeNull();
});

it("refuses damaged or missing values", () => {
    const [iv, tag, body] = sealSecret(KEY).split(".");
    const bytes = Buffer.from(body, "base64");
    bytes[0] ^= 1;
    expect(openSecret(`${iv}.${tag}.${bytes.toString("base64")}`)).toBeNull();
    expect(openSecret(`${iv}.${tag}`)).toBeNull();
    expect(openSecret(undefined)).toBeNull();
});

it("hints at a key without showing it", () => {
    expect(secretHint(KEY)).toBe("sk-proj-…a1b2");
    expect(secretHint("sk-" + "y".repeat(30) + "9z8w")).toBe("sk-…9z8w");
});
