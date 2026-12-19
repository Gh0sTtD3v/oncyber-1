/** @jest-environment node */
jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));

import {
    isProjectSecret,
    openSecret,
    sealSecret,
    secretHint,
} from "./avatarVoiceSecrets";

beforeEach(() => {
    process.env.SECRET_JWT_KEY = "a-long-random-test-key";
});

it("seals a secret so only this server's key opens it", () => {
    const sealed = sealSecret("psk_abcdef123456");
    expect(sealed).not.toContain("psk_abcdef123456");
    expect(openSecret(sealed)).toBe("psk_abcdef123456");
    // Fresh each time.
    expect(sealSecret("psk_abcdef123456")).not.toBe(sealed);

    process.env.SECRET_JWT_KEY = "another-key";
    expect(openSecret(sealed)).toBeNull();
});

it("refuses damaged or missing values", () => {
    const [iv, tag, body] = sealSecret("psk_abcdef123456").split(".");
    const bytes = Buffer.from(body, "base64");
    bytes[0] ^= 1;
    expect(openSecret(`${iv}.${tag}.${bytes.toString("base64")}`)).toBeNull();
    expect(openSecret(`${iv}.${tag}`)).toBeNull();
    expect(openSecret(undefined)).toBeNull();
});

it("recognises project secrets and hints at them", () => {
    expect(isProjectSecret("psk_abcdef123456")).toBe(true);
    expect(isProjectSecret("psk_short")).toBe(false);
    expect(isProjectSecret("sk-abcdef123456")).toBe(false);
    expect(isProjectSecret("psk_abc def123456")).toBe(false);
    expect(secretHint("psk_abcdef123456")).toBe("psk_…3456");
});
