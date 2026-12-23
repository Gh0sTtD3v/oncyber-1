// tokens-ok-file: dev fixture: a test scene.
import { useEffect, useRef } from "react";
import { useRouter } from "next/router";
import * as THREE from "three/webgpu";
import {
    galleryFrameLayout,
    galleryLabelText,
    normalizeFrame,
} from "@3/three/factory/border/galleryFrame";
import { GalleryLabelBatch } from "@3/three/factory/border/galleryLabelBatch";
import { OrnateFrames } from "@3/three/factory/border/ornateFrames";
import OrnateFrameMaterial from "@3/three/factory/border/ornateframematerial";
import {
    FRAME_STYLES,
    FRAME_STYLE_DEFAULTS,
} from "@3/three/factory/border/galleryFrame";

/** Artworks as the space stores them: a wallet NFT, an upload, a credit. */
const WORKS = [
    {
        size: [3, 1.7],
        hue: 0.72,
        data: {
            name: "Jericho, The Last Light",
            mime_type: "image/jpeg",
            blockchain: "ethereum",
            token_id: "12",
            contract_address: "0xabc",
            collection: { name: "Jericho" },
            creator: { address: "0x8f3a91c2d4e5f60718293a4b5c6d7e8f90a1b2c3" },
        },
        credit: null,
    },
    {
        size: [1.2, 1.5],
        hue: 0.08,
        data: { name: "Study for a window.png", mime_type: "image/png" },
        credit: {
            artist: "Ana Ruiz",
            location: "Mexico City",
            year: "2024",
            medium: "Oil on linen",
            x: "anaruiz",
            website: "anaruiz.studio",
        },
    },
    {
        size: [0.6, 0.6],
        hue: 0.45,
        data: {
            name: "Chromie Squiggle #4412",
            mime_type: "text/html",
            blockchain: "ethereum",
            token_id: "4412",
            contract_address: "0xdef",
            collection: { name: "Chromie Squiggle by Snowfro" },
            creator: { user: { username: "snowfro" } },
            created_date: "2020-11-27T00:00:00Z",
        },
        credit: null,
    },
];

/**
 * Local check for the gallery wall labels: framed works of different sizes
 * on a wall at eye height, seen from where a visitor stands. `?x=` moves
 * the camera along the wall, `?d=` sets its distance, `?renderer=webgl`.
 */
export default function GalleryLabelsFixture() {
    const ref = useRef<HTMLDivElement>(null);
    const router = useRouter();
    useEffect(() => {
        const host = ref.current;
        if (!host || !router.isReady) return;
        const q = router.query;
        const renderer = new THREE.WebGPURenderer({
            antialias: true,
            forceWebGL: q.renderer === "webgl",
        });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
        host.append(renderer.domElement);
        const scene = new THREE.Scene();
        scene.background = new THREE.Color("#2a2826");
        scene.add(new THREE.HemisphereLight("#ffffff", "#444", 2.4));
        const camera = new THREE.PerspectiveCamera(
            Number(q.fov) || 60,
            1,
            0.05,
            100
        );
        const wall = new THREE.Mesh(
            new THREE.PlaneGeometry(14, 5),
            new THREE.MeshStandardNodeMaterial({
                color: typeof q.wall === "string" ? "#" + q.wall : "#4a4744",
            })
        );
        wall.position.set(0, 2.5, 0);
        scene.add(wall);
        const floor = new THREE.Mesh(
            new THREE.PlaneGeometry(14, 10),
            new THREE.MeshStandardNodeMaterial({ color: "#3a3532" })
        );
        floor.rotation.x = -Math.PI / 2;
        scene.add(floor);

        const labels = new GalleryLabelBatch(scene);
        const ornate = new OrnateFrames(scene, new OrnateFrameMaterial());
        // ?styles=1 hangs one work per frame style; ?style= picks one for all.
        const all = q.styles === "1";
        const works = all
            ? FRAME_STYLES.map((style, i) => ({
                  ...WORKS[i % 2],
                  size: [1, 1.3] as number[],
                  style,
              }))
            : WORKS.map((it) => ({
                  ...it,
                  style: (q.style as string) || "gallery",
              }));
        let x = all ? -6 : -4.5;
        for (const work of works) {
            const frame = normalizeFrame({
                style: work.style,
                label: !all,
                ...(q.padding ? { padding: Number(q.padding) } : {}),
                ...(q.depth ? { depth: Number(q.depth) } : {}),
            })!;
            // ?color=b9bcbf recolours every frame.
            const color = q.color
                ? `#${q.color}`
                : FRAME_STYLE_DEFAULTS[frame.style]?.color ?? "#141414";
            const [w, h] = work.size;
            const art = new THREE.Group();
            const depth = 0.04;
            const layout = galleryFrameLayout({
                width: w,
                height: h,
                depth,
                frame,
                withLabel: true,
            });
            art.position.set(x + layout.outer.w / 2, 1.6, depth / 2);
            scene.add(art);
            for (const box of layout.boxes) {
                const mesh = new THREE.Mesh(
                    new THREE.BoxGeometry(box.w, box.h, box.d),
                    new THREE.MeshStandardNodeMaterial({
                        color: box.part === "frame" ? color : "#ece8e1",
                    })
                );
                mesh.position.set(box.x, box.y, box.z);
                art.add(mesh);
            }
            const picture = new THREE.Mesh(
                new THREE.PlaneGeometry(w, h),
                new THREE.MeshBasicNodeMaterial({
                    color: new THREE.Color().setHSL(work.hue, 0.35, 0.42),
                })
            );
            picture.position.z = depth / 2 + 0.001;
            art.add(picture);
            art.updateMatrixWorld();
            if (layout.ornate) ornate.set(art, layout.ornate, color, art);
            labels.setShadows(art, layout.shadows);
            const text = galleryLabelText(work.data, work.credit);
            if (text && layout.label)
                labels.set(art, layout.label, text, q.round === "1");
            x += layout.outer.w + (all ? 0.9 : 1.6);
        }

        const fit = () => {
            const width = Math.max(1, host.clientWidth);
            const height = Math.max(1, host.clientHeight);
            renderer.setSize(width, height);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        };
        fit();
        const resize = new ResizeObserver(fit);
        resize.observe(host);
        const camX = Number(q.x) || 0;
        const distance = Number(q.d) || 3;
        renderer.setAnimationLoop(() => {
            camera.position.set(camX, 1.6, distance);
            camera.lookAt(camX + (Number(q.look) || 0), 1.45, 0);
            labels.flush();
            ornate.flush();
            renderer.render(scene, camera);
        });
        return () => {
            renderer.setAnimationLoop(null);
            resize.disconnect();
            labels.dispose();
            ornate.dispose();
            renderer.dispose();
            renderer.domElement.remove();
        };
    }, [router.isReady, router.query]);
    return <div ref={ref} style={{ position: "fixed", inset: 0 }} />;
}

export function getServerSideProps() {
    return process.env.NODE_ENV === "development"
        ? { props: {} }
        : { notFound: true };
}
