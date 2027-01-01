/*
  The haze. three.js fog is one flat colour; real air glows warm towards the sun
  and stays cooler and bluer the other way. This replaces the fog chunk for all
  lit materials, once, before anything compiles.

  It reads the sun (or moon) from the scene's first directional light, which
  those materials already receive, so the glow follows the time of day with no
  extra uniforms: towards the low sun the far forest melts into gold, at night
  the haze is a faint moonlit blue.
*/
import * as THREE from 'three';

export function installAtmosphere(): void {
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec3 hazeColor = fogColor;
  #if ( defined( STANDARD ) || defined( PHYSICAL ) ) && NUM_DIR_LIGHTS > 0
    // directionalLights[0].direction points towards the light, in view space.
    vec3 sunView = normalize( directionalLights[ 0 ].direction );
    vec3 sunTint = directionalLights[ 0 ].color;
    float sunLum = max( dot( sunTint, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 );
    float fogLum = dot( fogColor, vec3( 0.2126, 0.7152, 0.0722 ) );
    // Warm glow: the fog's own brightness, in the light's colour, stronger the stronger the light.
    vec3 glow = sunTint / sunLum * fogLum * ( 1.0 + 0.9 * clamp( sunLum / 3.0, 0.0, 1.0 ) );
    float towardSun = max( dot( normalize( -vViewPosition ), sunView ), 0.0 );
    hazeColor = mix( fogColor * vec3( 0.86, 0.92, 1.04 ), glow, pow( towardSun, 5.0 ) * clamp( sunLum, 0.0, 1.0 ) );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );
#endif
`;
}
