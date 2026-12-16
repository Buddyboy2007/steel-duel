// Post-processing for the arena: bloom on anything hot (spell cores, glowing edges, embers, the moon), then a gritty
// grade — crushed shadows warmed toward umber, a little desaturation, a heavy vignette, film grain — and a hit punch
// (a brief lens shove and colour split) that main.js fires on heavy impacts. View only. ?fx=0 turns it all off.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, punch: { value: 0 }, flash: { value: 0 },
    grit: { value: 1 }, sat: { value: 0.86 }, shadowTint: { value: new THREE.Color('#3a2416') }, vig: { value: 0.55 },
    tint: { value: new THREE.Color(1, 1, 1) }, lift: { value: 0 },
    expo: { value: 1 }, warm: { value: 0 }, soft: { value: 0 }, grain: { value: 1 },
  },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, punch, flash, grit, sat, vig, lift, expo, warm, soft, grain; uniform vec3 shadowTint, tint; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 61.7) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      vec2 uv = vUv - c * punch * 0.035;                          // the lens shoves in a touch on a big hit
      float split = punch * 0.006;                               // colour fringing only on heavy impact
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * split).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * split).b;
      col *= expo;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, sat);
      // overcast daylight: honey in the mids, a cool sky-white in the highlights, and a soft shoulder so the
      // stone and sky read pale and airy instead of clipping
      float mid = smoothstep(0.08, 0.45, l) * (1.0 - smoothstep(0.55, 0.95, l));
      col += warm * mid * vec3(0.045, 0.02, -0.035);
      col += warm * smoothstep(0.6, 1.0, l) * vec3(-0.015, 0.0, 0.025);
      col = mix(col, 1.0 - exp(-col * 1.6), soft);                               // a little drained
      col = mix(col, col * shadowTint * 2.6, (1.0 - smoothstep(0.0, 0.35, l)) * 0.35 * grit);   // umber in the shadows
      col = (col - 0.5) * (1.0 + 0.08 * grit) + 0.5;              // contrast
      col = col * tint + lift * (1.0 - col);                      // a colour cast and a misty lift in the blacks
      float d = length(c * vec2(1.0, 0.85));
      col *= 1.0 - smoothstep(0.35, 0.95, d) * vig;               // heavy vignette
      col += (hash(vUv * 900.0) - 0.5) * 0.045 * grit * grain;            // grain
      col = mix(col, vec3(0.6, 0.05, 0.03), flash * 0.25);        // red flash on a kill
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export function makePost(renderer, scene, camera, { enabled = true, grim = false, ao = false, souls = false, grade: grade_ = 'lands' } = {}) {
  if (!enabled) return { render: () => renderer.render(scene, camera), setSize() {}, punch() {}, flash() {}, calm() {}, enabled: false };
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // ground-truth ambient occlusion: contact shadow where a boot meets the sand, under a pauldron, in the armpit,
  // between the stones. Sprites (haze, crowd cards, motes) and see-through things are left out of its depth.
  let gtao = null;
  if (ao) {
    gtao = new GTAOPass(scene, camera, 512, 512);
    gtao.output = GTAOPass.OUTPUT.Default; gtao.blendIntensity = 0.61;
    gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.6, thickness: 1.2, scale: 1.1, samples: 12 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    const base = gtao.overrideVisibility.bind(gtao);
    gtao.overrideVisibility = function () {
      base();
      // anything not solid (swing trails, glows, blood mist, decals, sprites) would cast AO as if it were a wall
      const clear = (m) => m && (m.transparent || m.blending !== THREE.NormalBlending || m.depthWrite === false);
      this.scene.traverse((o) => { const m = o.material; if (o.visible && (o.isSprite || (Array.isArray(m) ? m.every(clear) : clear(m)))) o.visible = false; });
    };
    composer.addPass(gtao);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), grim ? 0.55 : 0.42, 0.6, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());          // tone map + sRGB here, then grade the display-space picture
  // The composer renders to offscreen textures, where the renderer's canvas
  // antialias setting doesn't cover weapon tips, seams or the bright rims on armor.
  const antialias = new ShaderPass(FXAAShader);
  composer.addPass(antialias);
  const grade = new ShaderPass(GradeShader);
  grade.uniforms.grit.value = grim ? 1.15 : 0.85;
  grade.uniforms.sat.value = grim ? 0.82 : 0.9;
  // look=souls: drained and cold, slate in the shadows, a faint mist over the blacks, a deeper vignette
  if (souls) {
    const u = grade.uniforms; u.sat.value = 0.6; u.grit.value = 1.0; u.vig.value = 0.66; u.lift.value = 0.025;
    u.shadowTint.value.set('#1e2632'); u.tint.value.setRGB(0.95, 0.985, 1.04);
  }
  // look=lands (the default souls look now): the reference fights are bright overcast afternoons, pale weathered
  // stone, gold banners and moss, a faint haze over everything and almost no vignette. ?grade=grim keeps the old one.
  if (souls && grade_ !== 'grim') {
    const u = grade.uniforms; u.sat.value = 0.74; u.grit.value = 0.58; u.vig.value = 0.26; u.lift.value = 0.024;
    u.shadowTint.value.set('#3a3a40'); u.tint.value.setRGB(1.0, 0.99, 0.97); u.expo.value = 1.02; u.warm.value = 0.6; u.soft.value = 0.22; u.grain.value = 0.15;
    bloom.strength = 0.26; bloom.threshold = 0.82; bloom.radius = 0.75;
  }
  composer.addPass(grade);
  let punchV = 0, flashV = 0, t = 0;
  return {
    enabled: true, composer, bloom, grade, gtao,
    setSize(w, h) {
      composer.setSize(w, h);
      bloom.resolution.set(w / 2, h / 2);
      const ratio = renderer.getPixelRatio();
      antialias.uniforms.resolution.value.set(1 / (w * ratio), 1 / (h * ratio));
    },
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
