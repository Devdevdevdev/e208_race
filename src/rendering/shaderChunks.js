import { ShaderChunk, ShaderLib } from 'three';
import { AIR, AIR_SHADER } from '@/rendering/air.js';
import SOFT_SHADOWS from '@/shaders/softShadows.glsl';

/** Side of the area that each shadow map covers (m), from the closest one. */
export const CASCADES = [18, 54, 130, 300];
/** Pixels of each map, and how deep it is (m). */
export const SHADOW_PIXELS = [1280, 1536, 1536, 1024];
export const SHADOW_DEPTH = 640;

const number = (value) => value.toFixed(1);

/** The shadow of the sun at the current pixel: from 0 (in the shade) to 1. */
const SUN_SHADOW = /* glsl */ `
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS == ${CASCADES.length}
    #define SHADOW_DEPTH ${number(SHADOW_DEPTH)}
    ${SOFT_SHADOWS}
    float getSunShadow() {
      float dots = shadowNoise(gl_FragCoord.xy + 17.0);
      ${CASCADES.map(
        (size, i) => `
      if (isOnMap(vDirectionalShadowCoord[${i}].xyz, dots)) return ${i < 2 ? 'softShadow' : 'farShadow'}(
        directionalShadowMap[${i}], vDirectionalShadowCoord[${i}].xyz, ${number(size)},
        directionalLightShadows[${i}].shadowBias, directionalLightShadows[${i}].shadowRadius);`,
      ).join('')}
      return 1.0;
    }
    #define HAS_SUN_SHADOW
  #endif
`;

/** Only the first light is the sun. The others are there for their shadow maps. */
const SUN_LIGHT = /* glsl */ `
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  getDirectionalLightInfo(directionalLights[0], directLight);
  #ifdef HAS_SUN_SHADOW
    if (receiveShadow) directLight.color *= getSunShadow();
  #endif
  vec3 sunHere = directLight.color;
  RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
#endif

`;

const FOG = {
  fog_pars_vertex: /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vAirRay;
    #endif
  `,
  // From the camera to the point, in the directions of the world.
  fog_vertex: /* glsl */ `
    #ifdef USE_FOG
      vAirRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
    #endif
  `,
  fog_pars_fragment: /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vAirRay;
      ${AIR_SHADER}
    #endif
  `,
  fog_fragment: /* glsl */ `
    #ifdef USE_FOG
      gl_FragColor.rgb *= tunnelLight(vAirRay + cameraPosition);
      float airLength = length(vAirRay);
      vec3 airDirection = vAirRay / airLength;
      float airShare = 1.0 - exp(-airAmount(cameraPosition.y, airDirection, airLength));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, airColor(airDirection), airShare);
    #endif
  `,
};

/** Replaces a part of a text, which has to be there: a new version of Three.js may change it. */
export function replacePart(text, start, end, replacement) {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`This version of Three.js has no "${start}"`);
  return text.slice(0, from) + replacement + text.slice(to);
}

let isDone = false;
/**
 * Changes how the materials of Three.js are lit: soft shadows from several maps, and air whose color
 * depends on the direction. Call once, before anything is drawn.
 */
export function installShaderChunks() {
  if (isDone) return;
  isDone = true;
  Object.assign(ShaderChunk, FOG);
  ShaderChunk.shadowmap_pars_fragment += SUN_SHADOW;
  ShaderChunk.lights_fragment_begin = replacePart(
    ShaderChunk.lights_fragment_begin,
    '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )',
    '#if ( NUM_RECT_AREA_LIGHTS > 0 )',
    SUN_LIGHT,
  );
  // Every material gets the same list of numbers, and not a copy of it.
  for (const { uniforms } of Object.values(ShaderLib)) if (uniforms.fogColor) uniforms.air = AIR;
}
