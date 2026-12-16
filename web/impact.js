import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;

export function meleeImpact(event, weapon, shieldMaterial) {
  const hit = event.type === 'hit';
  const blocked = event.type === 'block' || event.type === 'parry' || event.type === 'glance';
  if (!hit && !blocked) return null;

  const mass = weapon?.mass ?? 1;
  const speed = clamp(event.speed ?? 5, 0, 18);
  const stagger = clamp(event.stagger ?? 0, 0, .5);
  const damage = clamp(event.damage ?? 0, 0, 30);
  const load = clamp(.22 + mass * .085 + speed * .013 + stagger * .36 + damage * .014, .25, 1);
  const glance = event.type === 'glance';
  const power = load * (glance ? .46 : blocked ? .78 : event.haft ? .76 : 1);
  const form = weapon?.category === 'whip' ? weapon.id === 'chainwhip' ? 'chain' : 'lash'
    : event.style === 'thrust' && !event.haft ? 'thrust'
      : !event.haft && (weapon?.damage?.cut ?? 0) > 0 ? 'edge' : 'blunt';
  const surface = hit ? event.held ? 'armor' : 'body'
    : event.by !== 'shield' ? 'weapon'
      : !shieldMaterial || ['wood', 'briar'].includes(shieldMaterial) ? 'wood'
        : ['emerald', 'sapphire', 'ruby', 'diamond'].includes(shieldMaterial) ? 'gem' : 'metal';
  return { power, form, surface, glance, parry: event.type === 'parry', hit, heavy: power >= .62 };
}

// Local clouds expand and fade independently. For small hits only a few puffs are
// emitted, while big impacts push a low fan of dust away from the defender.
export class ImpactDust {
  constructor(scene, tint, random) {
    this.random = random;
    this.next = 0;
    this.pool = Array.from({ length: 320 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, span: 1, size: 0 }));
    this.geometry = new THREE.BufferGeometry();
    for (const [name, width] of [['position', 3], ['aSize', 1], ['aAlpha', 1], ['aAngle', 1]]) {
      this.geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(this.pool.length * width), width).setUsage(THREE.DynamicDrawUsage));
    }
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uTint: { value: new THREE.Color(tint).lerp(new THREE.Color('#d6c3a5'), .30) },
        uHeight: { value: 720 },
      },
      vertexShader: `
        #include <fog_pars_vertex>
        attribute float aSize, aAlpha, aAngle;
        uniform float uHeight;
        varying float vAlpha, vAngle;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
          gl_Position = aAlpha > .001 ? projectionMatrix * mvPosition : vec4(-2.,-2.,1.,1.);
          gl_PointSize = clamp(aSize * uHeight * projectionMatrix[1][1] / (2. * max(.1, -mvPosition.z)), 1., 256.);
          vAlpha = aAlpha;
          vAngle = aAngle;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform vec3 uTint;
        varying float vAlpha, vAngle;
        void main() {
          vec2 q = gl_PointCoord * 2. - 1.;
          mat2 rot = mat2(cos(vAngle), sin(vAngle), -sin(vAngle), cos(vAngle));
          vec2 p = rot * q;
          float shape = exp(-4. * dot(p,p)) * .6
            + exp(-10. * dot(p - vec2(.32,.17), p - vec2(.32,.17))) * .27
            + exp(-12. * dot(p + vec2(.28,.22), p + vec2(.28,.22))) * .34;
          float breakup = .77 + .14 * sin(17.*p.x + 8.*p.y) + .09 * cos(29.*p.y - 13.*p.x);
          gl_FragColor = vec4(uTint, shape * breakup * vAlpha * (1.-smoothstep(.75,1.,length(q))));
          #include <fog_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.cloud = new THREE.Points(this.geometry, material);
    this.cloud.name = 'impact-dust';
    this.cloud.frustumCulled = false;
    scene.add(this.cloud);
  }

  burst(at, count, speed, direction) {
    const rand = this.random;
    const angles = this.geometry.attributes.aAngle;
    for (let i = 0; i < count; i++) {
      const index = this.next;
      const p = this.pool[index];
      this.next = (index + 1) % this.pool.length;
      const angle = direction ? Math.atan2(direction[1], direction[0]) + (rand() - .5) * 3.7 : rand() * Math.PI * 2;
      const k = speed * (.22 + rand() * .78);
      p.p.set(at[0] + Math.cos(angle) * .14, at[1] + rand() * .11, at[2] + Math.sin(angle) * .14);
      p.v.set(Math.cos(angle) * k, .32 + rand() * speed * .46, Math.sin(angle) * k);
      p.life = p.span = .39 + rand() * .68;
      p.size = .19 + rand() * .29 + speed * .036;
      angles.setX(index, rand() * Math.PI * 2);
    }
    angles.needsUpdate = true;
  }

  update(dt, height) {
    const { position, aSize, aAlpha } = this.geometry.attributes;
    this.cloud.material.uniforms.uHeight.value = height;
    const drag = Math.exp(-dt * 3.2);
    for (const [i, p] of this.pool.entries()) {
      if (p.life <= 0) { aAlpha.setX(i, 0); continue; }
      p.life -= dt;
      p.v.multiplyScalar(drag);
      p.v.y -= .26 * dt;
      p.p.addScaledVector(p.v, dt);
      p.p.y = Math.max(.048, p.p.y);
      const age = clamp(1 - p.life / p.span, 0, 1);
      position.setXYZ(i, p.p.x, p.p.y, p.p.z);
      aSize.setX(i, p.size * (.65 + age * 1.85));
      aAlpha.setX(i, (1 - age) ** 2 * (.09 + .28 * Math.min(1, age * 13)));
    }
    for (const attribute of [position, aSize, aAlpha]) attribute.needsUpdate = true;
  }

  clear() {
    for (const p of this.pool) p.life = 0;
    this.geometry.attributes.aAlpha.array.fill(0);
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }
}
