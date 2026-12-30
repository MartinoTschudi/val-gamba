// The coordinate frame of the whole model, and the few GLSL helpers every module that draws in the world needs.
import * as THREE from 'three';

export const E0 = 2740800, N0 = 1129300;                 // LV95 of the world origin; y is metres above sea level
export const HALF = 131072, ROOT_LEVEL = -5, LEAF_LEVEL = 6;
export const LAT = 46.300, LON = 9.266;
export const VALLEY = { x0: -1700, z0: -2600, x1: 1700, z1: 2500 };
export const CORE = { x0: -2560, z0: -3072, x1: 2560, z1: 3072 };
export const nodeSize = level => 128 * 2 ** (LEAF_LEVEL - level);
export const toLV95 = (x, z) => [E0 + x, N0 - z];
export const fromLV95 = (e, n) => [e - E0, N0 - n];

export const CURVE_RADIUS = 7.4e6;                       // m, the earth's radius enlarged for refraction
export const FRAME_GLSL = /* glsl */`
#ifndef FRAME_GLSL
#define FRAME_GLSL
uniform vec3 uCamera;            // world position of the camera
// Far land sinks below the horizon. Apply to every world position before the view matrix.
vec3 curve(vec3 p) { vec2 d = p.xz - uCamera.xz; return vec3(p.x, p.y - dot(d, d) * ${(0.5 / CURVE_RADIUS).toExponential(6)}, p.z); }
#endif
`;
export const frameUniforms = { uCamera: { value: new THREE.Vector3() } };   // one object, shared by all materials
