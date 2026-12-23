/** @jest-environment jsdom */
import {
    goToExperience,
    goToLobby,
    registerExperienceDeparture,
} from "./experienceNavigation";

jest.mock("./lobbyDestinationBridge", () => ({
    requestLobbyDestinationBack: jest.fn(() => false),
}));
const mockTravel = jest.fn();
jest.mock("@features/worlds/worldDocument", () => ({
    worldDocument: () => ({ travel: mockTravel }),
}));

// A world in the site's frame cannot navigate anything but itself, so its
// ways out are requests to the page (features/worlds).
beforeEach(() => mockTravel.mockReset());

test("travel to another experience is asked of the page", async () => {
    const navigate = jest.fn();
    goToExperience("/second-space", navigate);
    await new Promise((done) => setTimeout(done, 0));
    expect(mockTravel).toHaveBeenCalledWith(
        "/second-space",
        undefined,
        undefined
    );
    expect(navigate).not.toHaveBeenCalled();
});

test("the world plays its exit first and hands the page the pose it left in", async () => {
    const view = {
        cameraOffset: { x: 0, y: 2, z: 4 },
        cameraTargetOffset: { x: 0, y: 1, z: 0 },
        avatarRotation: 0,
        avatarLift: 0,
        fov: 50,
    };
    const depart = jest.fn(async () => view);
    const release = registerExperienceDeparture(depart);
    try {
        goToExperience("/third-space", jest.fn());
        await new Promise((done) => setTimeout(done, 0));
        expect(depart).toHaveBeenCalled();
        expect(mockTravel).toHaveBeenCalledWith(
            "/third-space",
            view,
            undefined
        );
    } finally {
        release();
    }
});

test("going to the lobby is asked of the page", () => {
    const fallback = jest.fn();
    goToLobby(fallback);
    expect(mockTravel).toHaveBeenCalledWith("/?lobby=1");
    expect(fallback).not.toHaveBeenCalled();
});
