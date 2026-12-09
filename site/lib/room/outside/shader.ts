/**
 * The night outside the window, drawn on the sky dome in one pass (city.ts patches it into the
 * dome's MeshBasicMaterial in place of its map). Everything is looked up by direction, not by the
 * dome's own uv:
 *
 *  - the sky (gradient, city glow, the cloud band from a CC0 photo, a dim moon, sparse stars),
 *  - the far city and the near rooftops: two equirectangular layers rendered from the window
 *    (scripts/city/), each looked up as if it stood `uDFar` / `uDNear` metres out, so walking
 *    round the room gives them their own parallax; during the fly-through (`uK` 0 -> 1) every
 *    layer eases onto the dome surface, which is what the hand-off fit (skyfit.ts) registers,
 *  - small live lights: windows switching, aviation beacons, cars on the riverside road and the
 *    bridge, a plane,
 *  - the glass, while the camera is inside: rain (drops that refract the city), a faint dirt
 *    haze, and the lit room and the desk lamp mirrored in the pane.
 *
 * Directions follow room-src's dome: az in degrees from straight out of the window (+z) toward +x,
 * el up from horizontal.
 */

export const MAX_WIN_FAR = 24;
export const MAX_WIN_NEAR = 16;
export const MAX_AVI = 16;
export const MAX_CARS = 8;

export const CITY_VERTEX_DECL = 'varying vec3 vCityW;';
export const CITY_VERTEX_BODY = 'vCityW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;';

export const CITY_FRAGMENT_DECL = /* glsl */ `
varying vec3 vCityW;
uniform sampler2D tCityFar;
uniform sampler2D tCityNear;
uniform sampler2D tCityCloud;
uniform vec4 uCityMap;      // az1 (left edge), az0 (right edge), el1 (top), el0 (bottom), degrees
uniform vec3 uCityC;        // where the layers were rendered from (the dome's centre), world
uniform float uCityK;       // 0 in the room .. 1 registered on the dome (the hand-off)
uniform vec2 uCityD;        // the far and near layers' stand-in distances, m
uniform float uCityTime;
uniform float uCityDrift;   // cloud drift, degrees of azimuth
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uCloudHi;
uniform vec3 uCloudLow;
uniform vec4 uCloudMap;     // u0, el at the band's bottom, el at its top, unused
uniform vec4 uMoon;         // az, el, angular radius, intensity
uniform float uGlowEl;
uniform vec4 uGlassRect;    // x0, x1, y0, y1 of the pane (world)
uniform float uGlassZ;
uniform vec3 uLampPos;
uniform float uLampOn;
uniform float uRain;        // 0..1
uniform float uGust;        // 0..1, a gust pushing the drops sideways
uniform float uMotion;      // 0 under reduced motion: nothing slides
uniform vec4 uWinFar[${MAX_WIN_FAR}];
uniform float uWinFarOff[${MAX_WIN_FAR}];
uniform vec4 uWinNear[${MAX_WIN_NEAR}];
uniform float uWinNearOff[${MAX_WIN_NEAR}];
uniform vec4 uAvi[${MAX_AVI}];          // az, el, layer (0 far, 1 near), intensity now
uniform vec4 uCarA[${MAX_CARS}];        // tail az, el, head az, el
uniform vec4 uCarB[${MAX_CARS}];        // rgb, intensity (0 = no car)
uniform vec4 uPlane;                    // az, el, white strobe, red beacon

float cH12( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}
vec2 cH22( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.xx + p3.yz ) * p3.zy );
}
float cNoise( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( cH12( i ), cH12( i + vec2( 1.0, 0.0 ) ), f.x ), mix( cH12( i + vec2( 0.0, 1.0 ) ), cH12( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
vec2 cAzEl( vec3 v ) {
	return vec2( degrees( atan( v.x, v.z ) ), degrees( asin( clamp( v.y, -1.0, 1.0 ) ) ) );
}
vec2 cUv( vec2 ae ) {
	return vec2( ( uCityMap.x - ae.x ) / ( uCityMap.x - uCityMap.y ), ( uCityMap.z - ae.y ) / ( uCityMap.z - uCityMap.w ) );
}
vec3 cDec( vec3 e ) {
	vec3 y = pow( e, vec3( 2.2 ) );
	return y / max( vec3( 1.0 ) - y, vec3( 0.03 ) );
}
// a point light seen at angular distance: a sharp core and a soft halo (degrees)
float cDot( vec2 ae, vec2 p, float r ) {
	vec2 dv = ( ae - p ) * vec2( cos( radians( p.y ) ), 1.0 );
	float x = dot( dv, dv );
	return exp( -x / ( r * r ) ) + 0.06 * exp( -sqrt( x ) / ( r * 4.0 ) );
}
float cSeg( vec2 ae, vec2 a, vec2 b, float r ) {
	float cs = cos( radians( a.y ) );
	vec2 p = ( ae - a ) * vec2( cs, 1.0 );
	vec2 ab = ( b - a ) * vec2( cs, 1.0 );
	float t = clamp( dot( p, ab ) / max( dot( ab, ab ), 1e-8 ), 0.0, 1.0 );
	vec2 q = p - ab * t;
	float x = dot( q, q );
	return ( 0.55 + 0.45 * t ) * ( exp( -x / ( r * r ) ) + 0.05 * exp( -sqrt( x ) / ( r * 4.0 ) ) );
}

vec3 cSky( vec2 ae, float lod, out float dens ) {
	float el = ae.y;
	float g = exp( -max( el, 0.0 ) / uGlowEl );
	vec3 c = mix( uZenith, uHorizon, g );
	// the cloud band: drifts in azimuth, seamless round the full circle
	float cv = ( uCloudMap.z - clamp( el, uCloudMap.y + 0.2, uCloudMap.z ) ) / ( uCloudMap.z - uCloudMap.y );
	vec3 cl = texture2D( tCityCloud, vec2( fract( ( uCityDrift - ae.x ) / 360.0 + uCloudMap.x ), cv ), lod ).rgb;
	dens = cl.r * smoothstep( -1.5, 1.5, el );
	vec2 dm = ( ae - uMoon.xy ) * vec2( cos( radians( uMoon.y ) ), 1.0 );
	float md = length( dm );
	// clouds: lit from below by the city (sodium, low down), cold and dim high up, silvered near the moon
	vec3 cc = mix( uCloudHi, uCloudLow, pow( g, 0.8 ) ) * ( 0.45 + 1.1 * cl.g );
	cc += vec3( 0.55, 0.6, 0.7 ) * uMoon.w * 0.045 * cl.g * exp( -md / 9.0 );
	c = mix( c, cc, dens );
	// sparse stars in the gaps, fewer toward the glow
	vec2 sp = ae * 2.6;
	vec2 sid = floor( sp );
	vec2 so = cH22( sid );
	float sh = cH12( sid + 17.3 );
	if ( sh < 0.04 ) {
		vec2 sd = ( fract( sp ) - 0.2 - 0.6 * so ) / 2.6 * vec2( cos( radians( el ) ), 1.0 );
		float tw = 0.75 + 0.25 * sin( uCityTime * ( 1.5 + 3.0 * sh * 14.0 ) + sh * 90.0 ) * uMotion;
		float s = exp( -dot( sd, sd ) / ( 0.022 * 0.022 ) ) * ( 0.02 + 0.3 * pow( cH12( sid + 3.1 ), 4.0 ) );
		c += vec3( 0.9, 0.95, 1.0 ) * s * tw * smoothstep( 3.0, 16.0, el ) * ( 1.0 - dens );
	}
	// the moon: a small, slightly warm disc with faint maria, a halo, dimmed behind cloud
	float r = md / uMoon.z;
	float disc = smoothstep( 1.0, 0.86, r );
	float mare = cNoise( dm / uMoon.z * 2.3 + 4.0 ) * 0.6 + cNoise( dm / uMoon.z * 5.0 ) * 0.4;
	vec3 moon = vec3( 1.0, 0.93, 0.8 ) * uMoon.w * ( 0.72 + 0.28 * smoothstep( 0.35, 0.7, mare ) ) * ( 0.8 + 0.2 * sqrt( max( 0.0, 1.0 - r * r ) ) );
	float through = 1.0 - 0.9 * dens;
	c = mix( c, moon, disc * through );
	c += vec3( 0.55, 0.58, 0.62 ) * uMoon.w * ( 0.012 * exp( -md / 2.2 ) + 0.02 * exp( -md / ( uMoon.z * 2.0 ) ) ) * ( 0.5 + 0.8 * dens );
	return c;
}

// rain on the pane, at glass point p (m): drops that sit, drops that run, and the thin film
// returns the refraction (degrees of az/el) in xy, the drop mask in z
vec3 cRain( vec2 p ) {
	vec3 o = vec3( 0.0 );
	// sitting drops: a jittered grid of ~1 cm cells, appearing and drying over time
	vec2 q = p * 85.0;
	for ( int l = 0; l < 2; l++ ) {
		vec2 qq = q * ( l == 0 ? 1.0 : 1.9 ) + float( l ) * 13.7;
		vec2 id = floor( qq );
		vec2 f = fract( qq ) - 0.5;
		float h = cH12( id );
		vec2 c = ( cH22( id + 3.3 ) - 0.5 ) * 0.55;
		float life = fract( h * 7.0 + uCityTime * 0.025 * ( 0.5 + h ) * uMotion );
		float on = step( h, uRain * 0.75 ) * smoothstep( 0.0, 0.08, life ) * smoothstep( 1.0, 0.75, life );
		float rad = 0.12 + 0.2 * fract( h * 13.0 );
		vec2 d = f - c;
		d.y *= 1.12;
		float m = smoothstep( rad, rad * 0.55, length( d ) ) * on;
		o.xy += -d / rad * m * 1.4;
		o.z = max( o.z, m );
	}
	// running drops: columns, each with a head that slides, wobbles and leaves a trail
	vec2 rp = vec2( p.x * 30.0 + uGust * 0.6 * sin( p.y * 7.0 ), p.y * 6.0 );
	float col = floor( rp.x );
	float hc = cH12( vec2( col, 5.1 ) );
	if ( hc < uRain * 0.9 ) {
		float sp = 0.18 + 0.5 * fract( hc * 31.0 ) + uGust * 0.5;
		float y = fract( rp.y * 0.25 + uCityTime * sp * 0.25 * uMotion + hc * 9.0 );
		float x = fract( rp.x ) - 0.5 - 0.18 * sin( rp.y * 3.1 + hc * 20.0 );
		float head = smoothstep( 0.13, 0.05, length( vec2( x * 1.0, ( y - 0.1 ) * 3.0 ) ) );
		float trail = smoothstep( 0.05, 0.0, abs( x ) ) * smoothstep( 0.1, 0.5, y ) * smoothstep( 1.0, 0.6, y );
		float beads = step( 0.6, cNoise( vec2( col, rp.y * 8.0 ) ) ) * trail;
		o.xy += vec2( -x * 6.0, -( y - 0.1 ) * 2.0 ) * head + vec2( -x * 4.0, 0.0 ) * beads;
		o.z = max( o.z, max( head, beads * 0.8 ) );
	}
	return o;
}
`;

export const CITY_FRAGMENT_BODY = /* glsl */ `
	vec3 cE = cameraPosition;
	vec3 cD = normalize( vCityW - cE );
	float cDome = length( vCityW - cE );
	vec3 cRel = cE - uCityC;
	// the pane: where this ray crosses it, if the camera is inside
	float cIn = 0.0;
	vec2 cGp = vec2( 0.0 );
	if ( cE.z < uGlassZ && cD.z > 1e-4 ) {
		cGp = cE.xy + cD.xy * ( ( uGlassZ - cE.z ) / cD.z );
		cIn = step( uGlassRect.x, cGp.x ) * step( cGp.x, uGlassRect.y ) * step( uGlassRect.z, cGp.y ) * step( cGp.y, uGlassRect.w );
	}
	vec3 cR = vec3( 0.0 );
	if ( cIn > 0.5 && uRain > 0.002 ) cR = cRain( cGp );
	float cLod = cIn * uRain * ( 1.0 - cR.z ) * 2.4;
	vec2 cOff = cR.xy * 0.55;
	vec2 aeS = cAzEl( normalize( cRel + mix( 1e5, cDome, uCityK ) * cD ) ) + cOff;
	vec2 aeF = cAzEl( normalize( cRel + mix( uCityD.x, cDome, uCityK ) * cD ) ) + cOff;
	vec2 aeN = cAzEl( normalize( cRel + mix( uCityD.y, cDome, uCityK ) * cD ) ) + cOff;
	float cDens;
	vec3 cCol = cSky( aeS, cLod, cDens );
	// the plane, behind the city
	if ( uPlane.z + uPlane.w > 0.0 ) {
		cCol += vec3( 1.0, 0.97, 0.92 ) * cDot( aeS, uPlane.xy, 0.03 ) * uPlane.z * 2.2;
		cCol += vec3( 1.0, 0.12, 0.05 ) * cDot( aeS, uPlane.xy + vec2( -0.05, 0.012 ), 0.028 ) * uPlane.w * 1.2;
		cCol += vec3( 1.0, 0.85, 0.7 ) * cDot( aeS, uPlane.xy, 0.05 ) * 0.25 * ( 1.0 - 0.7 * cDens );
	}
	// the far city
	vec2 uvF = cUv( aeF );
	vec4 tF = texture2D( tCityFar, uvF, cLod );
	vec3 cF = cDec( tF.rgb );
	for ( int i = 0; i < ${MAX_WIN_FAR}; i++ ) {
		vec4 r = uWinFar[i];
		if ( uWinFarOff[i] > 0.0 && uvF.x > r.x && uvF.x < r.z && uvF.y > r.y && uvF.y < r.w ) {
			float m = smoothstep( 0.02, 0.12, dot( cF, vec3( 0.3, 0.5, 0.2 ) ) );
			cF = mix( cF, cF * 0.04 + vec3( 0.0012, 0.0014, 0.002 ), uWinFarOff[i] * m );
		}
	}
	cCol = mix( cCol, cF, clamp( tF.a, 0.0, 1.0 ) * step( 0.0, uvF.y ) * step( uvF.y, 1.0 ) );
	for ( int i = 0; i < ${MAX_CARS}; i++ ) {
		if ( uCarB[i].w > 0.0 ) cCol += uCarB[i].rgb * uCarB[i].w * cSeg( aeF, uCarA[i].xy, uCarA[i].zw, 0.022 );
	}
	for ( int i = 0; i < ${MAX_AVI}; i++ ) {
		if ( uAvi[i].w > 0.0 && uAvi[i].z < 0.5 ) cCol += vec3( 1.0, 0.07, 0.03 ) * uAvi[i].w * cDot( aeF, uAvi[i].xy, 0.022 );
	}
	// the near rooftops
	vec2 uvN = cUv( aeN );
	vec4 tN = texture2D( tCityNear, uvN, cLod );
	vec3 cN = cDec( tN.rgb );
	for ( int i = 0; i < ${MAX_WIN_NEAR}; i++ ) {
		vec4 r = uWinNear[i];
		if ( uWinNearOff[i] > 0.0 && uvN.x > r.x && uvN.x < r.z && uvN.y > r.y && uvN.y < r.w ) {
			float m = smoothstep( 0.02, 0.12, dot( cN, vec3( 0.3, 0.5, 0.2 ) ) );
			cN = mix( cN, cN * 0.04 + vec3( 0.0015, 0.0016, 0.002 ), uWinNearOff[i] * m );
		}
	}
	cCol = mix( cCol, cN, clamp( tN.a, 0.0, 1.0 ) * step( 0.0, uvN.y ) * step( uvN.y, 1.0 ) * step( 0.0, uvN.x ) * step( uvN.x, 1.0 ) );
	for ( int i = 0; i < ${MAX_AVI}; i++ ) {
		if ( uAvi[i].w > 0.0 && uAvi[i].z > 0.5 ) cCol += vec3( 1.0, 0.07, 0.03 ) * uAvi[i].w * cDot( aeN, uAvi[i].xy, 0.06 );
	}
	// falling rain in the air: faint streaks against the lights
	if ( uRain > 0.002 ) {
		vec2 rs = vec2( aeS.x * 9.0 + aeS.y * 1.2, aeS.y * 0.35 + uCityTime * 2.2 * uMotion );
		float st = smoothstep( 0.82, 1.0, cNoise( rs * vec2( 1.0, 3.0 ) ) ) * smoothstep( 0.5, 1.0, cNoise( rs.yx * 0.7 ) );
		cCol = mix( cCol, uHorizon * 1.4, uRain * 0.18 ) + uHorizon * st * uRain * 1.4;
	}
	// the glass: the room mirrored in it, the lamp, the dirt, the drops catching the room's light
	if ( cIn > 0.5 ) {
		float cosT = abs( cD.z );
		float fr = 0.04 + 0.96 * pow( 1.0 - cosT, 5.0 );
		vec3 room = mix( vec3( 0.006, 0.006, 0.007 ), vec3( 0.032, 0.02, 0.011 ), uLampOn );
		vec3 lampM = vec3( uLampPos.xy, 2.0 * uGlassZ - uLampPos.z );
		float la = 1.0 - dot( cD, normalize( lampM - cE ) );
		vec3 lamp = vec3( 1.0, 0.62, 0.3 ) * uLampOn * ( 0.9 * exp( -la / 0.00012 ) + 0.06 * exp( -la / 0.0025 ) );
		float dirt = cNoise( cGp * vec2( 9.0, 6.0 ) ) * 0.6 + cNoise( cGp * vec2( 31.0, 24.0 ) ) * 0.4;
		dirt = smoothstep( 0.45, 0.95, dirt ) * 0.7 + 0.3 * smoothstep( 0.2, 0.0, cGp.y - uGlassRect.z );
		cCol = cCol * ( 1.0 - 0.06 * dirt ) + ( room * 1.4 + uHorizon * 0.35 ) * dirt * 0.25;
		cCol += ( room + lamp ) * fr / 0.04 * 0.05;
		cCol += vec3( 1.0, 0.7, 0.4 ) * uLampOn * cR.z * 0.02;
	}
	diffuseColor.rgb *= cCol;
`;
