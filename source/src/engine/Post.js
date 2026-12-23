// The last stretch runs through three.js: bloom, film-like tone mapping, a hint
// of vignette and grain, then the canvas.
import * as THREE from 'three/webgpu';
import { Fn, clamp, dot, float, fract, mix, pow, screenCoordinate, screenUV, sin, smoothstep, texture, uniform, vec2, vec3, vec4, agxToneMapping } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.time = uniform(0);
    this.contrast = uniform(0.62);
    this.saturation = uniform(1.04);
    this.vignette = uniform(0.22);
    this.grain = uniform(0.012);
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
  }
  setSource(gpuTexture) {
    const ext = new THREE.ExternalTexture(gpuTexture);
    ext.minFilter = ext.magFilter = THREE.LinearFilter;
    ext.generateMipmaps = false;
    this.src?.dispose();
    this.src = ext;
    if (this.node) { this.node.value = ext; return; }
    const src = (this.node = texture(ext));
    const glow = (this.bloom = bloom(src, 0.022, 0.7, 0.0));
    const sat = this.saturation, con = this.contrast, vig = this.vignette, gr = this.grain, t = this.time;
    this.pipeline.outputNode = Fn(() => {
      const c = src.sample(screenUV).rgb.add(glow.rgb).toVar();
      const q = screenUV.sub(0.5).toVar();
      c.mulAssign(float(1).sub(smoothstep(0.25, 0.95, dot(q, q).mul(2.2)).mul(vig)));
      const m = agxToneMapping(c, float(1)).toVar();            // linear sRGB out
      // the "look": AgX is flat by design, give it some punch
      const enc = pow(clamp(m, 0, 1), vec3(1 / 2.2)).toVar();
      const l = dot(enc, vec3(0.2126, 0.7152, 0.0722));
      enc.assign(mix(vec3(l), enc, sat));
      // gentle S-curve: contrast in the mid-tones without crushing the shadows
      enc.addAssign(enc.mul(enc.oneMinus()).mul(enc.mul(2).sub(0.94)).mul(con));
      const n = fract(sin(dot(screenCoordinate.xy.add(t), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      enc.addAssign(n.mul(gr));
      return vec4(clamp(enc, 0, 1), 1);
    })();
    this.pipeline.needsUpdate = true;
  }
  render(t) { this.time.value = (t * 60) % 977; this.pipeline.render(); }
}
