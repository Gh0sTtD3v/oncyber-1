// name: Crate tower
// Any space. A tower of crates stands in front of where a visitor starts;
// E throws a ball where they look. Knock every crate off its spot. The
// crates and balls are physics bodies: they fall, tumble, pile up on the
// world's own floor, and walking into them shoves them.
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
function knocked(crate) {
    const home = crate.data.home;
    return distance(crate.position, home) > SIZE * 0.75;
}

input.onKeyDown((e) => {
    if (e.code === "KeyR" && game.over) return world.restart();
    if (e.code !== "KeyE" || game.over) return;
    const eye = world.camera.position,
        look = world.camera.forward;
    const ball = world.add({
        id: "ball-" + (game.thrown % 6),
        shape: "sphere",
        size: [0.45, 0.45, 0.45],
        look: "glossy",
        color: palette[1 % palette.length],
        position: [
            eye.x + look.x * 1.2,
            eye.y + look.y * 1.2,
            eye.z + look.z * 1.2,
        ],
        body: { type: "dynamic", mass: 6, bounce: 0.3 },
    });
    ball.setVelocity([look.x * 16, look.y * 16 + 2, look.z * 16]);
    ball.onHit((other, speed) => {
        if (speed > 3 && world.time - lastHit > 0.08) {
            lastHit = world.time;
            sound.play("hit", Math.min(1, speed / 12));
        }
    });
    balls.push(ball);
    game.thrown++;
    sound.play("click");
});

ui.hud("goal", "Knock the tower down: E throws a ball", "top");
world.onUpdate(() => {
    const down = crates.filter(knocked).length;
    ui.hud(
        "score",
        down + " / " + crates.length + " crates  ·  " + game.thrown + " balls",
        "top-left"
    );
    if (!game.over && down === crates.length) {
        game.over = true;
        ui.banner(game.thrown <= 3 ? "Strike!" : "Down!", 4);
        sound.play("win");
        ui.hud("again", "Press R to build it again", "bottom");
    }
});
