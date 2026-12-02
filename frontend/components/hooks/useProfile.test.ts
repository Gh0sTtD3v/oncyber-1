jest.mock("../../utils/saveToDb", () => ({ getUserByWalletId: jest.fn() }));

import { mergeUserData } from "./useProfile";

test("a wallet with no account keeps its address", () => {
    expect(mergeUserData({ id: "0xabc", username: "" }, undefined)).toEqual({
        id: "0xabc",
        username: "",
        avatar: undefined,
    });
});

test("an account's own name and picture win", () => {
    expect(
        mergeUserData({ id: "0xabc" }, { username: "coco", avatar: "a.png" })
    ).toMatchObject({ id: "0xabc", username: "coco", avatar: "a.png" });
});
