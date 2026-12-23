// group 0 — shared by every pass that traces rays
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> grid: array<vec2u>;
@group(0) @binding(2) var plantTex: texture_3d<f32>;
@group(0) @binding(3) var leafTex: texture_3d<f32>;
@group(0) @binding(4) var linSamp: sampler;
@group(0) @binding(6) var envLo: texture_2d<f32>;
@group(0) @binding(7) var<storage, read> sky: SkyState;
@group(0) @binding(8) var<storage, read_write> table: array<atomic<u32>>;
@group(0) @binding(9) var<storage, read_write> pool: array<Surfel>;
@group(0) @binding(10) var<storage, read_write> counts: array<atomic<u32>>;
