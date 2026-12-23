// tokens-ok-file: ink for a texture drawn into the 3D world, not interface colours
// The "E Sit down" sign: a small card floating over the chair in the scene,
// turned to face you, drawn over everything so a table never hides it.
// Clicking (or tapping) it does what E does.
import * as THREE from "three/webgpu";

const WIDTH = 0.44; // metres
const HEIGHT = 0.15;

function card(label: string, key = "E") {
    const scale = 4;
    const w = 180 * scale;
    const h = 60 * scale;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d");
    g.scale(scale, scale);
    // The pill: the lobby's dark glass with one hairline.
    g.fillStyle = "rgba(12, 14, 22, 0.78)";
    g.strokeStyle = "rgba(255, 255, 255, 0.22)";
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(1, 1, 178, 58, 29);
    g.fill();
    g.stroke();
    // The key.
    g.fillStyle = "rgba(255, 255, 255, 0.18)";
    g.beginPath();
    g.roundRect(10, 12, 36, 36, 9);
    g.fill();
    g.fillStyle = "#fff";
    g.font = "600 19px Inter, system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(key, 28, 31);
    g.textAlign = "left";
    g.font = "500 19px Inter, system-ui, sans-serif";
    g.fillText(label, 58, 31);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
}

/** Sit on a chair, stand up, or talk with someone (`label`: "Talk to Joseph"). */
export type Prompt = {
    kind: "sit" | "stand" | "talk";
    seat: { x: number; y: number; z: number };
    label?: string;
};

export function createSeatPrompt(scene: THREE.Scene) {
    const maps = new Map<string, THREE.CanvasTexture>([
        ["sit", card("Sit down")],
        ["stand", card("Stand up")],
    ]);
    const mapFor = (prompt: Prompt) => {
        const key =
            prompt.kind === "talk" ? `talk:${prompt.label}` : prompt.kind;
        if (!maps.has(key)) maps.set(key, card(prompt.label || "Talk", "T"));
        return maps.get(key);
    };
    const material = new THREE.MeshBasicNodeMaterial({
        map: maps.get("sit"),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
    });
    const geometry = new THREE.PlaneGeometry(WIDTH, HEIGHT);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "SeatPrompt";
    mesh.renderOrder = 20;
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    let kind: string | null = null;
    let shown = 0;
    const view = new THREE.Vector3();
    const corner = new THREE.Vector3();

    return {
        update(prompt: Prompt | null, camera: THREE.Camera) {
            const target = prompt ? 1 : 0;
            shown += (target - shown) * 0.25;
            if (prompt) {
                const key = `${prompt.kind}:${prompt.label || ""}`;
                if (key !== kind) {
                    kind = key;
                    material.map = mapFor(prompt);
                    material.needsUpdate = true;
                }
                // Over the seat when it is on offer; over the sitter's head once seated.
                mesh.position.set(
                    prompt.seat.x,
                    prompt.seat.y +
                        (prompt.kind === "sit"
                            ? 1.05
                            : prompt.kind === "talk"
                            ? 0.5
                            : 1.55),
                    prompt.seat.z
                );
            }
            mesh.visible = shown > 0.02;
            if (!mesh.visible) return;
            // Face the camera, upright, and keep a readable size however far away.
            mesh.quaternion.copy(camera.quaternion);
            const distance = camera.position.distanceTo(mesh.position);
            // Small and quiet: about as wide as a chair back, never shouting across the room.
            const size = Math.max(1, distance / 5.5) * (0.9 + 0.1 * shown);
            mesh.scale.setScalar(size);
            material.opacity = shown;
        },
        /** Whether a click landed on the sign. */
        hit(event: MouseEvent, camera: THREE.Camera, canvas: HTMLElement) {
            if (!mesh.visible || shown < 0.5) return false;
            const rect = canvas.getBoundingClientRect();
            view.copy(mesh.position).project(camera);
            const half = (WIDTH / 2) * mesh.scale.x;
            corner
                .set(half, 0, 0)
                .applyQuaternion(mesh.quaternion)
                .add(mesh.position)
                .project(camera);
            const rx = Math.abs(corner.x - view.x) * rect.width * 0.5;
            const cx = rect.left + (view.x * 0.5 + 0.5) * rect.width;
            const cy = rect.top + (-view.y * 0.5 + 0.5) * rect.height;
            const ry = rx * (HEIGHT / WIDTH);
            return (
                Math.abs(event.clientX - cx) < rx &&
                Math.abs(event.clientY - cy) < ry
            );
        },
        dispose() {
            mesh.removeFromParent();
            geometry.dispose();
            material.dispose();
            maps.forEach((map) => map.dispose());
        },
    };
}
