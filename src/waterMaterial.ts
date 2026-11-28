import * as THREE from 'three';
import { MAT } from './glyphs';
import { shared, SCENE_OUTPUTS, LIGHT_GLSL } from './sceneMaterial';

/**
 * Water surfaces (the courtyard basin and the river). They write MAT.water
 * into the scene buffer; the ASCII pass draws the planar reflection between
 * the ripples. Every water surface sits at the same level (shared.uBasin.y,
 * 0.06) so the one mirrored render serves them all.
 *
 * The extra channel tells the ASCII pass which ripple glyph to draw:
 *   1.0 / 0.75  ripple arcs, opening right / left
 *   0.5         a current streak (river)
 *   0.25        open water: show the reflection
 */
const vertex = /* glsl */ `
uniform float uMirror;
uniform float uMirrorY;
varying vec3 vW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vec4 drawn = w;
  if (uMirror > 0.5) drawn.y = 2.0 * uMirrorY - drawn.y;
  gl_Position = projectionMatrix * viewMatrix * drawn;
}
`;

const fragment = /* glsl */ `
${SCENE_OUTPUTS}
${LIGHT_GLSL}
uniform float uTime;
uniform vec3 uMoon;
uniform vec3 uPlayer;
uniform vec3 uBasin;
// River current speed. Zero for still water. A river mesh carries
// uv = (metres across from the centre line, metres downstream).
uniform float uFlow;
varying vec3 vW;
varying vec2 vUv;

float hash1(float x) { return fract(sin(x * 91.3) * 43758.5453); }

void main() {
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 view = normalize(cameraPosition - vW);
  vec3 r = reflect(-view, n);
  float glint = pow(max(dot(r, uMoon), 0.0), 24.0);

  vec3 irr = vec3(0.0);
  float ringLift;
  float warm = sceneLight(vW, n, irr, ringLift);
  float drain = sceneDrain(vW, ringLift);

  float ring = 0.0;
  float streak = 0.0;
  float side = 1.0;
  if (uFlow > 0.0) {
    // River: broken current streaks in lanes, drifting downstream.
    float across = vUv.x;
    float along = vUv.y;
    float lane = floor(across / 1.3);
    float inLane = step(0.55, fract(across / 1.3));
    streak = inLane * step(0.8, sin(along * 0.7 - uTime * uFlow + hash1(lane) * 6.28));
  } else {
    // Still basin: rings travelling out from the centre.
    float dc = distance(vW.xz, uBasin.xz);
    ring = step(0.88, sin(dc * 2.6 - uTime * 2.2));
    side = vW.x < uBasin.x ? 0.75 : 1.0;
  }
  // Wading or standing close: a quick wake around the hero.
  float dp = distance(vW.xz, uPlayer.xz);
  float wake = step(0.9, sin(dp * 4.0 - uTime * 6.0)) * smoothstep(5.0, 1.0, dp);
  if (wake > ring) {
    ring = wake;
    side = vW.x < uPlayer.x ? 0.75 : 1.0;
  }

  // Running water catches more sky than the still basin.
  float lum = (uFlow > 0.0 ? 0.14 : 0.06) + glint * 0.7 + warm * 0.35 + ring * 0.25 + streak * 0.35;
  float extra = ring > 0.5 ? side : (streak > 0.5 ? 0.5 : 0.25);

  float fog = smoothstep(140.0, 60.0, distance(vW, cameraPosition));
  lum *= mix(0.35, 1.0, fog);
  gBase = vec4(clamp(lum, 0.0, 1.0), ${MAT.water.toFixed(1)} / 255.0, extra, warm);
  gLight = vec4(irr, drain);
}
`;

/** flow: current speed for a river mesh (see uv above); 0 for still water. */
export function waterMaterial(flow = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uFlow: { value: flow } },
    vertexShader: vertex,
    fragmentShader: fragment,
    glslVersion: THREE.GLSL3,
    blending: THREE.NoBlending,
  });
}
