/**
 * A tiny stand-in for Web Audio, for tests: nodes remember what they are
 * connected to, so a test can follow where a stream's sound goes.
 */
export class FakeNode {
    outputs = new Set<FakeNode>();
    gain = { value: 1 };
    constructor(public label: string, public stream?: any) {}
    connect(node: FakeNode) {
        this.outputs.add(node);
        return node;
    }
    disconnect(node?: FakeNode) {
        if (node) this.outputs.delete(node);
        else this.outputs.clear();
    }
}

export class FakeTrack {
    enabled = true;
    kind = "audio";
    readyState = "live";
    stopped = false;
    stop() {
        this.readyState = "ended";
        this.stopped = true;
    }
}

export class FakeStream {
    id = Math.random().toString(36).slice(2);
    constructor(public tracks: FakeTrack[] = [new FakeTrack()]) {}
    getTracks() {
        return this.tracks;
    }
    getAudioTracks() {
        return this.tracks;
    }
}

export class FakeContext {
    static last: FakeContext;
    closed = false;
    sources: FakeNode[] = [];
    constructor() {
        FakeContext.last = this;
    }
    resume() {
        return Promise.resolve();
    }
    close() {
        this.closed = true;
        return Promise.resolve();
    }
    createGain() {
        return new FakeNode("gain");
    }
    createMediaStreamSource(stream: any) {
        const node = new FakeNode("source", stream);
        this.sources.push(node);
        return node;
    }
    createMediaStreamDestination() {
        const node: any = new FakeNode("destination");
        node.stream = new FakeStream();
        return node;
    }
}

/** Whether sound from `from` reaches `to`, through any nodes. */
export function reaches(from: FakeNode, to: FakeNode): boolean {
    const seen = new Set<FakeNode>();
    const walk = (node: FakeNode): boolean => {
        if (node === to) return true;
        if (seen.has(node)) return false;
        seen.add(node);
        return Array.from(node.outputs).some(walk);
    };
    return walk(from);
}

/** The source node made for a stream. */
export function sourceOf(context: FakeContext, stream: any) {
    return [...context.sources].reverse().find((s) => s.stream === stream);
}
