// Post-processing for the arena: bloom on anything hot (spell cores, glowing edges, embers, the moon), then a gritty
// grade — crushed shadows warmed toward umber, a little desaturation, a heavy vignette, film grain — and a hit punch
// (a brief lens shove and colour split) that main.js fires on heavy impacts. View only. ?fx=0 turns it all off.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, punch: { value: 0 }, flash: { value: 0 },
    grit: { value: 1 }, sat: { value: 0.86 }, shadowTint: { value: new THREE.Color('#3a2416') }, vig: { value: 0.55 },
  },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, punch, flash, grit, sat, vig; uniform vec3 shadowTint; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 61.7) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      vec2 uv = vUv - c * punch * 0.035;                          // the lens shoves in a touch on a big hit
      float split = 0.0015 + punch * 0.006;                       // colour fringing, mostly at the edges
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * split).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * split).b;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, sat);                               // a little drained
      col = mix(col, col * shadowTint * 2.6, (1.0 - smoothstep(0.0, 0.35, l)) * 0.35 * grit);   // umber in the shadows
      col = (col - 0.5) * (1.0 + 0.08 * grit) + 0.5;              // contrast
      float d = length(c * vec2(1.0, 0.85));
      col *= 1.0 - smoothstep(0.35, 0.95, d) * vig;               // heavy vignette
      col += (hash(vUv * 900.0) - 0.5) * 0.045 * grit;            // grain
      col = mix(col, vec3(0.6, 0.05, 0.03), flash * 0.25);        // red flash on a kill
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export function makePost(renderer, scene, camera, { enabled = true, grim = false } = {}) {
  if (!enabled) return { render: () => renderer.render(scene, camera), setSize() {}, punch() {}, flash() {}, calm() {}, enabled: false };
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), grim ? 0.55 : 0.42, 0.6, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());          // tone map + sRGB here, then grade the display-space picture
  const grade = new ShaderPass(GradeShader);
  grade.uniforms.grit.value = grim ? 1.15 : 0.85;
  grade.uniforms.sat.value = grim ? 0.82 : 0.9;
  composer.addPass(grade);
  let punchV = 0, flashV = 0, t = 0;
  return {
    enabled: true, composer, bloom, grade,
    setSize(w, h) { composer.setSize(w, h); bloom.resolution.set(w / 2, h / 2); },
    punch(k = 1) { punchV = Math.min(1.4, punchV + k); },
    flash(k = 1) { flashV = Math.min(1, flashV + k); },
    // the finishing blow is shown sharp: no lens shove, no colour split
    calm() { punchV = 0; flashV = 0; },
    render(dt) {
      t += dt; punchV *= Math.exp(-dt * 9); flashV *= Math.exp(-dt * 2.5);
      grade.uniforms.time.value = t % 100; grade.uniforms.punch.value = punchV; grade.uniforms.flash.value = flashV;
      composer.render(dt);
    },
  };
}
