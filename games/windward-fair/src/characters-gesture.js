// Additive gameplay accents on the avatar kit's locomotion. Restore each baseline
// before the next mixer update: a motionless bone must never accumulate the tilt.
export function createGestures(T, stage) {
    const rigs = new Map();
    const euler = new T.Euler(0, 0, 0, "YXZ");
    const rotation = new T.Quaternion();
    const position = new T.Vector3();
    const forward = new T.Vector3();
    const stageRotation = new T.Quaternion();
    const shaft = new T.CylinderGeometry(0.033, 0.044, 0.41, 8);
    const bell = new T.CylinderGeometry(0.105, 0.105, 0.23, 10);
    const wood = new T.MeshLambertMaterial({ color: 0xffce7d });
    const enamel = new T.MeshLambertMaterial({ color: 0xd65344 });

    function rigFor(avatar) {
        let rig = rigs.get(avatar);
        if (rig?.vrm === avatar.vrm) return rig;
        if (rig) release(avatar);
        const handle = new T.Mesh(shaft, wood);
        const head = new T.Mesh(bell, enamel);
        handle.position.y = 0.185;
        head.position.y = 0.395;
        head.rotation.z = Math.PI / 2;
        const tool = new T.Group();
        tool.add(handle, head);
        tool.visible = false;
        stage.add(tool);
        const bones = {};
        for (const name of [
            "spine",
            "head",
            "leftUpperArm",
            "rightUpperArm",
            "leftLowerArm",
            "rightLowerArm",
        ]) {
            const node = avatar.vrm.humanoid.getNormalizedBoneNode(name);
            if (node)
                bones[name] = {
                    node,
                    baseline: new T.Quaternion(),
                    touched: false,
                };
        }
        const hand =
            avatar.vrm.humanoid.getRawBoneNode?.("rightHand") ??
            avatar.vrm.humanoid.getNormalizedBoneNode("rightHand");
        rig = {
            vrm: avatar.vrm,
            flip: avatar.vrm.meta?.metaVersion === "0" ? -1 : 1,
            hand,
            bones,
            tool,
        };
        rigs.set(avatar, rig);
        return rig;
    }

    function restore() {
        for (const rig of rigs.values()) {
            for (const bone of Object.values(rig.bones)) {
                if (bone.touched) bone.node.quaternion.copy(bone.baseline);
                bone.touched = false;
            }
            rig.tool.visible = false;
        }
    }
    function release(avatar) {
        const rig = rigs.get(avatar);
        if (rig) stage.remove(rig.tool);
        rigs.delete(avatar);
    }

    function update(avatar, player, time) {
        const action = player.action;
        if (
            !avatar.vrm ||
            !["strike", "dash", "catch", "stumble", "celebrate"].includes(
                action
            )
        )
            return;
        const rig = rigFor(avatar);
        const bend = (name, x, y, z, weight = 1) => {
            const bone = rig.bones[name];
            if (!bone) return;
            bone.baseline.copy(bone.node.quaternion);
            rotation.setFromEuler(
                euler.set(x * weight, y * weight, z * weight)
            );
            rotation.x *= rig.flip;
            rotation.z *= rig.flip;
            bone.node.quaternion.multiply(rotation);
            bone.touched = true;
        };
        let strike = 0;
        if (action === "strike") {
            const t = Math.max(0, Math.min(1, 1 - player.actionTime / 0.36));
            // Short preparation, crisp contact, long recovery. Tool swings outside the face.
            strike =
                t < 0.23
                    ? Math.sin(((t / 0.23) * Math.PI) / 2)
                    : Math.pow((1 - t) / 0.77, 1.7);
            const weight = Math.min(1, t * 13, (1 - t) * 11);
            bend("spine", 0.13 * strike, 0.25 - 0.5 * strike, 0.05, weight);
            bend("rightUpperArm", -0.8 + 0.5 * strike, 0.1, -0.25, weight);
            bend("rightLowerArm", -0.72 + 0.63 * strike, -0.2, 0, weight);
            bend("head", -0.09 * strike, 0.09, 0, weight);
        } else if (action === "dash") {
            const weight = Math.sin(
                Math.PI * Math.max(0, Math.min(1, player.actionTime / 0.23))
            );
            bend("spine", 0.42, 0, 0.07, weight);
            bend("head", -0.27, 0, 0, weight);
            bend("leftUpperArm", 0.47, 0, -0.25, weight);
            bend("rightUpperArm", 0.47, 0, 0.25, weight);
        } else if (action === "stumble") {
            const weight = Math.min(1, Math.max(0, player.actionTime * 6));
            bend("spine", 0.32, 0, Math.sin(time * 23) * 0.11, weight);
            bend("leftUpperArm", -0.36, 0, 0.6, weight);
            bend("rightUpperArm", -0.2, 0, -0.85, weight);
        } else {
            const weight =
                action === "celebrate"
                    ? 0.92
                    : Math.min(1, Math.max(0, player.actionTime * 9));
            const reach =
                action === "celebrate"
                    ? 1.95 + 0.19 * Math.sin(time * 10 + player.index)
                    : 1.35;
            bend("leftUpperArm", -0.2, 0.16, reach, weight);
            bend("rightUpperArm", -0.2, -0.16, -reach, weight);
            bend("leftLowerArm", -0.21, 0, 0, weight);
            bend("rightLowerArm", -0.21, 0, 0, weight);
            bend("head", -0.12, 0, 0, weight);
        }
        // Transfer just the normalized pose. Springbones have already advanced once in kit.update.
        avatar.vrm.humanoid.update?.();
        if (action === "strike" && rig.hand) {
            rig.hand.getWorldPosition(position);
            rig.tool.position.copy(stage.worldToLocal(position));
            // Self rigs sit under the locomotion pivot; remote rigs may own
            // the same yaw directly. Use the rendered world heading for both.
            avatar.root.getWorldDirection(forward);
            const heading = Math.atan2(forward.x, forward.z);
            rig.tool.quaternion.setFromEuler(
                euler.set(-0.36 + 2.28 * strike, heading, -0.24, "YXZ")
            );
            rig.tool.quaternion.premultiply(
                stage.getWorldQuaternion(stageRotation).invert()
            );
            rig.tool.visible = avatar.root.visible;
        }
    }
    function dispose() {
        for (const avatar of rigs.keys()) release(avatar);
        for (const resource of [shaft, bell, wood, enamel]) resource.dispose();
    }
    return { restore, update, release, dispose };
}
