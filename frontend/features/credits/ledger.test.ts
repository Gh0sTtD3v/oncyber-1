import {
    CreditHold,
    applyArrival,
    applyCapture,
    applyHold,
    applyRelease,
    arrivalId,
    available,
    readAccount,
    usdcToCredits,
} from "./ledger";

const hold = (amount: number): CreditHold => ({
    userId: "a",
    amount,
    feature: "playtest",
    ref: "job",
    status: "open",
});

describe("credits ledger", () => {
    test("hold, then capture what the work cost and free the rest", () => {
        let account = applyArrival({ balance: 0, held: 0 }, 100);
        account = applyHold(account, 30);
        expect(available(account)).toBe(70);
        const settled = applyCapture(account, hold(30), 12);
        expect(settled.account).toEqual({ balance: 88, held: 0 });
        expect(settled.hold.status).toBe("captured");
        // Never more than was held.
        expect(applyCapture(account, hold(30), 999).account.balance).toBe(70);
    });

    test("a hold larger than what is available is refused", () => {
        expect(() => applyHold({ balance: 50, held: 40 }, 20)).toThrow(
            "This needs 20 credits; 10 are available."
        );
    });

    test("release gives everything back; a settled hold can't be settled again", () => {
        const account = applyHold({ balance: 10, held: 0 }, 10);
        const released = applyRelease(account, hold(10));
        expect(released.account).toEqual({ balance: 10, held: 0 });
        expect(() => applyRelease(released.account, released.hold)).toThrow(
            "already settled"
        );
    });

    test("one arrival per payment, whatever the rail", () => {
        expect(arrivalId("usdc", "0xABC")).toBe("usdc:0xabc");
        expect(arrivalId("grant", "welcome user/1")).toBe(
            "grant:welcome-user-1"
        );
        expect(() => arrivalId("paypal" as any, "x")).toThrow("unknown rail");
        expect(() => arrivalId("card", " ")).toThrow("reference");
    });

    test("amounts are whole credits; stored accounts are read defensively", () => {
        expect(() => applyArrival({ balance: 0, held: 0 }, 1.5)).toThrow();
        expect(readAccount({ balance: "9", held: -3 })).toEqual({
            balance: 0,
            held: 0,
        });
        expect(readAccount(null)).toEqual({ balance: 0, held: 0 });
    });

    test("USDC's six decimals become cents", () => {
        expect(usdcToCredits(BigInt(1_000_000))).toBe(100);
        expect(usdcToCredits(19_999)).toBe(1);
    });
});
