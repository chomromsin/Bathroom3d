// turns the surfel counter into indirect dispatch arguments
@group(0) @binding(0) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> args: array<u32>;
@compute @workgroup_size(1)
fn main() {
  let n = min(atomicLoad(&counts[0]), 98304u);
  atomicStore(&counts[0], n);
  args[0] = (n + 63u) / 64u; args[1] = 1u; args[2] = 1u;
}
