// What things are made of. Every texture is generated here: a noise tile that gives any material grain
// and bumps, needle and leaf cards for the trees, and the colour grade of the whole picture.
import * as THREE from 'three';

export const LIGHTWEIGHT = !!window.SWI; // the phone app: fewer extras

// ---- colour grade: filmic curve, washed-out colours, cold shadows
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    vec3 c = ACESFilmicToneMapping( color );
    float l = dot( c, vec3( 0.3, 0.59, 0.11 ) );
    c = mix( vec3( l ), c, 0.8 );
    c *= mix( vec3( 0.86, 0.97, 1.08 ), vec3( 1.03, 1.0, 0.95 ), smoothstep( 0.0, 0.6, l ) );
    return clamp( mix( c, c * c * ( 3.0 - 2.0 * c ), 0.3 ), 0.0, 1.0 );
  }`);

// a light that doesn't reach a pixel costs it nothing
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,');

function rng(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- the noise tile. r: broad blotches, g: fine grain, b: medium
const N = 256;
function noiseLayer(cells, octaves, seed) {
  const out = new Float32Array(N * N);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.55) {
    const r = rng(seed + o * 31), g = Float32Array.from({ length: cells * cells }, r);
    total += amp;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / N) * cells, v = (y / N) * cells, i = Math.floor(u), j = Math.floor(v);
      let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const i1 = (i + 1) % cells, j1 = (j + 1) % cells;
      out[y * N + x] += amp * ((g[j * cells + i] * (1 - a) + g[j * cells + i1] * a) * (1 - b) + (g[j1 * cells + i] * (1 - a) + g[j1 * cells + i1] * a) * b);
    }
  }
  return out.map((v) => v / total);
}
const layers = [noiseLayer(4, 5, 11), noiseLayer(48, 2, 77), noiseLayer(14, 3, 5)];
const data = new Uint8Array(N * N * 4);
for (let i = 0; i < N * N; i++) {
  for (let k = 0; k < 3; k++) data[i * 4 + k] = Math.max(0, Math.min(255, ((layers[k][i] - 0.5) * 1.7 + 0.5) * 255));
  data[i * 4 + 3] = 255;
}
export const NOISE = new THREE.DataTexture(data, N, N);
NOISE.wrapS = NOISE.wrapT = THREE.RepeatWrapping;
NOISE.magFilter = THREE.LinearFilter;
NOISE.minFilter = THREE.LinearMipmapLinearFilter;
NOISE.generateMipmaps = true;
NOISE.anisotropy = 4;
NOISE.needsUpdate = true;

// Gives a lit material grain and relief without needing texture coordinates.
//   scale: tiles per metre along x, y, z (stretch one to get fibres), tint / bump: how strong
//   world: pattern fixed to the world instead of the object, dirt: bare earth showing through,
//   logs: height of the floor, for walls of stacked logs
export function surface(material, { scale = [0.5, 0.5, 0.5], tint = 0.5, bump = 0.02, world = false, dirt = 0, logs = null } = {}) {
  const u = { dTex: { value: NOISE }, dScale: { value: new THREE.Vector3(...scale) }, dTint: { value: tint }, dBump: { value: bump }, dDirt: { value: dirt }, dLogs: { value: logs ?? 0 } };
  material.defines = { ...material.defines };
  if (world || logs !== null) material.defines.D_WORLD = 1;
  if (dirt) material.defines.D_DIRT = 1;
  if (logs !== null) material.defines.D_LOGS = 1;
  if (!LIGHTWEIGHT) material.defines.D_BUMP = 1;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDP; varying vec3 vDN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 dPos = vec4( position, 1.0 ); vDN = normal;
      #ifdef USE_INSTANCING
        dPos = instanceMatrix * dPos; vDN = mat3( instanceMatrix ) * vDN;
      #endif
      #ifdef D_WORLD
        dPos = modelMatrix * dPos; vDN = mat3( modelMatrix ) * vDN;
      #endif
      vDP = dPos.xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vDP; varying vec3 vDN;
      uniform sampler2D dTex; uniform vec3 dScale; uniform float dTint, dBump, dDirt, dLogs;
      float dH;
      vec3 dSample( vec3 p, vec3 w ) { return texture2D( dTex, p.zy ).rgb * w.x + texture2D( dTex, p.xz ).rgb * w.y + texture2D( dTex, p.xy ).rgb * w.z; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 dW = abs( normalize( vDN ) ); dW = dW * dW * dW * dW; dW /= dW.x + dW.y + dW.z;
      vec3 dA = dSample( vDP * dScale, dW ), dB = dSample( vDP * dScale * 4.7 + 0.37, dW );
      #ifdef D_DIRT
        float dBare = smoothstep( 0.56, 0.7, texture2D( dTex, vDP.xz * 0.021 ).r * 0.75 + dA.b * 0.25 ) * dDirt * step( 1.9, vDP.y );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.047, 0.036, 0.024 ), dBare );
      #endif
      diffuseColor.rgb *= max( 0.12, 1.0 + dTint * ( ( dA.r - 0.5 ) * 1.5 + ( dB.b - 0.5 ) * 0.9 + ( dB.g - 0.5 ) * 0.7 ) );
      dH = dBump * ( dA.b + dB.b * 0.45 + dB.g * 0.2 );
      #ifdef D_LOGS
        float dL = abs( fract( ( vDP.y - dLogs ) / 0.52 ) * 2.0 - 1.0 ) * ( 1.0 - dW.y );
        float dR = sqrt( max( 0.0, 1.0 - dL * dL ) );
        diffuseColor.rgb *= mix( 0.22, 1.0, smoothstep( 0.0, 0.55, dR ) );
        dH += dR * 0.13;
      #endif`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef D_BUMP
      {
        vec3 dX = dFdx( - vViewPosition ), dY = dFdy( - vViewPosition );
        vec3 r1 = cross( dY, normal ), r2 = cross( normal, dX );
        float det = dot( dX, r1 );
        float fade = 1.0 / ( 1.0 + length( vViewPosition ) * 0.12 );
        normal = normalize( abs( det ) * normal - sign( det ) * fade * ( dFdx( dH ) * r1 + dFdy( dH ) * r2 ) );
      }
      #endif`);
  };
  return material;
}

// ---- foliage cards
function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const shade = (r, g, b, k) => `rgb(${(r * k) | 0},${(g * k) | 0},${(b * k) | 0})`;
// a fir bough seen from above, stem at the bottom
export const needleTexture = () => canvas(256, 256, (x) => {
  const r = rng(3);
  x.lineCap = 'round';
  const twig = (x0, y0, a, len, w) => {
    const x1 = x0 + Math.sin(a) * len, y1 = y0 - Math.cos(a) * len;
    x.strokeStyle = shade(62, 48, 34, 0.8); x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
    for (let d = 0.05; d < 1; d += 3.2 / len) for (const s of [-1, 1]) {
      const b = a + s * (0.75 + r() * 0.35), l = (13 + r() * 9) * (1.1 - d * 0.5), px = x0 + (x1 - x0) * d, py = y0 + (y1 - y0) * d;
      x.strokeStyle = shade(76, 98, 64, 0.65 + r() * 0.8); x.lineWidth = 2.1;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.sin(b) * l, py - Math.cos(b) * l); x.stroke();
    }
  };
  twig(128, 254, 0, 236, 6);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) twig(128, 226 - i * 23, s * (0.95 - i * 0.05), (108 - i * 9.5) * (0.85 + r() * 0.25), 3.5);
});
// a ragged clump of leaves
export const leafTexture = () => canvas(256, 256, (x) => {
  const r = rng(9);
  for (let i = 0; i < 8; i++) { const a = r() * 6.28; x.strokeStyle = 'rgb(48,38,28)'; x.lineWidth = 3; x.beginPath(); x.moveTo(128, 128); x.lineTo(128 + Math.cos(a) * 100, 128 + Math.sin(a) * 100); x.stroke(); }
  for (let i = 0; i < 820; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 112, k = 0.45 + r() * 0.85;
    x.save(); x.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); x.rotate(r() * 6.28);
    x.fillStyle = r() < 0.08 ? shade(112, 92, 54, k) : shade(92, 106, 58, k);
    x.beginPath(); x.ellipse(0, 0, 2.7, 6.2, 0, 0, 6.28); x.fill(); x.restore();
  }
});

export const wind = { value: 0 };
// leaves are lit the same from both sides, and stir in the wind
export function foliage(map, color = 0xffffff, sway = 0.05) {
  const m = new THREE.MeshLambertMaterial({ map, color, vertexColors: true, alphaTest: map ? 0.35 : 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.wT = wind; sh.uniforms.wS = { value: sway };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float wT, wS;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float wP = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.9;
        transformed.xz += vec2( sin( wT * 1.3 + wP + position.y ), cos( wT * 1.1 + wP + position.x * 2.0 ) ) * wS * clamp( position.y, 0.0, 1.0 ) * 0.7;
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( normalize( vNormal )' + (map ? '' : ' + normalize( vViewPosition ) * 0.8') + ' );'); // thin blades: they catch a light held by whoever looks
  };
  return m;
}
