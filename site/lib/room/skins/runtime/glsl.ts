/**
 * GLSL of the skin patch (materials.ts applies it). Everything is behind `uSkinOn`, a uniform, so a
 * patched material with no skin showing skips it all in one branch. Materials are only patched the
 * first time a skin is requested: a visit that never changes tape runs none of this.
 *
 * Two looks per material, slot 0 ("under": what the room showed) and slot 1 ("over": what the wave
 * brings); skM is the weight of slot 1 at this fragment.
 */

/** Wave distance, noise and mask: shared by surfaces, particles and glints. */
export const WAVE_GLSL = /* glsl */ `
uniform float uSkinOn;
uniform vec4 uSkinSrc;   // source xyz, climb
uniform vec4 uSkinWave;  // front, edge, noise amp, noise scale
uniform vec4 uSkinWave2; // noise phase, rim width, rings, ring spacing
uniform vec4 uSkinWave3; // rim intensity, ring intensity, refraction px, direction (+1 out, -1 in)
uniform vec4 uSkinWave4; // drop, band length, band shows new look, cross-fade mode
uniform float uSkinXfade;
float skHash( vec3 p ) {
  p = fract( p * vec3( 0.1031, 0.1137, 0.0927 ) );
  p += dot( p, p.yzx + 19.19 );
  return fract( ( p.x + p.y ) * p.z );
}
float skNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( skHash( i ), skHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ), mix( skHash( i + vec3( 0.0, 1.0, 0.0 ) ), skHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
    mix( mix( skHash( i + vec3( 0.0, 0.0, 1.0 ) ), skHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ), mix( skHash( i + vec3( 0.0, 1.0, 1.0 ) ), skHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ),
    f.z );
}
// two octaves: broad lobes (fingers of liquid) and a finer wobble
float skFbm( vec3 p ) {
  return skNoise( p ) * 0.68 + skNoise( p * 2.9 + vec3( 7.1, 3.3, 11.7 ) ) * 0.32;
}
float skDistance( vec3 p ) {
  vec3 d = p - uSkinSrc.xyz;
  return length( d.xz ) + ( d.y > 0.0 ? d.y * uSkinSrc.w : -d.y * uSkinWave4.x );
}
// signed distance past the front: < 0 covered by the new look
float skFrontX( vec3 p ) {
  float n = ( skFbm( p * uSkinWave.w + vec3( uSkinWave2.x, 0.37 * uSkinWave2.x, -0.61 * uSkinWave2.x ) ) - 0.5 ) * 2.0 * uSkinWave.z;
  return ( skDistance( p ) + n - uSkinWave.x ) * uSkinWave3.w;
}
float skCover( float x ) {
  float e = max( uSkinWave.y, 1e-4 );
  return 1.0 - smoothstep( -e, e, x );
}
// the new look's weight at a point (particles and glints: no band)
float skWaveMask( vec3 p ) {
  if ( uSkinWave4.w > 0.5 ) return uSkinXfade;
  return skCover( skFrontX( p ) );
}
`;

export const VERT_PARS = /* glsl */ `
varying vec3 vSkW;
varying vec3 vSkWN;
varying vec2 vSkUv;
`;

export const VERT_MAIN = /* glsl */ `
{
  vec4 skWp = modelMatrix * vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    skWp = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
  #endif
  vSkW = skWp.xyz;
  vSkWN = normalize( mat3( modelMatrix ) * normal );
  vSkUv = uv;
}
`;

/** Fragment declarations (after #include <common>). */
export const FRAG_PARS = /* glsl */ `
varying vec3 vSkW;
varying vec3 vSkWN;
varying vec2 vSkUv;
${WAVE_GLSL}
uniform vec3 uSkinRim;
uniform vec4 uSkinBand;     // desaturate, darken, gloss, tint amount
uniform vec3 uSkinBandTint;
uniform vec4 uSkinAmb[ 2 ];   // tint rgb, gain
uniform vec4 uSkinLamp[ 2 ];
uniform vec4 uSkinStGain;     // on0, off0, on1, off1
uniform vec4 uSkinEnv[ 2 ];
uniform vec4 uSkinGr0[ 2 ];   // exposure, saturation, contrast, keep lamp
uniform vec4 uSkinGrSh[ 2 ];
uniform vec4 uSkinGrHi[ 2 ];
uniform vec4 uSkinPoolP[ 8 ]; // xyz, flags (mode + 2 follow-wave + 4 slot)
uniform vec4 uSkinPoolR[ 8 ]; // radii, softness
uniform vec4 uSkinPoolC[ 8 ]; // rgb * intensity, weight
uniform float uSkinPoolN;
// per material
uniform vec4 uSkTint[ 2 ];
uniform vec4 uSkColor[ 2 ];
uniform vec4 uSkTex[ 2 ];    // 1/scale, amount, projection (0 world, 1 uv0), emissive
uniform vec4 uSkTexOpt[ 2 ]; // roughness in alpha, normal strength, has normal, -
uniform sampler2D uSkMap0;
uniform sampler2D uSkMap1;
uniform sampler2D uSkNrm0;
uniform sampler2D uSkNrm1;
uniform vec4 uSkRM[ 2 ];     // roughness, amount, metalness, amount
uniform vec4 uSkEm[ 2 ];
uniform vec4 uSkLight[ 2 ];
uniform vec4 uSkPres;        // present in slot 0, in slot 1, rim gain, -
uniform vec4 uSkRuleBox[ 4 ];
uniform vec4 uSkHideBox[ 4 ];
uniform vec4 uSkClamp[ 2 ];
const vec3 SK_LUM = vec3( 0.2126, 0.7152, 0.0722 );
float skM;
float skX;
float skRim;
float skBand;
float skW0;
float skW1;
float skLampShare;
vec4 skT0;
vec4 skT1;
float skInBox( vec4 mn, vec4 mx ) {
  if ( mn.w < 0.5 ) return 1.0;
  return ( all( greaterThan( vSkW, mn.xyz ) ) && all( lessThan( vSkW, mx.xyz ) ) ) ? 1.0 : 0.0;
}
vec4 skTri( sampler2D m, vec3 p, vec3 n, float s ) {
  vec3 w = pow( abs( n ), vec3( 4.0 ) );
  w /= max( w.x + w.y + w.z, 1e-5 );
  vec4 c = vec4( 0.0 );
  if ( w.x > 0.02 ) c += w.x * texture2D( m, p.zy * s );
  if ( w.y > 0.02 ) c += w.y * texture2D( m, p.xz * s );
  if ( w.z > 0.02 ) c += w.z * texture2D( m, p.xy * s );
  return c;
}
vec4 skSample( sampler2D m, vec4 tex ) {
  if ( tex.z > 0.5 ) return texture2D( m, vSkUv * tex.x );
  return skTri( m, vSkW, vSkWN, tex.x );
}
// world-space normal from a tangent-space map projected from three sides
vec3 skTriNormal( sampler2D m, float s, float k ) {
  vec3 n = normalize( vSkWN );
  vec3 w = pow( abs( n ), vec3( 4.0 ) );
  w /= max( w.x + w.y + w.z, 1e-5 );
  vec3 d = vec3( 0.0 );
  if ( w.x > 0.02 ) { vec2 t = texture2D( m, vSkW.zy * s ).xy * 2.0 - 1.0; d += w.x * vec3( 0.0, t.y, t.x ); }
  if ( w.y > 0.02 ) { vec2 t = texture2D( m, vSkW.xz * s ).xy * 2.0 - 1.0; d += w.y * vec3( t.x, 0.0, t.y ); }
  if ( w.z > 0.02 ) { vec2 t = texture2D( m, vSkW.xy * s ).xy * 2.0 - 1.0; d += w.z * vec3( t.x, t.y, 0.0 ); }
  return normalize( n + d * k );
}
vec3 skAlbedo( vec3 c, int k, vec4 t ) {
  float w = k == 0 ? skW0 : skW1;
  if ( w <= 0.0 ) return c;
  vec3 r = mix( c, uSkColor[ k ].rgb, uSkColor[ k ].a );
  if ( uSkTex[ k ].y > 0.0 ) r = mix( r, t.rgb, uSkTex[ k ].y );
  r *= mix( vec3( 1.0 ), uSkTint[ k ].rgb, uSkTint[ k ].a );
  return mix( c, r, w );
}
vec3 skGlobalLight( vec3 amb, vec3 lamp, float lmix, int k ) {
  vec3 l = amb * uSkinAmb[ k ].rgb * uSkinAmb[ k ].w + lamp * uSkinLamp[ k ].rgb * uSkinLamp[ k ].w;
  float g = k == 0 ? mix( uSkinStGain.x, uSkinStGain.y, lmix ) : mix( uSkinStGain.z, uSkinStGain.w, lmix );
  float w = k == 0 ? skW0 : skW1;
  return l * g * mix( vec3( 1.0 ), uSkLight[ k ].rgb * uSkLight[ k ].w, w );
}
// the baked light under the skin (called from the light-map decode, lightmap.ts)
vec3 roomSkinLight( vec3 a, vec3 b, vec3 lm, float lmix ) {
  if ( uSkinOn < 0.5 ) return lm;
  vec3 lamp = max( a - b, 0.0 ) * ( 1.0 - lmix );
  vec3 amb = max( lm - lamp, 0.0 );
  skLampShare = clamp( dot( lamp, SK_LUM ) / max( dot( lm, SK_LUM ), 1e-5 ), 0.0, 1.0 );
  vec3 r = mix( skGlobalLight( amb, lamp, lmix, 0 ), skGlobalLight( amb, lamp, lmix, 1 ), skM );
  for ( int i = 0; i < 8; i++ ) {
    if ( float( i ) >= uSkinPoolN ) break;
    vec4 P = uSkinPoolP[ i ];
    vec4 R = uSkinPoolR[ i ];
    vec4 C = uSkinPoolC[ i ];
    float f = 1.0 - smoothstep( R.w, 1.0, length( ( vSkW - P.xyz ) / R.xyz ) );
    f *= C.w;
    float flags = P.w;
    float slot = floor( flags / 4.0 );
    float follow = mod( floor( flags / 2.0 ), 2.0 );
    if ( follow > 0.5 ) f *= slot > 0.5 ? skM : 1.0 - skM;
    if ( f <= 0.0 ) continue;
    if ( mod( flags, 2.0 ) < 0.5 ) r += C.rgb * f;
    else r *= mix( vec3( 1.0 ), C.rgb, f );
  }
  return r;
}
vec3 skGrade( vec3 c, int k ) {
  vec4 g = uSkinGr0[ k ];
  c *= g.x;
  float l = dot( c, SK_LUM );
  float sat = mix( g.y, 1.0, g.w * skLampShare );
  c = max( mix( vec3( l ), c, sat ), 0.0 );
  if ( g.z != 1.0 ) c = 0.18 * pow( c / 0.18 + 1e-6, vec3( g.z ) );
  l = dot( c, SK_LUM );
  float sh = 1.0 - smoothstep( 0.0, 0.3, l );
  float hi = smoothstep( 0.4, 2.0, l );
  c *= mix( vec3( 1.0 ), uSkinGrSh[ k ].rgb, uSkinGrSh[ k ].a * sh );
  c = mix( c, c * uSkinGrHi[ k ].rgb, uSkinGrHi[ k ].a * hi );
  return c;
}
`;

/** Start of main (after #include <clipping_planes_fragment>): wave, looks' reach, presence. */
export const FRAG_START = /* glsl */ `
skM = 0.0; skX = 1.0; skRim = 0.0; skBand = 0.0; skW0 = 0.0; skW1 = 0.0; skLampShare = 0.0;
skT0 = vec4( 1.0 ); skT1 = vec4( 1.0 );
if ( uSkinOn > 0.5 ) {
  vec3 skP = vSkW;
  if ( uSkClamp[ 0 ].w > 0.5 ) skP = clamp( skP, uSkClamp[ 0 ].xyz, uSkClamp[ 1 ].xyz );
  skX = skFrontX( skP );
  float lead = skCover( skX );
  float lag = skCover( skX + uSkinWave4.y );
  skBand = max( lead - lag, 0.0 );
  skM = mix( lag, lead, uSkinWave4.z );
  float rw = max( uSkinWave2.y, 1e-4 );
  skRim = exp( -( skX * skX ) / ( rw * rw ) ) * uSkinWave3.x;
  float rings = 0.0;
  for ( int i = 1; i <= 4; i++ ) {
    if ( float( i ) > uSkinWave2.z ) break;
    float o = skX + float( i ) * uSkinWave2.w;
    rings += exp( -( o * o ) / ( rw * rw * 2.25 ) ) * pow( 0.55, float( i ) );
  }
  skRim = ( skRim + rings * uSkinWave3.y ) * uSkPres.z;
  if ( uSkinWave4.w > 0.5 ) { skM = uSkinXfade; skRim = 0.0; skBand = 0.0; }
  skW0 = skInBox( uSkRuleBox[ 0 ], uSkRuleBox[ 1 ] );
  skW1 = skInBox( uSkRuleBox[ 2 ], uSkRuleBox[ 3 ] );
  float p0 = uSkPres.x;
  float p1 = uSkPres.y;
  if ( uSkHideBox[ 0 ].w > 0.5 && skInBox( uSkHideBox[ 0 ], uSkHideBox[ 1 ] ) > 0.5 ) p0 = 0.0;
  if ( uSkHideBox[ 2 ].w > 0.5 && skInBox( uSkHideBox[ 2 ], uSkHideBox[ 3 ] ) > 0.5 ) p1 = 0.0;
  if ( mix( p0, p1, step( 0.5, skM ) ) < 0.5 ) discard;
  if ( uSkTex[ 0 ].y > 0.0 && skM < 0.999 ) skT0 = skSample( uSkMap0, uSkTex[ 0 ] );
  if ( uSkTex[ 1 ].y > 0.0 && skM > 0.001 ) skT1 = skSample( uSkMap1, uSkTex[ 1 ] );
}
`;

/** After #include <color_fragment>: albedo, refraction under the rim, the band's darkening. */
export const FRAG_ALBEDO = /* glsl */ `
if ( uSkinOn > 0.5 ) {
  #if defined( STANDARD ) && defined( USE_MAP )
    // refraction: the surface's own texture bent across the rim (lens profile: derivative of the rim's gaussian)
    vec2 skG = vec2( dFdx( skX ), dFdy( skX ) );
    vec2 skDx = dFdx( vMapUv );
    vec2 skDy = dFdy( vMapUv );
  #endif
  vec3 skBase = diffuseColor.rgb;
  diffuseColor.rgb = mix( skAlbedo( skBase, 0, skT0 ), skAlbedo( skBase, 1, skT1 ), skM );
  #if defined( STANDARD ) && defined( USE_MAP )
    if ( skRim > 0.02 && uSkinWave3.z > 0.0 ) {
      float rw = max( uSkinWave2.y, 1e-4 );
      vec2 dir = skG / max( length( skG ), 1e-6 );
      float lens = -( skX / rw ) * exp( 0.5 - ( skX * skX ) / ( rw * rw ) );
      vec2 duv = ( skDx * dir.x + skDy * dir.y ) * uSkinWave3.z * lens;
      vec3 bent = texture2D( map, vMapUv + duv ).rgb;
      diffuseColor.rgb *= clamp( bent / max( sampledDiffuseColor.rgb, vec3( 0.03 ) ), vec3( 0.4 ), vec3( 2.5 ) );
    }
  #endif
  diffuseColor.rgb *= 1.0 - skBand * uSkinBand.y;
}
`;

/** After #include <metalnessmap_fragment> (standard materials). */
export const FRAG_ROUGH = /* glsl */ `
if ( uSkinOn > 0.5 ) {
  float r0 = mix( roughnessFactor, uSkRM[ 0 ].x, uSkRM[ 0 ].y * skW0 );
  float r1 = mix( roughnessFactor, uSkRM[ 1 ].x, uSkRM[ 1 ].y * skW1 );
  if ( uSkTexOpt[ 0 ].x > 0.5 ) r0 = mix( r0, skT0.a, uSkTex[ 0 ].y * skW0 );
  if ( uSkTexOpt[ 1 ].x > 0.5 ) r1 = mix( r1, skT1.a, uSkTex[ 1 ].y * skW1 );
  roughnessFactor = mix( r0, r1, skM );
  roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.25, skBand * uSkinBand.z );
  float m0 = mix( metalnessFactor, uSkRM[ 0 ].z, uSkRM[ 0 ].w * skW0 );
  float m1 = mix( metalnessFactor, uSkRM[ 1 ].z, uSkRM[ 1 ].w * skW1 );
  metalnessFactor = mix( m0, m1, skM );
}
`;

/** After #include <normal_fragment_maps> (standard materials). */
export const FRAG_NORMAL = /* glsl */ `
if ( uSkinOn > 0.5 ) {
  float k0 = uSkTexOpt[ 0 ].z > 0.5 && skM < 0.999 ? uSkTexOpt[ 0 ].y * skW0 * ( 1.0 - skM ) : 0.0;
  float k1 = uSkTexOpt[ 1 ].z > 0.5 && skM > 0.001 ? uSkTexOpt[ 1 ].y * skW1 * skM : 0.0;
  if ( k0 > 0.0 ) normal = normalize( mix( normal, ( viewMatrix * vec4( skTriNormal( uSkNrm0, uSkTex[ 0 ].x, 1.0 ), 0.0 ) ).xyz, k0 ) );
  if ( k1 > 0.0 ) normal = normalize( mix( normal, ( viewMatrix * vec4( skTriNormal( uSkNrm1, uSkTex[ 1 ].x, 1.0 ), 0.0 ) ).xyz, k1 ) );
}
`;

/** After #include <lights_fragment_end> (lit materials): reflections' tint. */
export const FRAG_ENV = /* glsl */ `
if ( uSkinOn > 0.5 ) {
  reflectedLight.indirectSpecular *= mix( uSkinEnv[ 0 ].rgb * uSkinEnv[ 0 ].w, uSkinEnv[ 1 ].rgb * uSkinEnv[ 1 ].w, skM );
}
`;

/** Before #include <opaque_fragment>: emission, the surface grade, the band, the rim. */
export const FRAG_END = /* glsl */ `
if ( uSkinOn > 0.5 ) {
  vec3 e0 = ( uSkEm[ 0 ].rgb + skT0.rgb * uSkTex[ 0 ].w * uSkTex[ 0 ].y ) * skW0;
  vec3 e1 = ( uSkEm[ 1 ].rgb + skT1.rgb * uSkTex[ 1 ].w * uSkTex[ 1 ].y ) * skW1;
  outgoingLight += mix( e0, e1, skM );
  outgoingLight = mix( skGrade( outgoingLight, 0 ), skGrade( outgoingLight, 1 ), skM );
  if ( skBand > 0.0 ) {
    float bl = dot( outgoingLight, SK_LUM );
    outgoingLight = mix( outgoingLight, vec3( bl ), skBand * uSkinBand.x );
    outgoingLight *= mix( vec3( 1.0 ), uSkinBandTint, skBand * uSkinBand.w );
  }
  // the meniscus and its echoes: lit surfaces catch it, and a little of its own colour
  outgoingLight = outgoingLight * ( 1.0 + skRim * 0.55 ) + uSkinRim * skRim * 0.05;
  #ifdef SK_OVERLAY
    outgoingLight = mix( outgoingLight, skOvColor, skOvA );
    diffuseColor.a = mix( diffuseColor.a, 1.0, skOvA );
  #endif
}
`;

/** Overlay layer (rain on the window): declarations. */
export const OVERLAY_PARS = /* glsl */ `
uniform sampler2D uSkOv0;
uniform sampler2D uSkOv1;
uniform vec4 uSkOvOn;   // on 0, on 1, refract 0, refract 1
uniform vec4 uSkOvK;    // strength 0, strength 1
uniform vec4 uSkOvO;    // origin
uniform vec4 uSkOvU;    // u axis, 1 / width
uniform vec4 uSkOvV;    // v axis, 1 / height
uniform sampler2D uSkSky;
uniform vec4 uSkSkyN;   // sky plane normal, d
uniform vec4 uSkSkyU;   // world -> sky uv (affine)
uniform vec4 uSkSkyV;
uniform float uSkSkyStr;
vec3 skOvColor;
float skOvA;
vec4 skOvLayer( vec4 t, float refract, float k ) {
  if ( refract < 0.5 ) return t; // straight alpha from the canvas
  vec3 V = normalize( vSkW - cameraPosition );
  vec3 Vr = normalize( V + ( uSkOvU.xyz * ( t.r - 0.5 ) + uSkOvV.xyz * ( t.g - 0.5 ) ) * 2.0 * k );
  float den = dot( uSkSkyN.xyz, Vr );
  vec3 c = vec3( 0.0 );
  if ( abs( den ) > 1e-4 ) {
    float h = ( uSkSkyN.w - dot( uSkSkyN.xyz, vSkW ) ) / den;
    vec3 P = vSkW + Vr * max( h, 0.0 );
    vec2 suv = vec2( dot( uSkSkyU.xyz, P ) + uSkSkyU.w, dot( uSkSkyV.xyz, P ) + uSkSkyV.w );
    c = texture2D( uSkSky, clamp( suv, 0.0, 1.0 ) ).rgb * uSkSkyStr;
  }
  return vec4( c * ( 0.5 + t.b ), t.a );
}
`;

export const OVERLAY_START = /* glsl */ `
skOvColor = vec3( 0.0 ); skOvA = 0.0;
if ( uSkinOn > 0.5 ) {
  vec3 rel = vSkW - uSkOvO.xyz;
  vec2 ouv = vec2( dot( rel, uSkOvU.xyz ) * uSkOvU.w, dot( rel, uSkOvV.xyz ) * uSkOvV.w );
  vec4 o0 = uSkOvOn.x > 0.5 && skM < 0.999 ? skOvLayer( texture2D( uSkOv0, ouv ), uSkOvOn.z, uSkOvK.x ) : vec4( 0.0 );
  vec4 o1 = uSkOvOn.y > 0.5 && skM > 0.001 ? skOvLayer( texture2D( uSkOv1, ouv ), uSkOvOn.w, uSkOvK.y ) : vec4( 0.0 );
  // premultiplied, so a layer with nothing drawn does not darken the other while they cross
  vec4 o = mix( vec4( o0.rgb * o0.a, o0.a ), vec4( o1.rgb * o1.a, o1.a ), skM );
  skOvA = clamp( o.a, 0.0, 1.0 );
  skOvColor = o.rgb / max( o.a, 1e-4 );
}
`;

/** Screens: the skin's picture in place of the screen's own (the TV's CRT warp still applies). */
export const SCREEN_PARS = /* glsl */ `
uniform sampler2D uSkScr;
uniform float uSkScrOn;
vec4 skScreenSample( sampler2D m, vec2 uv ) {
  if ( uSkScrOn > 0.5 ) {
    vec4 c = texture2D( uSkScr, uv );
    #ifdef DECODE_VIDEO_TEXTURE
      // the video path decodes after sampling; the skin's canvas is decoded already
      c = sRGBTransferOETF( c );
    #endif
    return c;
  }
  return texture2D( m, uv );
}
`;
