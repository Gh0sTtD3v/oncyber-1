// A capture with the 100STYLE joint names, facing -z (left hip on -x), in
// centimetres at 60 fps: a T-pose, a second standing, then two seconds of
// walking at 1.2 m/s with the legs swinging.
export function synthetic({ walk = 2, stand = 1 } = {}) {
    const joint = (name, offset, children = "", channels = 3) => `
JOINT ${name}
{
OFFSET ${offset}
CHANNELS ${channels} Zrotation Xrotation Yrotation
${children || "End Site\n{\nOFFSET 0 -5 0\n}"}
}`;
    const leg = (side, x) =>
        joint(
            `${side}Hip`,
            `${x} -5 0`,
            joint(
                `${side}Knee`,
                "0 -45 0",
                joint(`${side}Ankle`, "0 -42 0", joint(`${side}Toe`, "0 -5 12"))
            )
        );
    const arm = (side, x) =>
        joint(
            `${side}Collar`,
            `${x / 3} 15 0`,
            joint(
                `${side}Shoulder`,
                `${x} 0 0`,
                joint(
                    `${side}Elbow`,
                    `${x * 2.5} 0 0`,
                    joint(`${side}Wrist`, `${x * 2.5} 0 0`)
                )
            )
        );
    const hierarchy = `HIERARCHY
ROOT Hips
{
OFFSET 0 97 0
CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
${joint(
    "Chest",
    "0 10 0",
    joint(
        "Chest2",
        "0 10 0",
        joint(
            "Chest3",
            "0 10 0",
            joint(
                "Chest4",
                "0 10 0",
                joint("Neck", "0 15 0", joint("Head", "0 10 0")) +
                    arm("Left", -10) +
                    arm("Right", 10)
            )
        )
    )
)}
${leg("Left", -10)}
${leg("Right", 10)}
}
MOTION`;
    const order = [];
    hierarchy.replace(/(ROOT|JOINT) (\w+)/g, (_, __, n) => order.push(n));
    const frames = [];
    const total = 1 + stand * 60 + walk * 60;
    for (let f = 0; f < total; f++) {
        const t = Math.max(0, (f - 1 - stand * 60) / 60);
        const walking = f > stand * 60;
        const swing = walking ? 25 * Math.sin(t * 2 * Math.PI) : 0;
        const values = [];
        for (const name of order) {
            if (name === "Hips") values.push(0, 97, -120 * t, 0, 0, 0);
            else if (f === 0) values.push(0, 0, 0);
            else if (name === "LeftHip") values.push(0, swing, 0);
            else if (name === "RightHip") values.push(0, -swing, 0);
            else if (name === "LeftShoulder") values.push(70, 0, 0);
            else if (name === "RightShoulder") values.push(-70, 0, 0);
            else values.push(0, 0, 0);
        }
        frames.push(values.join(" "));
    }
    return `${hierarchy}
Frames: ${total}
Frame Time: ${1 / 60}
${frames.join("\n")}
`;
}
