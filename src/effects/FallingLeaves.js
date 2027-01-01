import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import { createLeafTexture, LEAF_COUNT } from '@/effects/leafTexture.js';
import { AIR, AIR_SHADER } from '@/rendering/air.js';
import { LAYERS } from '@/utils/constants.js';

/**
 * Leaves that drift down around the camera. There is a fixed number of them in a box: one that
 * leaves the box on a side comes back on the other. The graphics card does all the work.
 *
 * `leaves` comes from the theme: { sprites, colors, count, size }.
 */
export class FallingLeaves {
  constructor({ leaves, light }) {
    const { sprites, colors, count, size } = leaves;
    const quad = new PlaneGeometry(1, 1);
    this.geometry = new InstancedBufferGeometry();
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.attributes.position);
    this.geometry.setAttribute('uv', quad.attributes.uv);
    this.geometry.instanceCount = count;

    const seeds = new Float32Array(count * 4).map(() => Math.random());
    const looks = new Float32Array(count * 4);
    const color = new Color();
    for (let i = 0; i < count; i += 1) {
      color.set(colors[i % colors.length]).toArray(looks, i * 4);
      looks[i * 4 + 3] = sprites[i % sprites.length];
    }
    this.geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    this.geometry.setAttribute('aLook', new InstancedBufferAttribute(looks, 4));

    this.material = new ShaderMaterial({
      uniforms: {
        uLeaves: { value: createLeafTexture() },
        uTime: { value: 0 },
        uSize: { value: size },
        uLight: { value: light },
        air: AIR,
      },
      vertexShader: /* glsl */ `
        ${AIR_SHADER}
        const vec3 BOX = vec3(44.0, 13.0, 44.0);
        uniform float uTime;
        uniform float uSize;
        attribute vec4 aSeed;
        attribute vec4 aLook;
        varying vec2 vUv;
        varying vec4 vColor;

        void main() {
          float phase = aSeed.w * 6.2831853;
          vec3 place = aSeed.xyz * BOX;
          place.xz += uTime * vec2(0.9, 0.5) * (0.5 + aSeed.w);
          place.xz += vec2(sin(uTime * 1.3 + phase), cos(uTime * 1.1 + phase * 2.0)) * 0.7;
          place.y -= uTime * (0.7 + 0.6 * aSeed.w);
          place.y = mod(place.y, BOX.y) + air[9].x;
          place.xz = mod(place.xz - cameraPosition.xz + BOX.xz * 0.5, BOX.xz) - BOX.xz * 0.5;
          float edge = max(abs(place.x) / BOX.x, abs(place.z) / BOX.z) * 2.0;
          place.xz += cameraPosition.xz;

          // Tumbles around two axes.
          float turn = uTime * (1.5 + aSeed.x * 2.0) + phase;
          float roll = uTime * (1.0 + aSeed.y * 2.5) + phase * 3.0;
          vec2 corner = position.xy * uSize * (0.6 + 0.8 * aSeed.z);
          vec3 leaf = vec3(corner.x * cos(roll), corner.y, corner.x * sin(roll));
          leaf.yz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * leaf.yz;

          vUv = vec2((aLook.w + uv.x) / ${LEAF_COUNT.toFixed(1)}, uv.y);
          float fade = (1.0 - smoothstep(0.75, 1.0, edge)) * smoothstep(1.0, 3.0, distance(place, cameraPosition));
          fade *= 1.0 - tunnelShare(place);
          vColor = vec4(aLook.rgb * (0.7 + 0.3 * cos(turn)), fade);
          gl_Position = projectionMatrix * viewMatrix * vec4(place + leaf, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uLeaves;
        uniform vec3 uLight;
        varying vec2 vUv;
        varying vec4 vColor;
        void main() {
          vec4 sprite = texture2D(uLeaves, vUv);
          float alpha = sprite.a * vColor.a;
          if (alpha < 0.05) discard;
          gl_FragColor = vec4(vColor.rgb * sprite.rgb * uLight, alpha);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });

    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = LAYERS.air;
  }

  update(time) {
    this.material.uniforms.uTime.value = time;
  }

  dispose() {
    this.geometry.dispose();
    this.material.uniforms.uLeaves.value.dispose();
    this.material.dispose();
  }
}
