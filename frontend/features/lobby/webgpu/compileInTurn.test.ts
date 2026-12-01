import { compileInTurn } from "./compileInTurn";

const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
};

test("a compiling begins at once when no other is under way", () => {
    const begin = jest.fn(() => Promise.resolve("done"));
    const made = compileInTurn({}, begin);
    // Before anything is awaited: what is showing now is what is compiled.
    expect(begin).toHaveBeenCalledTimes(1);
    return expect(made).resolves.toBe("done");
});

test("compilings on one renderer take turns, in the order they were asked for", async () => {
    const renderer = {};
    const order: string[] = [];
    const finish: Record<string, () => void> = {};
    const turn = (name: string) =>
        compileInTurn(renderer, () => {
            order.push(`${name} begins`);
            return new Promise<string>((done) => {
                finish[name] = () => {
                    order.push(`${name} ends`);
                    done(name);
                };
            });
        });
    const [first, second, third] = [
        turn("first"),
        turn("second"),
        turn("third"),
    ];
    await settle();
    expect(order).toEqual(["first begins"]);
    finish.first();
    await settle();
    expect(order).toEqual(["first begins", "first ends", "second begins"]);
    finish.second();
    await settle();
    finish.third();
    expect(await Promise.all([first, second, third])).toEqual([
        "first",
        "second",
        "third",
    ]);
    expect(order).toEqual([
        "first begins",
        "first ends",
        "second begins",
        "second ends",
        "third begins",
        "third ends",
    ]);
    // And the next begins at once again.
    const begin = jest.fn(() => "now");
    const after = compileInTurn(renderer, begin);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(await after).toBe("now");
});

test("one that fails, or cannot begin, does not hold up the next", async () => {
    const renderer = {};
    const failed = compileInTurn(renderer, () =>
        Promise.reject(new Error("lost"))
    );
    const thrown = compileInTurn(renderer, () => {
        throw new Error("gone");
    });
    const next = compileInTurn(renderer, () => "fine");
    await expect(failed).rejects.toThrow("lost");
    await expect(thrown).rejects.toThrow("gone");
    await expect(next).resolves.toBe("fine");
});

test("renderers do not wait on one another", async () => {
    const begin = jest.fn(() => new Promise<void>(() => undefined));
    void compileInTurn({}, begin);
    const other = jest.fn(() => "free");
    await expect(compileInTurn({}, other)).resolves.toBe("free");
    expect(other).toHaveBeenCalledTimes(1);
});
