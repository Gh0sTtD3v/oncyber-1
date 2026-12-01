// name: Crate tower
// Any space. A tower of crates stands in front of where a visitor starts;
// E throws a ball the way they face, R builds it again. Knock every crate
// down. The crates are physics bodies: they fall, tumble and pile up on
// the world's own floor, and they are solid, so walking into the tower
// shoves it instead of passing through. The balls are not solid: they
// don't trip the player.
const game = keep("game", { thrown: 0, over: false });
const start = world.player.position;
const yaw = world.player.yaw;
const fx = Math.sin(yaw),
    fz = Math.cos(yaw);
// A point `d` metres ahead and `side` metres across, `y` up from the feet.
const ahead = (d, side, y) => [
    start.x + fx * d + fz * side,
    start.y + y,
    start.z + fz * d - fx * side,
];

const SIZE = 0.6;
const ROWS = 6;
const palette = world.style.palette;
const crates = [];
for (let row = 0; row < ROWS; row++) {
    for (let i = 0; i < ROWS - row; i++) {
        const side = (i - (ROWS - row - 1) / 2) * (SIZE + 0.02);
        const at = ahead(7, side, SIZE / 2 + row * (SIZE + 0.005) + 0.01);
        const crate = world.add({
            id: "crate-" + row + "-" + i,
            shape: "box",
            size: [SIZE, SIZE, SIZE],
            position: at,
            rotation: [0, yaw, 0],
            color: palette[(row + i) % palette.length],
            body: { type: "dynamic", mass: 8, friction: 0.7 },
            data: { home: at },
        });
        crates.push(crate);
    }
}

const balls = [];
let lastHit = -1;
// Down: it fell from its row, or it was carried well away from the tower.
// Walking into the tower slides it along without knocking anything down.
function knocked(crate) {
    const home = crate.data.home;
    const p = crate.position;
    const away = Math.hypot(p.x - home[0], p.z - home[2]);
    return p.y < home[1] - SIZE * 0.5 || away > SIZE * 2.5;
}

// A ball leaves the player's chest, along where the camera looks across
// the floor, with a little lift: the camera behind the avatar looks down,
// and a throw along it would hit the ground at their feet.
function throwBall() {
    const look = world.camera.forward;
    const flat = Math.hypot(look.x, look.z) || 1;
    const dx = look.x / flat,
        dz = look.z / flat;
    const feet = world.player.position;
    const ball = world.add({
        id: "ball-" + (game.thrown % 6),
        shape: "sphere",
        size: [0.45, 0.45, 0.45],
        look: "glossy",
        color: palette[1 % palette.length],
        position: [feet.x + dx * 0.9, feet.y + 1.3, feet.z + dz * 0.9],
        body: { type: "dynamic", mass: 6, bounce: 0.3 },
        solid: false,
    });
    ball.setVelocity([dx * 15, 2.5, dz * 15]);
    ball.onHit((other, speed) => {
        if (speed > 3 && world.time - lastHit > 0.08) {
            lastHit = world.time;
            sound.play("hit", Math.min(1, speed / 12));
        }
    });
    balls.push(ball);
    game.thrown++;
    sound.play("click");
}

input.onKeyDown((e) => {
    if (e.code === "KeyR") return world.restart();
    if (e.code !== "KeyE" || game.over) return;
    throwBall();
});

ui.hud("goal", "Knock the tower down", "top");
ui.hud("keys", "E  throw a ball   ·   R  build it again", "bottom");
world.onUpdate(() => {
    const down = crates.filter(knocked).length;
    ui.hud(
        "score",
        down +
            " / " +
            crates.length +
            " crates down  ·  " +
            game.thrown +
            " balls",
        "top-left"
    );
    if (!game.over && down === crates.length) {
        game.over = true;
        ui.banner(game.thrown <= 3 ? "Strike!" : "Down!", 4);
        sound.play("win");
    }
});
