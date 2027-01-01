import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { Entity } from '@/core/Entity.js';
import { AIR, AIR_SHADER } from '@/rendering/air.js';
import { LAYERS } from '@/utils/constants.js';
import { lerp, smoothstep } from '@/utils/math.js';

/**
 * What falls from the sky.
 * - count: how many at once, in a box of this size around the camera (m)
 * - velocity: with the wind, in m/s; sway: sideways movement, in metres
 * - size: width in metres; exposure: seconds of movement that make up a streak, as in a photo
 */
const PRECIPITATION = {
  rain: {
    count: 3200,
    box: [30, 14, 30],
    velocity: [1.5, -15, 1],
    sway: 0,
    size: 0.014,
    exposure: 0.03,
    opacity: 0.34,
    color: '#cfdbe4',
  },
  snow: {
    count: 4200,
    box: [34, 14, 34],
    velocity: [1.2, -1.9, 0.6],
    sway: 0.5,
    size: 0.05,
    exposure: 0.008,
    opacity: 0.9,
    color: '#ffffff',
  },
};

/** Banks of mist, in a square of this size around the camera (m). */
const MIST_COUNT = 70;
const MIST_AREA = 190;
/** How opaque they are at most. */
const MAX_MIST = 0.6;

/** Falling rain or snow, and banks of mist close to the ground. How much there is follows the weather. */
export class Weather extends Entity {
  #time = 0;
  #previousTime = 0;
  #materials = [];
  #atmosphere;
  /** By name, what falls: { mesh, count }. */
  #falling = {};
  #mist;

  /** `player` is the car that the camera follows. */
  constructor({ atmosphere, player }) {
    super();
    this.player = player;
    this.#atmosphere = atmosphere;
    for (const [name, look] of Object.entries(PRECIPITATION)) {
      if (atmosphere.weather.canHave(name)) this.#addPrecipitation(name, look);
    }
    this.#addMist();
  }

  update(dt) {
    this.#time += dt;
  }

  savePrevious() {
    super.savePrevious();
    this.#previousTime = this.#time;
  }

  interpolate(alpha) {
    super.interpolate(alpha);
    const time = lerp(this.#previousTime, this.#time, alpha);
    for (const { uniforms } of this.#materials) {
      uniforms.uTime.value = time;
      uniforms.uCameraVelocity?.value.copy(this.player.velocity);
    }
    const { values } = this.#atmosphere.weather;
    for (const [name, { mesh, count }] of Object.entries(this.#falling)) {
      mesh.geometry.instanceCount = Math.round(count * values[name]);
      mesh.visible = values[name] > 0.01;
    }
    // From the air of the stage, see rendering/air.js.
    const thickness = AIR.value[3] * 14 + AIR.value[7] * 12;
    this.#mist.material.uniforms.uStrength.value = smoothstep(thickness, 0.06, 0.55) * MAX_MIST;
    this.#mist.visible = thickness > 0.07;
  }

  #add(count, material, layer) {
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.instanceCount = count;
    const seeds = new Float32Array(count * 4).map(() => Math.random());
    geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = layer;
    this.object3D.add(mesh);
    this.#materials.push(material);
    return mesh;
  }

  /** Drops stay in a box that follows the camera: one that leaves it comes back on the other side. */
  #addPrecipitation(name, { count, box, velocity, sway, size, exposure, opacity, color }) {
    const material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCameraVelocity: { value: new Vector3() },
        uBox: { value: new Vector3(...box) },
        uVelocity: { value: new Vector3(...velocity) },
        uSway: { value: sway },
        uSize: { value: size },
        uExposure: { value: exposure },
        uColor: { value: new Color(color) },
        uLight: { value: this.#atmosphere.ambient },
        uOpacity: { value: opacity },
        air: AIR,
      },
      vertexShader: /* glsl */ `
        ${AIR_SHADER}
        uniform float uTime;
        uniform vec3 uCameraVelocity;
        uniform vec3 uBox;
        uniform vec3 uVelocity;
        uniform float uSway;
        uniform float uSize;
        uniform float uExposure;
        attribute vec4 aSeed;
        varying vec2 vShape;
        varying float vFade;

        void main() {
          float speed = 0.8 + 0.4 * aSeed.w;
          vec3 place = aSeed.xyz * uBox + uVelocity * speed * uTime;
          float phase = aSeed.w * 6.2831853;
          place.xz += vec2(sin(uTime * 1.7 + phase), cos(uTime * 1.3 + phase)) * uSway;
          place = mod(place - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5;

          // Seen from a moving car, they come from the front, and stretch.
          vec3 streak = mat3(viewMatrix) * (uVelocity * speed - uCameraVelocity) * uExposure;
          vec3 center = (viewMatrix * vec4(place + cameraPosition, 1.0)).xyz;
          vec2 along = length(streak.xy) > 0.0001 ? normalize(streak.xy) : vec2(0.0, 1.0);
          vec3 corner = center + streak * position.y;
          float size = uSize * (0.7 + 0.6 * aSeed.x);
          corner.xy += along * position.y * size + vec2(-along.y, along.x) * position.x * size;

          vec3 edge = abs(place) / uBox * 2.0;
          vFade = (1.0 - smoothstep(0.7, 1.0, max(edge.x, edge.z))) * smoothstep(0.6, 2.0, -center.z);
          // Nothing under the ground, nor in a tunnel.
          vFade *= step(air[9].x, place.y + cameraPosition.y) * (1.0 - tunnelShare(place + cameraPosition));
          vShape = position.xy * 2.0;
          gl_Position = projectionMatrix * vec4(corner, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uLight;
        uniform float uOpacity;
        varying vec2 vShape;
        varying float vFade;
        void main() {
          float alpha = (1.0 - vShape.x * vShape.x) * (1.0 - vShape.y * vShape.y) * uOpacity * vFade;
          if (alpha < 0.01) discard;
          // Lit by the sky, but still visible at night.
          gl_FragColor = vec4(uColor * (uLight * 0.85 + 0.06), alpha);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.#falling[name] = { mesh: this.#add(count, material, LAYERS.air), count };
  }

  #addMist() {
    const material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 0 },
        air: AIR,
      },
      vertexShader: /* glsl */ `
        ${AIR_SHADER}
        const float AREA = ${MIST_AREA.toFixed(1)};
        uniform float uTime;
        uniform float uStrength;
        attribute vec4 aSeed;
        varying vec2 vShape;
        varying float vPhase;
        varying float vStrength;
        varying vec3 vRay;

        void main() {
          vec2 place = aSeed.xy * AREA + uTime * vec2(0.8, 0.35) * (0.5 + aSeed.z);
          place = mod(place - cameraPosition.xz + AREA * 0.5, AREA) - AREA * 0.5;
          float distance = length(place);
          vec2 view = -place / max(distance, 0.001);
          vec2 size = vec2(26.0, 6.5) * (0.7 + 0.8 * aSeed.z);

          vec3 corner = vec3(place.x, 0.0, place.y);
          corner.xz += cameraPosition.xz + vec2(view.y, -view.x) * position.x * size.x;
          corner.y = (position.y + 0.42) * size.y + air[9].x;

          // Clear right around the camera, or it would hide the road all at once.
          vStrength = uStrength * smoothstep(10.0, 40.0, distance)
            * (1.0 - smoothstep(AREA * 0.36, AREA * 0.5, distance));
          vShape = position.xy * 2.0;
          vPhase = aSeed.w * 50.0;
          vRay = corner - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * vec4(corner, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${AIR_SHADER}
        uniform float uTime;
        varying vec2 vShape;
        varying float vPhase;
        varying float vStrength;
        varying vec3 vRay;

        float random(vec2 cell) {
          return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 point) {
          vec2 cell = floor(point);
          vec2 t = fract(point);
          t = t * t * (3.0 - 2.0 * t);
          return mix(
            mix(random(cell), random(cell + vec2(1.0, 0.0)), t.x),
            mix(random(cell + vec2(0.0, 1.0)), random(cell + vec2(1.0, 1.0)), t.x),
            t.y
          );
        }

        void main() {
          vec2 point = vShape * vec2(2.2, 1.2) + vPhase + vec2(uTime * 0.12, 0.0);
          float wisps = noise(point) * 0.65 + noise(point * 2.7) * 0.35;
          float shape = max(1.0 - dot(vShape, vShape), 0.0);
          gl_FragColor = vec4(airColor(normalize(vRay)) * 1.08, shape * smoothstep(0.2, 0.8, wisps) * vStrength);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.#mist = this.#add(MIST_COUNT, material, LAYERS.mist);
  }
}
