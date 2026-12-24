// Thin layer over WebGPU compute. Binding layouts are read from the WGSL itself,
// and resources are bound by the name of the shader variable.

export class NoWebGPU extends Error {}
// iPads call themselves Macs, but no Mac has a touch screen
export const handheld = () => navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const WANTED = ['float32-filterable', 'timestamp-query', 'texture-formats-tier1'];
// textures that hold 32-bit floats and are only ever read with textureLoad
const UNFILTERABLE = new Set(['gA', 'pA', 'hD', 'hS', 'hist', 'landT']);

export class Gpu {
  // `plain` leaves optional features off, to try what a modest adapter would do
  static async create({ plain = false } = {}) {
    if (!navigator.gpu) throw new NoWebGPU('navigator.gpu missing');
    let adapter = null;
    try { adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch { /* handled below */ }
    if (!adapter) throw new NoWebGPU('no adapter');
    const features = plain ? [] : WANTED.filter((f) => adapter.features.has(f));
    const device = await adapter.requestDevice({ requiredFeatures: features });
    return new Gpu(adapter, device);
  }

  constructor(adapter, device) {
    this.adapter = adapter;
    this.device = device;
    this.layouts = new Map();
    this.ids = new WeakMap();
    this.nextId = 1;
    this.has = (f) => device.features.has(f);
    const i = adapter.info ?? {}; this.info = `${i.vendor ?? ''} ${i.architecture ?? ''}`.trim();
    this.software = !!(i.isFallbackAdapter ?? adapter.isFallbackAdapter) || /swiftshader/i.test(this.info);
    // phones, tablets, and graphics built into the processor
    this.modest = handheld() || /^(qualcomm|arm|img-tec|imagination|samsung|broadcom)/i.test(this.info) || (/^intel/i.test(this.info) && !/hpg/i.test(this.info));
    device.addEventListener('uncapturederror', (e) => console.error('[webgpu]', e.error.message));
  }

  idOf(r) {
    let i = this.ids.get(r);
    if (!i) this.ids.set(r, (i = this.nextId++));
    return i;
  }

  buffer(label, size, usage = 0, data = null) {
    const b = this.device.createBuffer({ label, size: Math.ceil(size / 4) * 4, usage: usage | GPUBufferUsage.COPY_DST });
    if (data) this.device.queue.writeBuffer(b, 0, data);
    return b;
  }

  texture(label, w, h, format, { d = 0, usage = 0 } = {}) {
    return this.device.createTexture({
      label, format, dimension: d ? '3d' : '2d', size: d ? [w, h, d] : [w, h],
      usage: usage || GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
  }

  layout(entries) {
    const key = JSON.stringify(entries);
    let l = this.layouts.get(key);
    if (!l) this.layouts.set(key, (l = this.device.createBindGroupLayout({ entries })));
    return l;
  }

  async module(label, code) {
    const m = this.device.createShaderModule({ label, code });
    const info = await m.getCompilationInfo();
    const errors = info.messages.filter((x) => x.type === 'error');
    if (errors.length) {
      const lines = code.split('\n');
      const text = errors.slice(0, 8).map((e) => `${label}:${e.lineNum}:${e.linePos} ${e.message}\n    ${lines[e.lineNum - 1] ?? ''}`).join('\n');
      throw new Error(`WGSL ${text}`);
    }
    return m;
  }

  // `shared` lists bind groups that keep all their declared bindings, so that one
  // bind group can serve several pipelines.
  async kernel(label, code, entry = 'main', { shared = [] } = {}) {
    const module = await this.module(label, code);
    const { bindings, used } = reflect(code, entry);
    const groups = [];
    for (const b of bindings) {
      if (!shared.includes(b.group) && !used.has(b.name)) continue;
      (groups[b.group] ||= []).push(b);
    }
    for (let i = 0; i < groups.length; i++) groups[i] ||= [];
    const layouts = groups.map((g) => this.layout(g.map(layoutEntry)));
    let pipeline;
    try {
      pipeline = await this.device.createComputePipelineAsync({
        label: `${label}.${entry}`,
        layout: this.device.createPipelineLayout({ bindGroupLayouts: layouts }),
        compute: { module, entryPoint: entry },
      });
    } catch (e) {
      // Safari puts the whole translated shader first and the reason last
      const m = String(e?.message ?? e);
      throw new Error(`[${label}.${entry}] ${m.length > 900 ? `… ${m.slice(-900)}` : m}`);
    }
    return new Kernel(this, `${label}.${entry}`, pipeline, layouts, groups);
  }
}

class Kernel {
  constructor(gpu, label, pipeline, layouts, groups) {
    Object.assign(this, { gpu, label, pipeline, layouts, groups, cache: new Map() });
  }
  group(i, res) {
    const list = this.groups[i];
    let key = `${i}`;
    for (const b of list) {
      const r = res[b.name];
      if (!r) throw new Error(`${this.label}: nothing bound to "${b.name}"`);
      key += `|${this.gpu.idOf(r)}`;
    }
    let g = this.cache.get(key);
    if (!g) {
      if (this.cache.size > 64) this.cache.clear();
      g = this.gpu.device.createBindGroup({
        label: `${this.label}#${i}`, layout: this.layouts[i],
        entries: list.map((b) => ({ binding: b.binding, resource: resourceOf(res[b.name]) })),
      });
      this.cache.set(key, g);
    }
    return g;
  }
  bind(pass, res) {
    pass.setPipeline(this.pipeline);
    for (let i = 0; i < this.groups.length; i++) pass.setBindGroup(i, this.group(i, res));
  }
  run(pass, res, x, y = 1, z = 1) {
    this.bind(pass, res);
    pass.dispatchWorkgroups(x, y, z);
  }
  runIndirect(pass, res, buffer) {
    this.bind(pass, res);
    pass.dispatchWorkgroupsIndirect(buffer, 0);
  }
}

const views = new WeakMap();
function resourceOf(r) {
  if (r instanceof GPUBuffer) return { buffer: r };
  if (r instanceof GPUTexture) {
    let v = views.get(r);
    if (!v) views.set(r, (v = r.createView()));
    return v;
  }
  return r;
}

function layoutEntry(b) {
  const e = { binding: b.binding, visibility: GPUShaderStage.COMPUTE };
  let m;
  if (b.space) {
    const [space, access] = b.space.split(',').map((s) => s.trim());
    e.buffer = { type: space === 'uniform' ? 'uniform' : access === 'read_write' ? 'storage' : 'read-only-storage' };
  } else if (b.type === 'sampler') {
    e.sampler = { type: 'filtering' };
  } else if ((m = b.type.match(/^texture_storage_(\dd)<\s*(\w+)/))) {
    e.storageTexture = { access: 'write-only', format: m[2], viewDimension: m[1] };
  } else if ((m = b.type.match(/^texture_(\dd)<\s*(\w+)/))) {
    e.texture = { viewDimension: m[1], sampleType: m[2] === 'u32' ? 'uint' : UNFILTERABLE.has(b.name) ? 'unfilterable-float' : 'float' };
  } else throw new Error(`binding type ${b.type}`);
  return e;
}

// Which bindings does an entry point reach? A tiny call-graph walk over the source.
const reflected = new Map();
function reflect(source, entry) {
  let r = reflected.get(source);
  if (!r) {
    const code = source.replace(/\/\/[^\n]*/g, '');
    const bindings = [...code.matchAll(/@group\((\d+)\)\s*@binding\((\d+)\)\s*var(?:<([^>]+)>)?\s+(\w+)\s*:\s*([^;]+);/g)]
      .map((m) => ({ group: +m[1], binding: +m[2], space: m[3], name: m[4], type: m[5].trim() }));
    const fns = new Map();
    for (const m of code.matchAll(/\bfn\s+(\w+)\s*\(/g)) {
      let i = code.indexOf('{', m.index), depth = 0, j = i;
      for (; j < code.length; j++) {
        if (code[j] === '{') depth++;
        else if (code[j] === '}' && --depth === 0) break;
      }
      fns.set(m[1], new Set(code.slice(i, j).match(/[A-Za-z_]\w*/g)));
    }
    reflected.set(source, (r = { bindings, fns }));
  }
  const used = new Set(), seen = new Set([entry]), todo = [entry];
  while (todo.length) {
    for (const w of r.fns.get(todo.pop()) ?? []) {
      used.add(w);
      if (r.fns.has(w) && !seen.has(w)) { seen.add(w); todo.push(w); }
    }
  }
  return { bindings: r.bindings, used };
}
