import * as THREE from "three";

/** Below this, hair is thin enough to see through. */
export const SOLID = 0.6;

/**
 * Hair shines in bands across its strands, not in spots, and lets light from behind through.
 * `flow` says which way the strands run on the picture: twice the angle, as a cosine and a sine.
 */
const STRANDS = /* glsl */ `
uniform sampler2D hairFlow;
vec3 hairAlong;
float hairSure, hairGrain, hairTip;

/** The strand's own direction in view space, from the way the picture lies on the surface. */
void combHair( const in vec3 position, const in vec3 normal, const in vec2 at ) {
  vec2 twice = texture2D( hairFlow, at ).rg * 2.0 - 1.0;
  hairSure = smoothstep( 0.1, 0.5, length( twice ) );
  float turn = 0.5 * atan( twice.y, twice.x );
  vec2 way = vec2( cos( turn ), sin( turn ) ), a = dFdx( at ), b = dFdy( at );
  float area = a.x * b.y - a.y * b.x;
  vec3 along = ( dFdx( position ) * ( way.x * b.y - way.y * b.x ) + dFdy( position ) * ( way.y * a.x - way.x * a.y ) ) * sign( area );
  along -= normal * dot( along, normal );
  along /= max( 1e-9, length( along ) );
  // From root to tip, so that locks whose pictures lie the other way up shine in the same places. What hangs down
  // takes the way down itself, which has no steps between one triangle and the next.
  vec3 down = - ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  down -= normal * dot( down, normal );
  float steep = length( down );
  down /= max( 1e-4, steep );
  float same = dot( along, down );
  hairTip = clamp( same * 4.0, -1.0, 1.0 );
  vec3 strand = mix( along, down * sign( same ), smoothstep( 0.75, 0.95, abs( same ) ) * smoothstep( 0.2, 0.5, steep ) );
  hairAlong = strand / max( 1e-4, length( strand ) );
}

float hairBand( const in vec3 along, const in vec3 between, const in float sharp ) {
  float line = dot( along, between );
  return pow( clamp( 1.0 - line * line, 1e-4, 1.0 ), sharp * 0.5 );
}

void RE_Direct_Hair( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float facing = dot( geometryNormal, directLight.direction ), wrapped = saturate( ( facing + 0.3 ) / 1.3 );
  vec3 between = normalize( directLight.direction + geometryViewDir );
  float shift = ( hairGrain - 0.5 ) * 0.34, lit = smoothstep( -0.15, 0.45, facing ) * hairSure;
  float outer = hairBand( normalize( hairAlong + geometryNormal * ( shift - 0.07 ) * hairTip + 1e-5 ), between, 170.0 );
  float inner = hairBand( normalize( hairAlong + geometryNormal * ( shift + 0.13 ) * hairTip + 1e-5 ), between, 26.0 );
  float through = pow( saturate( - dot( geometryViewDir, directLight.direction ) ), 5.0 ) * 0.35;
  reflectedLight.directDiffuse += directLight.color * ( wrapped + through ) * BRDF_Lambert( material.diffuseContribution );
  reflectedLight.directSpecular += directLight.color * lit * RECIPROCAL_PI * ( vec3( 0.16 ) * outer * ( 0.15 + 1.6 * hairGrain * hairGrain ) + ( sqrt( material.diffuseContribution ) * 0.42 + 0.01 ) * inner * ( 0.35 + hairGrain ) );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Hair
`;

/** Hair that hangs straight down on its picture. */
export const HANGING = new THREE.DataTexture(Uint8Array.from([0, 127, 127, 255]), 1, 1);
HANGING.needsUpdate = true;

export function strands(material: THREE.MeshStandardMaterial, flow: THREE.Texture) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.hairFlow = { value: flow };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>${STRANDS}`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
        hairGrain = saturate( texture2D( map, vMapUv ).g * 1.35 - 0.2 );
        combHair( - vViewPosition, normal, vMapUv );
        material.specularColor *= 0.45;
        material.specularColorBlended *= 0.45;
`);
  };
  material.customProgramCacheKey = () => "strands";
}

/** What the thin ends of a material's hair are drawn with. Not on the material itself, which exports write out with all it holds. */
export const ENDS = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();

/** The thin ends of the hair, drawn softly over whatever is behind them once the thick of it is there. */
export function thinEnds(material: THREE.MeshStandardMaterial, clear = 1): THREE.MeshStandardMaterial {
  const ends = material.clone();
  ends.onBeforeCompile = material.onBeforeCompile;
  ends.customProgramCacheKey = material.customProgramCacheKey;
  ends.name = `${material.name} ends`;
  ends.alphaToCoverage = false;
  ends.alphaTest = 0.03;
  ends.transparent = true;
  ends.opacity = clear;
  ends.depthWrite = false;
  // What is solid is already drawn at the same depth.
  ends.depthFunc = THREE.LessDepth;
  return ends;
}
