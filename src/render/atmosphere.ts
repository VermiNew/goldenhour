/*
  The haze. three.js fog is one flat colour; real late-afternoon air glows warm
  towards the sun and stays cooler and bluer the other way. This replaces the
  fog chunk for all physically based materials, once, before anything compiles:
  looking at the low sun, the far forest melts into gold; looking away, it fades
  into a soft blue-grey.
*/
import * as THREE from 'three';

const f = (v: number) => v.toFixed(5);
const vec3 = (v: { x: number; y: number; z: number } | THREE.Color) =>
  'x' in v ? `vec3(${f(v.x)}, ${f(v.y)}, ${f(v.z)})` : `vec3(${f(v.r)}, ${f(v.g)}, ${f(v.b)})`;

export function installAtmosphere(sunDirection: THREE.Vector3, sunHazeColor: THREE.Color): void {
  const dir = sunDirection.clone().normalize();
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec3 hazeColor = fogColor;
  #if defined( STANDARD ) || defined( PHYSICAL )
    vec3 sunView = normalize( ( viewMatrix * vec4( ${vec3(dir)}, 0.0 ) ).xyz );
    float towardSun = max( dot( normalize( -vViewPosition ), sunView ), 0.0 );
    hazeColor = mix( fogColor * vec3( 0.86, 0.92, 1.04 ), ${vec3(sunHazeColor)}, pow( towardSun, 5.0 ) );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );
#endif
`;
}
