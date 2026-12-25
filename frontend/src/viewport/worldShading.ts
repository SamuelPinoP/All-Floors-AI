import * as THREE from "three";

/** How strongly the sun brightens the haze in front of it. Shared by the sky and the fog. */
export const HAZE_SUN = 0.07;
/** Metres of height over which the haze thins to about a third. */
const HAZE_HEIGHT = 260;
/** Share of the haze that never thins, so far peaks fade too. */
const AIR = 0.2;

let installed = false;

/** Marks the spotlight that carries the clouds' shadows (clouds.ts) among those that carry maps. */
export const CLOUD_MARK = 99;

const mapLights = (code: string) => `
#if ( NUM_SPOT_LIGHT_MAPS > 0 ) && defined( RE_Direct )
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_SPOT_LIGHT_MAPS; i ++ ) {
    ${code}
  }
  #pragma unroll_loop_end
#endif`;

/** Clouds take a share of the sunlight where their shadow falls. */
const CLOUD_SHADE = mapLights(`if ( spotLights[ i ].decay > ${(CLOUD_MARK / 2).toFixed(1)} )
      sunShade *= 1.0 - vSpotLightCoord[ i ].z * ( 1.0 - texture2D( spotLightMap[ i ], vSpotLightCoord[ i ].xy ).r );`);

/**
 * What the lamp map holds (streets/lampLight.ts): its left half the colour of the lamps' light on
 * the ground, its right half where that light comes from, as metres east and south and a height.
 */
const LAMPS = mapLights(`if ( spotLights[ i ].decay < ${(CLOUD_MARK / 2).toFixed(1)} ) {
    vec2 lampAt = clamp( vSpotLightCoord[ i ].xy, 0.002, 0.998 ) * vec2( 0.5, 1.0 );
    vec4 lampGlow = texture2D( spotLightMap[ i ], lampAt );
    if ( lampGlow.a > 0.001 ) {
      vec3 lampFrom = texture2D( spotLightMap[ i ], lampAt + vec2( 0.5, 0.0 ) ).xyz;
      float lampUp = lampFrom.y - vSpotLightCoord[ i ].z;
      directLight.color = spotLights[ i ].color * lampGlow.rgb * smoothstep( -0.4, 0.8, lampUp );
      directLight.direction = normalize( mat3( viewMatrix ) * vec3( lampFrom.x, max( lampUp, 0.2 ), lampFrom.z ) );
      directLight.visible = true;
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
  }`);

/**
 * Teach every built-in material the world's haze and its layered sun shadows.
 *
 * Haze is thickest near the ground and glows towards the sun, and it ends in the same colour
 * as the sky's horizon. The sun is several directional lights that share one direction: the
 * first gives the light, and each brings a shadow map for a wider area. The sharpest map that
 * covers a point wins, so shadows are crisp near the camera and still reach the far hills.
 * The world's street lamps are one more light: a spotlight whose picture is a map of them all.
 * The clouds' shadows travel the same way.
 */
export function installWorldShading() {
  if (installed) return;
  installed = true;
  const chunks = THREE.ShaderChunk as Record<string, string>;
  chunks.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec3 vFogRay;
#endif`;
  chunks.fog_vertex = `
#ifdef USE_FOG
  vFogRay = transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif`;
  chunks.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFogRay;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  vec3 worldHaze(vec3 colour, vec3 sunDirection, vec3 sunLight) {
    float run = max(length(vFogRay), 0.001);
    vec3 look = vFogRay / run;
    #ifdef FOG_EXP2
      float rise = look.y * run / ${HAZE_HEIGHT.toFixed(1)};
      float share = abs(rise) < 0.001 ? 1.0 : (1.0 - exp(-rise)) / rise;
      float amount = 1.0 - exp(-fogDensity * exp(-max(cameraPosition.y, -40.0) / ${HAZE_HEIGHT.toFixed(1)}) * run * share - fogDensity * ${AIR.toFixed(2)} * run);
    #else
      float amount = smoothstep(fogNear, fogFar, run);
    #endif
    vec3 haze = fogColor + sunLight * pow(max(dot(look, sunDirection), 0.0), 4.0) * ${HAZE_SUN.toFixed(3)};
    return mix(colour, haze, amount);
  }
#endif`;
  chunks.fog_fragment = `
#ifdef USE_FOG
  #if defined( STANDARD ) && ( NUM_DIR_LIGHTS > 0 )
    gl_FragColor.rgb = worldHaze(gl_FragColor.rgb, transpose(mat3(viewMatrix)) * directionalLights[ 0 ].direction, directionalLights[ 0 ].color);
  #else
    gl_FragColor.rgb = worldHaze(gl_FragColor.rgb, vec3(0.0, 1.0, 0.0), vec3(0.0));
  #endif
#endif`;
  const lights = chunks.lights_fragment_begin;
  const start = lights.indexOf("#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )");
  const end = lights.indexOf("#if ( NUM_RECT_AREA_LIGHTS > 0 )");
  if (start < 0 || end < start) throw new Error("three.js changed its directional light shader; update worldShading.ts.");
  chunks.lights_fragment_begin = `${lights.slice(0, start)}
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  float sunShade = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  float sunLeft = 1.0;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    {
      vec3 place = abs( vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w - 0.5 ) * 2.0;
      float inside = ( 1.0 - smoothstep( 0.84, 0.98, max( place.x, place.y ) ) ) * step( place.z, 1.0 );
      if ( receiveShadow && sunLeft > 0.001 && inside > 0.0 ) {
        sunShade -= sunLeft * inside * ( 1.0 - getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize,
          directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias,
          directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ] ) );
        sunLeft *= 1.0 - inside;
      }
    }
  }
  #pragma unroll_loop_end
  #endif
${CLOUD_SHADE}
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  directLight.color *= sunShade;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #ifdef LEAF_THROUGH
    // Sun behind a leaf shines through it.
    reflectedLight.directDiffuse += directLight.color * material.diffuseColor * RECIPROCAL_PI * float( LEAF_THROUGH )
      * pow( saturate( dot( -geometryViewDir, directLight.direction ) * 0.5 + 0.5 ), 3.0 );
  #endif
#endif
${LAMPS}

${lights.slice(end)}`;
}
