import {
  CanvasTexture,
  DataTexture,
  MeshPhysicalMaterial,
  ShaderChunk,
  SRGBColorSpace,
} from 'three';
import { extendMaterial } from '@/rendering/MaterialManager.js';
import SHADER from '@/shaders/carPaint.glsl';
import { createFormulaLivery, createLivery } from '@/vehicles/livery.js';

/** Colors of the e-208 GTI. `metallic` ones have flakes, which sparkle in the sun. */
export const CAR_COLORS = {
  vertigoBlue: { name: 'Vertigo Blue', hex: '#0066cc', metallic: true },
  elixirRed: { name: 'Elixir Red', hex: '#cc0033' },
  pearlWhite: { name: 'Pearl White', hex: '#f5f5f0', metallic: true },
  neraBlack: { name: 'Nera Black', hex: '#0d0d0d' },
  seleniumGrey: { name: 'Selenium Grey', hex: '#666666', metallic: true },
  gtiYellow: { name: 'GTI Yellow', hex: '#ffcc00' },
  orangeQuartz: { name: 'Orange Quartz', hex: '#cc6600', metallic: true },
  magneticBlue: { name: 'Magnetic Blue', hex: '#003366', metallic: true },
};
/** The championship has ten cars, for eight factory colors. */
export const EXTRA_COLORS = {
  forestGreen: { name: 'Forest Green', hex: '#0f6b45', metallic: true },
  heatherPurple: { name: 'Heather Purple', hex: '#7a3fa8', metallic: true },
};

export const DEFAULT_COLOR = 'vertigoBlue';
const ALL_COLORS = { ...CAR_COLORS, ...EXTRA_COLORS };

/** Accents, the same on every car. */
export const GTI_RED = '#e60026';

export const getCarColor = (id) => ALL_COLORS[id] ?? ALL_COLORS[DEFAULT_COLOR];

/** Color of a rival: their own, unless the player took it. They then get the default one. */
export const getRivalColor = (id, playerColor) => (id === playerColor ? DEFAULT_COLOR : id);

/** Side of the picture that is painted over the car (m). */
const LIVERY_SIZE = 4;

/** Solid colors have no metal in them. The names of the uniforms are those of shaders/carPaint.glsl. */
const FINISHES = {
  metallic: { metalness: 0.9, roughness: 0.3, flakeScale: 900, flakeAmount: 1 },
  solid: { metalness: 0.15, roughness: 0.42, flakeScale: 900, flakeAmount: 0.12 },
};

/** A livery with nothing on it. */
let blank = null;
function getBlank() {
  if (!blank) {
    blank = new DataTexture(new Uint8Array(4), 1, 1);
    blank.needsUpdate = true;
  }
  return blank;
}

/**
 * The paint of a car: a color with flakes of metal, and a layer of varnish over it that reflects the
 * forest. `livery` is { number, seed } for the decals of a driver, or null for a clean car.
 */
export function createPaint(colorId, livery = null, shape = 'hatchback') {
  const paint = new MeshPhysicalMaterial({
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    map: livery ? createDecals(getCarColor(colorId).hex, livery, shape) : getBlank(),
  });
  paint.userData.flakes = { flakeScale: { value: 0 }, flakeAmount: { value: 0 } };
  applyColor(paint, colorId);
  return extendMaterial(paint, {
    name: 'car-paint',
    uniforms: paint.userData.flakes,
    fragment: {
      functions: SHADER,
      parts: {
        // A usual picture multiplies the color: this one covers it.
        '#include <map_fragment>': /* glsl */ `
          vec4 decal = texture2D(map, vMapUv);
          vec2 paintPlace = vMapUv * ${LIVERY_SIZE.toFixed(1)};
          diffuseColor.rgb *= 1.0 + 0.1 * paintDepth(paintPlace);
          diffuseColor.rgb = mix(diffuseColor.rgb, decal.rgb, decal.a);`,
        '#include <metalnessmap_fragment>': 'float metalnessFactor = metalness * (1.0 - decal.a);',
        '#include <clearcoat_normal_fragment_maps>': /* glsl */ `
          // Any direction along the surface will do for the flakes.
          vec3 paintSide = normalize(cross(normal, vec3(0.31, 0.95, 0.07)));
          vec2 peel = varnishSlope(paintPlace) * 0.012 * (1.0 - smoothstep(3.0, 9.0, length(vViewPosition)));
          clearcoatNormal = normalize(clearcoatNormal + paintSide * peel.x + cross(normal, paintSide) * peel.y);
          // Seen from the side, there is less metal to see, and more of the pigment.
          float paintFacing = abs(dot(normal, normalize(vViewPosition)));
          diffuseColor.rgb *= mix(1.0, 0.62 + 0.38 * paintFacing, metalnessFactor);`,
        // The sky already lights the car as a lamp of the scene: here, it is only reflected.
        '#include <lights_fragment_maps>': ShaderChunk.lights_fragment_maps.replace(
          'irradiance += getIBLIrradiance( geometryNormal );',
          '',
        ),
        '#include <lights_fragment_end>': /* glsl */ `
          #include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
            reflectedLight.directSpecular += sunHere * (1.0 - decal.a) * sparkle(
              paintPlace, length(fwidth(paintPlace)), normal, paintSide, geometryViewDir,
              directionalLights[0].direction, diffuseColor.rgb);
          #endif`,
      },
    },
  });
}

/** Changes the color of a paint. */
export function applyColor(paint, colorId) {
  const { hex, metallic } = getCarColor(colorId);
  const { metalness, roughness, ...flakes } = FINISHES[metallic ? 'metallic' : 'solid'];
  paint.color.set(hex);
  Object.assign(paint, { metalness, roughness });
  for (const [name, value] of Object.entries(flakes)) paint.userData.flakes[name].value = value;
}

function createDecals(hex, livery, shape) {
  const draw = shape === 'formula' ? createFormulaLivery : createLivery;
  const texture = new CanvasTexture(draw(hex, livery));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
