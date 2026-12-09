import { Vector2, type Material } from 'three';
import { addShaderPatch } from '../../engine/shaderPatch';

/**
 * A light CRT look on the TV's screen material: the picture is fitted into the glass without
 * stretching (4:3 tape on whatever shape the screen mesh is; bars where they do not match), bowed
 * a little (barrel), darkened toward the corners, with soft scanlines that fade out where they
 * would alias. Nothing in it moves, so it costs no extra frames.
 *
 * It replaces three's map_fragment for this one material (shaderPatch.ts lets it sit beside the
 * hover rim) and keeps three's inline sRGB decode for video textures.
 */
export interface CrtUniforms {
  /** Picture size as a fraction of the screen, per axis (1 = fills it). */
  uCrtFit: { value: Vector2 };
  uCrtBarrel: { value: number };
  uCrtScan: { value: number };
  uCrtLines: { value: number };
  uCrtVignette: { value: number };
}

export const CRT = {
  /** Bow of the picture (0 flat). */
  barrel: 0.07,
  /** Scanline depth (0..1); the tape already carries its own interlace. */
  scan: 0.08,
  /** Scanlines across the picture height. */
  lines: 240,
  vignette: 0.55,
} as const;

/** Fit a picture of `pictureAspect` (w/h) inside a screen of `screenAspect` (contain). */
export function fitFor(screenAspect: number, pictureAspect: number): [number, number] {
  if (!(screenAspect > 0) || !(pictureAspect > 0)) return [1, 1];
  return screenAspect > pictureAspect ? [pictureAspect / screenAspect, 1] : [1, screenAspect / pictureAspect];
}

const MAP_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
  vec2 crtL = vMapUv - 0.5;
  float crtR2 = dot( crtL, crtL );
  crtL *= 1.0 + uCrtBarrel * crtR2;
  vec2 crtP = crtL / uCrtFit + 0.5;
  // two taps half a tape line apart: the tape's own interlace averages out instead of beating
  // against the screen's pixels (moire) when the TV is small in the view
  vec2 crtQ = clamp( crtP, 0.0, 1.0 );
  vec4 sampledDiffuseColor = 0.5 * ( texture2D( map, crtQ + vec2( 0.0, 0.5 / 480.0 ) ) + texture2D( map, crtQ - vec2( 0.0, 0.5 / 480.0 ) ) );
  #ifdef DECODE_VIDEO_TEXTURE
    sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
  #endif
  // outside the picture: the tube's black, with a soft edge
  vec2 crtE = smoothstep( vec2( 0.0 ), vec2( 0.012 ), crtP ) * smoothstep( vec2( 0.0 ), vec2( 0.012 ), 1.0 - crtP );
  float crtIn = crtE.x * crtE.y;
  // scanlines, faded out as they approach the pixel size (no moire from far away)
  float crtLine = crtP.y * uCrtLines;
  float crtAA = clamp( 1.0 - fwidth( crtLine ) * 3.0, 0.0, 1.0 );
  float crtScan = 1.0 - uCrtScan * crtAA * ( 0.5 + 0.5 * cos( crtLine * 6.2831853 ) );
  float crtVig = 1.0 - uCrtVignette * crtR2 * 1.6;
  sampledDiffuseColor.rgb *= crtIn * crtScan * clamp( crtVig, 0.0, 1.0 );
  diffuseColor *= sampledDiffuseColor;
#endif
`;

export function crtUniforms(fit: [number, number]): CrtUniforms {
  return {
    uCrtFit: { value: new Vector2(fit[0], fit[1]) },
    uCrtBarrel: { value: CRT.barrel },
    uCrtScan: { value: CRT.scan },
    uCrtLines: { value: CRT.lines },
    uCrtVignette: { value: CRT.vignette },
  };
}

export function patchCrt(material: Material, u: CrtUniforms): void {
  addShaderPatch(material, {
    key: 'crt',
    apply(shader) {
      if (!shader.fragmentShader.includes('#include <map_fragment>')) {
        console.warn('[room] tv crt: map_fragment anchor missing');
        return;
      }
      shader.uniforms.uCrtFit = u.uCrtFit;
      shader.uniforms.uCrtBarrel = u.uCrtBarrel;
      shader.uniforms.uCrtScan = u.uCrtScan;
      shader.uniforms.uCrtLines = u.uCrtLines;
      shader.uniforms.uCrtVignette = u.uCrtVignette;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec2 uCrtFit;\nuniform float uCrtBarrel;\nuniform float uCrtScan;\nuniform float uCrtLines;\nuniform float uCrtVignette;',
        )
        .replace('#include <map_fragment>', MAP_FRAGMENT);
    },
  });
}
