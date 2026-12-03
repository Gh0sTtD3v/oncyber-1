// Engine-neutral measurement. Counts what reaches the GPU by wrapping the
// WebGPU API itself, so both engines are measured the same way whatever their
// own stats report.

export interface GpuCounters {
    draws: number;
    instances: number;
    submits: number;
    uploadBytes: number;
    passes: number;
}

const live = new WeakMap<object, number>();
let liveBytes = 0;
let peakBytes = 0;
export const counters: GpuCounters = {
    draws: 0,
    instances: 0,
    submits: 0,
    uploadBytes: 0,
    passes: 0,
};
export let device: GPUDevice | null = null;

const FORMAT_BYTES: Record<string, number> = {
    r8unorm: 1,
    rg8unorm: 2,
    rgba8unorm: 4,
    "rgba8unorm-srgb": 4,
    bgra8unorm: 4,
    "bgra8unorm-srgb": 4,
    rgba16float: 8,
    rgba32float: 16,
    r32float: 4,
    rg32float: 8,
    depth24plus: 4,
    "depth24plus-stencil8": 4,
    depth32float: 4,
    "depth32float-stencil8": 5,
    depth16unorm: 2,
};

function track(object: object, bytes: number) {
    live.set(object, bytes);
    liveBytes += bytes;
    peakBytes = Math.max(peakBytes, liveBytes);
}
function untrack(object: object) {
    const bytes = live.get(object);
    if (bytes == null) return;
    live.delete(object);
    liveBytes -= bytes;
}

export function instrumentWebGPU() {
    if (typeof GPUAdapter === "undefined") return;
    const requestDevice = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
        const created = await requestDevice.apply(this, args);
        device = created;
        return created;
    };
    const createBuffer = GPUDevice.prototype.createBuffer;
    GPUDevice.prototype.createBuffer = function (descriptor) {
        const buffer = createBuffer.call(this, descriptor);
        track(buffer, descriptor.size);
        return buffer;
    };
    const destroyBuffer = GPUBuffer.prototype.destroy;
    GPUBuffer.prototype.destroy = function () {
        untrack(this);
        return destroyBuffer.call(this);
    };
    const createTexture = GPUDevice.prototype.createTexture;
    GPUDevice.prototype.createTexture = function (descriptor) {
        const texture = createTexture.call(this, descriptor);
        const size = descriptor.size as any;
        const [w, h, layers] = Array.isArray(size)
            ? [size[0], size[1] ?? 1, size[2] ?? 1]
            : [size.width, size.height ?? 1, size.depthOrArrayLayers ?? 1];
        const format = String(descriptor.format);
        // Block-compressed formats: 0.5 to 1 byte per texel.
        const bpp =
            FORMAT_BYTES[format] ??
            (/^(bc1|bc4|etc2-rgb8|eac-r11)/.test(format)
                ? 0.5
                : /^(bc|astc|etc2|eac)/.test(format)
                  ? 1
                  : 4);
        const mips = (descriptor.mipLevelCount ?? 1) > 1 ? 4 / 3 : 1;
        track(
            texture,
            w * h * layers * bpp * mips * (descriptor.sampleCount ?? 1),
        );
        return texture;
    };
    const destroyTexture = GPUTexture.prototype.destroy;
    GPUTexture.prototype.destroy = function () {
        untrack(this);
        return destroyTexture.call(this);
    };
    const pass = GPURenderPassEncoder.prototype as any;
    for (const name of ["draw", "drawIndexed"]) {
        const original = pass[name];
        pass[name] = function (count: number, instances = 1, ...rest: any[]) {
            counters.draws++;
            counters.instances += instances;
            return original.call(this, count, instances, ...rest);
        };
    }
    for (const name of ["drawIndirect", "drawIndexedIndirect"]) {
        const original = pass[name];
        pass[name] = function (...args: any[]) {
            counters.draws++;
            return original.apply(this, args);
        };
    }
    // Render bundles are recorded once and replayed: count their draws when
    // a pass executes them, not when they are recorded.
    const bundle = (globalThis as any).GPURenderBundleEncoder?.prototype;
    const recorded = new WeakMap<
        object,
        { draws: number; instances: number }
    >();
    const bundleDraws = new WeakMap<
        object,
        { draws: number; instances: number }
    >();
    if (bundle) {
        const tally = (encoder: object) => {
            let t = recorded.get(encoder);
            if (!t) recorded.set(encoder, (t = { draws: 0, instances: 0 }));
            return t;
        };
        for (const name of ["draw", "drawIndexed"]) {
            const original = bundle[name];
            bundle[name] = function (
                count: number,
                instances = 1,
                ...rest: any[]
            ) {
                const t = tally(this);
                t.draws++;
                t.instances += instances;
                return original.call(this, count, instances, ...rest);
            };
        }
        for (const name of ["drawIndirect", "drawIndexedIndirect"]) {
            const original = bundle[name];
            bundle[name] = function (...args: any[]) {
                tally(this).draws++;
                return original.apply(this, args);
            };
        }
        const finish = bundle.finish;
        bundle.finish = function (...args: any[]) {
            const result = finish.apply(this, args);
            bundleDraws.set(result, tally(this));
            return result;
        };
        const execute = pass.executeBundles;
        pass.executeBundles = function (bundles: Iterable<object>) {
            for (const b of bundles) {
                const t = bundleDraws.get(b);
                if (t) {
                    counters.draws += t.draws;
                    counters.instances += t.instances;
                }
            }
            return execute.call(this, bundles);
        };
    }
    const beginPass = GPUCommandEncoder.prototype.beginRenderPass;
    GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
        counters.passes++;
        return beginPass.call(this, descriptor);
    };
    const submit = GPUQueue.prototype.submit;
    GPUQueue.prototype.submit = function (buffers) {
        counters.submits++;
        return submit.call(this, buffers);
    };
    const writeBuffer = GPUQueue.prototype.writeBuffer;
    GPUQueue.prototype.writeBuffer = function (
        buffer: GPUBuffer,
        offset: number,
        data: any,
        dataOffset?: number,
        size?: number,
    ) {
        const bytes =
            size != null
                ? size * (data.BYTES_PER_ELEMENT || 1)
                : data.byteLength -
                  (dataOffset || 0) * (data.BYTES_PER_ELEMENT || 1);
        counters.uploadBytes += bytes;
        return (writeBuffer as any).call(
            this,
            buffer,
            offset,
            data,
            dataOffset,
            size,
        );
    };
    const writeTexture = GPUQueue.prototype.writeTexture;
    GPUQueue.prototype.writeTexture = function (...args: any[]) {
        counters.uploadBytes += args[1]?.byteLength || 0;
        return (writeTexture as any).apply(this, args);
    };
}

export function gpuBytes() {
    return { live: liveBytes, peak: peakBytes };
}

export function resetCounters() {
    counters.draws = 0;
    counters.instances = 0;
    counters.submits = 0;
    counters.uploadBytes = 0;
    counters.passes = 0;
}

export function percentile(values: number[], p: number) {
    if (!values.length) return NaN;
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.min(
        sorted.length - 1,
        Math.max(0, Math.round((p / 100) * (sorted.length - 1))),
    );
    return sorted[index];
}

export function summary(values: number[]) {
    const mean = values.reduce((a, b) => a + b, 0) / (values.length || 1);
    return {
        p50: percentile(values, 50),
        p95: percentile(values, 95),
        p99: percentile(values, 99),
        mean,
        n: values.length,
    };
}

/** Wait for every queued GPU command, the end of a frame's real cost. */
export async function gpuIdle() {
    if (device) await device.queue.onSubmittedWorkDone();
}
