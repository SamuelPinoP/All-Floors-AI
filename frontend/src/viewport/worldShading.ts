import * as THREE from "three";
import { BOUNCE_GLSL } from "./bounce/shaders";
import { installWorldLook } from "./worldLook";

/** How strongly the sun brightens the haze in front of it. Shared by the sky and the fog. */
export const HAZE_SUN = 0.07;
/** Metres of height over which the haze thins to about a third. */
export const HAZE_HEIGHT = 260;
/** Share of the haze that never thins, so far peaks fade too. */
export const AIR = 0.2;

let installed = false;

/**
 * Marks the spotlight that carries the weather among those of the street lamps. Its picture is the map
 * of the clouds' shadows (clouds.ts), and its colour says how much snow, red, and water, green, lie
 * on the land (weather.ts).
 */
export const CLOUD_MARK = 99;
/** Marks the spotlight whose picture is the light that bounces around the viewer (bounce/bounce.ts). */
export const BOUNCE_MARK = 199;

const isWeather = (light: string) => `abs( ${light}.decay - ${CLOUD_MARK.toFixed(1)} ) < 1.0`;
const isLamps = (light: string) => `${light}.decay < ${(CLOUD_MARK / 2).toFixed(1)}`;

const mapLights = (code: string) => `
#if ( NUM_SPOT_LIGHT_MAPS > 0 ) && defined( RE_Direct )
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_SPOT_LIGHT_MAPS; i ++ ) {
    ${code}
  }
  #pragma unroll_loop_end
#endif`;

/** Clouds take a share of the sunlight where their shadow falls. */
const CLOUD_SHADE = mapLights(`if ( ${isWeather("spotLights[ i ]")} )
      sunShade *= 1.0 - vSpotLightCoord[ i ].z * ( 1.0 - texture2D( spotLightMap[ i ], vSpotLightCoord[ i ].xy ).r );`);

/**
 * Snow and rain on everything the weather reaches. Snow gathers on what faces up, first in patches,
 * and water darkens rough surfaces and makes them shine. Materials that do this in their own way
 * define OWN_WEATHER, or OWN_WET when only the water is theirs.
 */
const COAT = `
#if defined( STANDARD ) && defined( USE_FOG ) && ( NUM_SPOT_LIGHTS > 0 ) && ! defined( OWN_WEATHER )
  {
    vec2 lying = vec2( 0.0 );
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
      if ( ${isWeather("spotLights[ i ]")} ) lying = spotLights[ i ].color.rg;
    }
    #pragma unroll_loop_end
    #ifdef USE_SKINNING
      lying *= vec2( 0.35, 0.5 );
    #endif
    if ( lying.x + lying.y > 0.004 ) {
      // Mostly the shape's own direction: snow evens out the small relief of bark and brick.
      vec3 coatUp = transpose( mat3( viewMatrix ) ) * normalize( mix( nonPerturbedNormal, geometryNormal, 0.2 ) ), coatAt = cameraPosition + vFogRay;
      #ifndef OWN_WET
        material.diffuseContribution *= mix( 1.0, 0.60, lying.y * ( 0.45 + 0.55 * max( coatUp.y, 0.0 ) ) * smoothstep( 0.25, 0.65, material.roughness ) );
        #ifdef LEAF_THROUGH
          // A crown of leaves that all mirrored the sky would look frosted.
          float wetShine = 0.7;
        #else
          float wetShine = 0.34;
        #endif
        material.roughness = mix( material.roughness, min( material.roughness, wetShine ), lying.y * smoothstep( 0.15, 0.95, coatUp.y ) );
      #endif
      #ifdef LEAF_THROUGH
        // Leaves shed some of it, and it lies on them in clumps.
        lying *= vec2( LEAF_THROUGH < 0.5 ? 0.58 : 0.72, 0.45 );
        float drift = ( sin( coatAt.x * 3.1 + coatAt.y * 4.7 ) * sin( coatAt.z * 3.7 - coatAt.y * 2.9 ) + sin( coatAt.x * 9.7 - coatAt.y * 13.1 ) * sin( coatAt.z * 11.3 + coatAt.y * 7.9 ) * 0.6 ) * 1.6;
      #else
      float drift = sin( coatAt.x * 1.7 + sin( coatAt.z * 2.3 ) * 1.3 ) * sin( coatAt.z * 1.9 + sin( coatAt.x * 1.1 ) * 1.7 ) * 0.5 + sin( coatAt.x * 6.1 + coatAt.y * 5.3 ) * sin( coatAt.z * 5.7 ) * 0.22;
      #endif
      float white = smoothstep( 1.1 - lying.x * 1.1, 1.45 - lying.x * 1.1, coatUp.y * 0.92 + drift * 0.22 );
      #ifdef SNOW_WORN
        // Wheels and feet have been here.
        white *= 1.0 - SNOW_WORN;
      #endif
      material.diffuseContribution = mix( material.diffuseContribution, vec3( 0.89, 0.88, 0.89 ), white * 0.96 );
      material.roughness = mix( material.roughness, 0.82, white );
      // What a surface mirrors was looked up for the roughness it had without them.
      material.dfg = textureLod( dfgLUT, vec2( material.roughness, dotNVms ), 0.0 ).rg;
    }
  }
#endif`;

/**
 * What the lamp map holds (streets/lampLight.ts): its left half the colour of the lamps' light on
 * the ground, its right half where that light comes from, as metres east and south and a height.
 * Walls keep it out of the rooms, which define INDOORS.
 */
const LAMPS = `#ifndef INDOORS
${mapLights(`if ( ${isLamps("spotLights[ i ]")} ) {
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
  }`)}
#endif`;

/**
 * How much of the sun reaches a place past the edge of a shadow: three by three shadow pixels, each
 * blended with its neighbours. three.js's own soft edge is a few scattered looks, which leave grain.
 */
const SOFT_SHADOW = `
#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )
float sunReaches( sampler2DShadow depths, vec2 size, float bias, vec4 coord ) {
  vec3 place = coord.xyz / coord.w + vec3( 0.0, 0.0, bias );
  if ( any( lessThan( place.xy, vec2( 0.0 ) ) ) || any( greaterThan( place, vec3( 1.0 ) ) ) ) return 1.0;
  // The graphics card blends four pixels in one look, so four looks are enough for all nine.
  vec2 cell = place.xy * size + 0.5, part = fract( cell ), middle = floor( cell ) - 0.5;
  vec2 low = ( middle - ( 1.0 - part ) / ( 2.0 - part ) ) / size, high = ( middle + ( 1.0 + 2.0 * part ) / ( 1.0 + part ) ) / size;
  vec2 lowShare = 2.0 - part, highShare = 1.0 + part;
  return ( texture( depths, vec3( low, place.z ) ) * lowShare.x * lowShare.y
    + texture( depths, vec3( high.x, low.y, place.z ) ) * highShare.x * lowShare.y
    + texture( depths, vec3( low.x, high.y, place.z ) ) * lowShare.x * highShare.y
    + texture( depths, vec3( high, place.z ) ) * highShare.x * highShare.y ) / 9.0;
}
#endif`;

/** Close to the viewer, what bounces around takes the place of the sky's even light, and reflections fade where little light comes. */
const BOUNCE = `
#if defined( STANDARD ) && defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse ) && ( NUM_SPOT_LIGHT_MAPS > 0 )
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_SPOT_LIGHT_MAPS; i ++ ) {
    if ( spotLights[ i ].decay > ${((CLOUD_MARK + BOUNCE_MARK) / 2).toFixed(1)} && spotLights[ i ].color.r > 0.5 ) {
      vec3 bounceUp = transpose( mat3( viewMatrix ) ) * geometryNormal, bouncePlace = abs( vSpotLightCoord[ i ].xyz - 0.5 );
      if ( max( bouncePlace.x, max( bouncePlace.y, bouncePlace.z ) ) < 0.5 ) {
        vec4 bounced = bounceAt( spotLightMap[ i ], vSpotLightCoord[ i ].xyz, bounceUp );
        // Never quite dark: what the box is too coarse to see lets some light in too.
        vec3 bounceLight = max( bounced.rgb * spotLights[ i ].color.g * PI, irradiance * 0.22 ), skyShare = vec3( 0.2126, 0.7152, 0.0722 );
        #ifdef RE_IndirectSpecular
          radiance *= mix( 1.0, clamp( dot( bounceLight, skyShare ) / max( dot( irradiance, skyShare ), 0.0001 ), 0.12, 1.1 ), bounced.a * 0.8 );
        #endif
        // An eye gets used to shade, and a camera doesn't: keep a share of the even light.
        irradiance = mix( irradiance, bounceLight, bounced.a * 0.88 );
      }
    }
  }
  #pragma unroll_loop_end
#endif`;

/**
 * The sun from behind: whatever is thin at its edge lets some of it through there, and glows when somebody looks towards
 * the sun past it. Goes after the lights of a standard material. `tint` is what the light becomes on its way.
 */
export const sunThrough = (tint: string, much: number) => `
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  {
    float thinEdge = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 2.5 ), towardsSun = pow( saturate( dot( - geometryViewDir, directionalLights[ 0 ].direction ) ), 3.0 );
    reflectedLight.directDiffuse += directionalLights[ 0 ].color * sunShade * material.diffuseContribution * ${tint} * RECIPROCAL_PI * ${much.toFixed(2)} * thinEdge * towardsSun;
  }
#endif`;

/**
 * Teach every built-in material the world's haze and its layered sun shadows.
 *
 * Haze is thickest near the ground and glows towards the sun, and it ends in the same colour
 * as the sky's horizon. The sun is several directional lights that share one direction: the
 * first gives the light, and each brings a shadow map for a wider area. The sharpest map that
 * covers a point wins, so shadows are crisp near the camera and still reach the far hills.
 * The world's street lamps are one more light: a spotlight whose picture is a map of them all.
 * The clouds' shadows and the light that bounces around the viewer travel the same way.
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
  chunks.lights_pars_begin += `
#if defined( STANDARD ) && defined( USE_ENVMAP ) && ( NUM_SPOT_LIGHT_MAPS > 0 )
${BOUNCE_GLSL}
#endif`;
  chunks.shadowmap_pars_fragment += SOFT_SHADOW;
  chunks.lights_fragment_maps += BOUNCE;
  const lights = chunks.lights_fragment_begin;
  const start = lights.indexOf("#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )");
  const end = lights.indexOf("#if ( NUM_RECT_AREA_LIGHTS > 0 )");
  if (start < 0 || end < start) throw new Error("three.js changed its directional light shader; update worldShading.ts.");
  chunks.lights_fragment_begin = `${lights.slice(0, start)}
${COAT}
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  float sunShade = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  float sunLeft = 1.0;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    {
      vec4 shadowAt = vDirectionalShadowCoord[ i ];
      #ifdef SHADOW_STEP
        // What is drawn on a card stands out of it.
        shadowAt.xyz += SHADOW_STEP[ i ] * SHADOW_OUT;
      #endif
      vec3 place = abs( shadowAt.xyz / shadowAt.w - 0.5 ) * 2.0;
      float inside = ( 1.0 - smoothstep( 0.84, 0.98, max( place.x, place.y ) ) ) * step( place.z, 1.0 );
      if ( receiveShadow && sunLeft > 0.001 && inside > 0.0 ) {
        sunShade -= sunLeft * inside * ( 1.0 - sunReaches( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowBias, shadowAt ) )
          * directionalLightShadows[ i ].shadowIntensity;
        sunLeft *= 1.0 - inside;
      }
    }
  }
  #pragma unroll_loop_end
  #endif
  #ifdef LEAF_THROUGH
    // A leaf can say which way it faces and how near the outside of its crown it is.
    #ifndef LEAF_SIDE
      #define LEAF_SIDE geometryNormal
      #define LEAF_OPEN 0.0
    #endif
    // Some light finds its way through the other leaves of a crown, which a shadow map knows nothing of.
    sunShade = max( sunShade, 0.01 );
    float leafShade = max( sunShade, 0.26 * LEAF_OPEN ) / sunShade;
  #endif
${CLOUD_SHADE}
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  #ifdef SUN_LEFT
    // What a plant knows about the shade of its neighbours, which are too fine for a shadow map.
    sunShade *= SUN_LEFT;
  #endif
  directLight.color *= sunShade;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #ifdef LEAF_THROUGH
    // Sun on a leaf's other side shines through it, yellower than what a leaf throws back, and most when looking into the sun.
    reflectedLight.directDiffuse += directLight.color * material.diffuseContribution * vec3( 1.30, 1.16, 0.52 ) * RECIPROCAL_PI * float( LEAF_THROUGH )
      * ( 0.75 * saturate( - dot( LEAF_SIDE, directLight.direction ) ) + leafShade * 0.95 * pow( saturate( dot( -geometryViewDir, directLight.direction ) * 0.5 + 0.5 ), 3.0 ) );
  #endif
#endif
${LAMPS}

${lights.slice(end)}`;
  installWorldLook(chunks);
}
