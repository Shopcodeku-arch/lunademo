/**
 * Shader GLSL monokrom bergaya Gargantua & helper deteksi WebGL bersama
 * untuk BlackHole3D (inline) dan BlackHoleExplorer (fullscreen interaktif).
 */

export const isSoftwareGlProbe = (): boolean => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
};

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// GLSL: Vertex umum untuk cakram akresi, cincin lensa & korona
// ---------------------------------------------------------------------------
export const DISK_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Cakram akresi ekuatorial dengan putaran Keplerian & efek Doppler
// ---------------------------------------------------------------------------
export const DISK_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uInner;
  uniform float uOuter;
  uniform float uOpacity;
  varying vec3 vLocalPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.06 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float r = length(vLocalPos.xy);
    float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
    if (t <= 0.0 || t >= 1.0) discard;

    float angle = atan(vLocalPos.y, vLocalPos.x);

    // Putaran Keplerian: makin dekat ke inti makin cepat
    float spin = uTime * (1.25 + (1.0 - t) * 2.35);
    float spiral = angle + spin - log(r + 0.25) * 4.1;

    float streakA = fbm(vec2(r * 5.2, sin(spiral * 3.0) * 1.65 + cos(spiral * 2.0) * 1.25));
    float streakB = fbm(vec2(r * 10.5 - uTime * 0.45, sin(spiral * 5.0) * 1.45));
    float bands = 0.48 + 0.52 * sin(r * 38.0 - uTime * 2.2 + streakA * 4.2);
    float plasma = mix(streakA, streakB, 0.46) * 0.72 + bands * 0.28;

    // Masker tepi halus di dekat horizon & memudar ke ujung jauh
    float innerEdge = smoothstep(0.0, 0.085, t);
    float outerFade = pow(1.0 - t, 1.8);

    // Efek Doppler: satu sisi sedikit lebih terang
    float doppler = 0.78 + 0.34 * cos(angle + 0.35);

    float coreBoost = exp(-t * 6.5) * 0.92;
    float intensity = (plasma * 0.78 + coreBoost) * innerEdge * outerFade * doppler;
    intensity *= 1.0 + uEnergy * 0.5;

    // Palet monokrom perak-putih tajam dengan kontras filamen gelap
    vec3 outerTint = vec3(0.42, 0.45, 0.54);
    vec3 midTint = vec3(0.76, 0.78, 0.86);
    vec3 hotTint = vec3(0.98, 0.98, 1.0);
    vec3 col = mix(hotTint, midTint, smoothstep(0.05, 0.44, t));
    col = mix(col, outerTint, smoothstep(0.44, 0.95, t) * 0.72);

    // Pijar putih-perak lembut saat berenergi
    col = mix(col, vec3(0.95, 0.96, 1.0), uEnergy * 0.22 * (1.0 - exp(-t * 4.5)));

    float alpha = clamp(intensity * 0.98 * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * intensity * 0.96 * uOpacity, alpha);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Cincin lengkung gravitasi (lensing atas & bawah seperti Gargantua)
// ---------------------------------------------------------------------------
export const LENS_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uInner;
  uniform float uOuter;
  varying vec3 vLocalPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float r = length(vLocalPos.xy);
    float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
    if (t <= 0.0 || t >= 1.0) discard;

    float angle = atan(vLocalPos.y, vLocalPos.x);

    // Puncak cahaya di sisi atas dan bawah bola hitam (efek lensa gravitasi)
    float arcProfile = pow(abs(sin(angle)), 0.72);
    float flow = noise(vec2(angle * 3.0 + uTime * 0.55, r * 14.0));
    float flowFine = noise(vec2(angle * 7.0 - uTime * 0.85, r * 26.0));
    float ribbons = 0.58 + 0.42 * sin(t * 18.0 + flow * 4.2 - uTime * 1.1);

    float innerGlow = smoothstep(0.0, 0.14, t);
    float outerFade = pow(1.0 - t, 1.9);

    // Asimetri tipis atas-bawah supaya tampak sinematik
    float topBoost = 0.82 + 0.34 * smoothstep(-0.3, 0.9, sin(angle));
    float intensity = (0.65 + 0.45 * mix(flow, flowFine, 0.5)) * ribbons * innerGlow * outerFade * (0.42 + 0.78 * arcProfile) * topBoost;
    intensity *= 1.0 + uEnergy * 0.7;

    vec3 col = mix(vec3(1.0, 1.0, 1.0), vec3(0.76, 0.78, 0.86), smoothstep(0.18, 0.85, t) * 0.5);
    float alpha = clamp(intensity * 1.32, 0.0, 1.0);
    gl_FragColor = vec4(col * intensity * 1.28, alpha);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Cincin foton tipis tepat di sekeliling horizon peristiwa
// ---------------------------------------------------------------------------
export const PHOTON_RING_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uInner;
  uniform float uOuter;
  varying vec3 vLocalPos;
  void main() {
    float r = length(vLocalPos.xy);
    float t = clamp((r - uInner) / max(uOuter - uInner, 0.0001), 0.0, 1.0);
    float angle = atan(vLocalPos.y, vLocalPos.x);
    float band = exp(-pow((t - 0.28) / 0.26, 2.0));
    float innerCut = smoothstep(0.0, 0.14, t);
    float outerFade = pow(1.0 - t, 1.6);
    float shimmer = 0.84 + 0.16 * sin(angle * 6.0 - uTime * 1.8) + 0.08 * cos(angle * 11.0 + uTime * 2.4);
    float glow = band * innerCut * outerFade * shimmer * (0.92 + uEnergy * 0.55);
    vec3 col = mix(vec3(1.0, 1.0, 1.0), vec3(0.84, 0.87, 0.95), smoothstep(0.25, 0.95, t));
    gl_FragColor = vec4(col * glow * 1.18, clamp(glow * 0.95, 0.0, 1.0));
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Halo atmosfer monokrom lembut di belakang lubang hitam
// ---------------------------------------------------------------------------
export const CORONA_FRAGMENT = /* glsl */ `
  uniform float uEnergy;
  varying vec2 vUv;
  void main() {
    float d = length((vUv - 0.5) * 2.0);
    if (d >= 1.0) discard;
    float glow = pow(max(0.0, 1.0 - d), 3.4) * (0.24 + uEnergy * 0.26);
    vec3 col = mix(vec3(0.94, 0.95, 1.0), vec3(0.32, 0.34, 0.44), smoothstep(0.2, 0.85, d));
    gl_FragColor = vec4(col * glow, glow);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Rim Fresnel halus di tepi bola horizon peristiwa agar tetap tampak 3D
// ---------------------------------------------------------------------------
export const HORIZON_RIM_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

export const HORIZON_RIM_FRAGMENT = /* glsl */ `
  uniform float uEnergy;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float ndv = max(dot(vNormal, vViewDir), 0.0);
    float fresnel = pow(1.0 - ndv, 4.8);
    vec3 rimCol = vec3(0.92, 0.94, 1.0) * fresnel * (0.45 + uEnergy * 0.45);
    gl_FragColor = vec4(rimCol, fresnel * 0.88);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Partikel debu & cahaya bintang yang mengorbit lalu tersedot ke dalam
// ---------------------------------------------------------------------------
export const PARTICLE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uPixelRatio;
  attribute float aPhase;
  attribute float aRadius;
  attribute float aSpeed;
  attribute float aHeight;
  attribute float aSize;
  varying float vAlpha;

  void main() {
    float pull = mod(uTime * (0.09 + uEnergy * 0.26) * aSpeed + aPhase, 1.0);
    float r = mix(aRadius, 0.88, pull * pull);
    float theta = aPhase * 6.2831853 + uTime * (0.5 + (1.4 / max(r, 0.8))) * aSpeed + pull * 2.8;

    vec3 pos = vec3(cos(theta) * r, aHeight * (1.0 - pull * 0.88), sin(theta) * r);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float fadeIn = smoothstep(0.0, 0.14, pull);
    float fadeOut = 1.0 - smoothstep(0.76, 1.0, pull);
    vAlpha = fadeIn * fadeOut * (0.52 + uEnergy * 0.45);
    gl_PointSize = clamp(aSize * uPixelRatio * (1.0 + uEnergy * 0.45) * (5.8 / max(-mvPos.z, 1.0)), 1.0, 9.0);
  }
`;

export const PARTICLE_FRAGMENT = /* glsl */ `
  uniform float uEnergy;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float soft = pow(max(0.0, 1.0 - d * 2.0), 2.1);
    vec3 col = mix(vec3(0.96, 0.97, 1.0), vec3(0.76, 0.78, 0.86), uEnergy * 0.35);
    gl_FragColor = vec4(col, soft * vAlpha);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Gugusan bintang 3D di kejauhan (untuk tampilan eksplorasi 360°)
// ---------------------------------------------------------------------------
export const STARFIELD_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSize;
  attribute float aPhase;
  varying float vAlpha;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float twinkle = 0.72 + 0.28 * sin(uTime * 1.4 + aPhase * 6.2831853);
    vAlpha = twinkle;
    gl_PointSize = clamp(aSize * uPixelRatio * (18.0 / max(-mvPos.z, 1.0)), 1.0, 4.2);
  }
`;

export const STARFIELD_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = pow(max(0.0, 1.0 - d * 2.0), 2.4);
    vec3 col = vec3(0.93, 0.95, 1.0);
    gl_FragColor = vec4(col, core * vAlpha * 0.82);
  }
`;
