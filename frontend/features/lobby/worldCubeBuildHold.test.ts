import * as THREE from "three";
import { holdWorldCubeBuild } from "./worldCubeBuildHold";

function room() {
    const scene = new THREE.Scene();
    const wall = new THREE.Mesh(new THREE.BoxGeometry());
    const hiddenProp = new THREE.Mesh(new THREE.BoxGeometry());
    hiddenProp.visible = false;
    const group = new THREE.Group();
    group.add(wall, hiddenProp);
    scene.add(group);
    return { scene, group, wall, hiddenProp };
}

describe("holdWorldCubeBuild", () => {
    it("puts back the visibility a build changed", () => {
        const { scene, group, wall, hiddenProp } = room();
        const hold = holdWorldCubeBuild([group], scene);
        wall.visible = false;
        group.visible = false;
        hold.restore();
        expect(wall.visible).toBe(true);
        expect(group.visible).toBe(true);
        expect(hiddenProp.visible).toBe(false);
    });

    it("removes the cube container the build added, and its cut geometry", () => {
        const { scene, group } = room();
        const hold = holdWorldCubeBuild([group], scene);
        const container = new THREE.Group();
        container.name = "native-world-cube-reveal";
        const cut = new THREE.BufferGeometry();
        cut.userData.worldRevealRanges = [];
        const shared = new THREE.BoxGeometry();
        container.add(new THREE.Mesh(cut), new THREE.Mesh(shared));
        scene.add(container);
        const cutDispose = jest.spyOn(cut, "dispose");
        const sharedDispose = jest.spyOn(shared, "dispose");

        hold.restore();

        expect(scene.children).not.toContain(container);
        expect(cutDispose).toHaveBeenCalled();
        expect(sharedDispose).not.toHaveBeenCalled();
    });

    it("keeps containers and other objects that were there before", () => {
        const { scene, group } = room();
        const earlier = new THREE.Group();
        earlier.name = "native-world-cube-reveal";
        scene.add(earlier);
        const hold = holdWorldCubeBuild([group], scene);
        const other = new THREE.Group();
        scene.add(other);
        hold.restore();
        expect(scene.children).toContain(earlier);
        expect(scene.children).toContain(other);
    });
});
