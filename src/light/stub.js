// Stand-in for Light with the same exports: fixed sun, plain sky, simple air. For testing other modules while src/light/ is being written.
import * as THREE from 'three';
import { FRAME_GLSL, frameUniforms } from '../core/frame.js';
export class Light {
  constructor() {
    const dir = new THREE.Vector3(0.55, 0.62, 0.56).normalize(); this.sun = { dir, color: new THREE.Color(16.5, 15.6, 14.2) }; this.shadowCasters = new Set();
    this.uniforms = { ...frameUniforms, uSunDir: { value: dir }, uSunColor: { value: this.sun.color }, uSeason: { value: new THREE.Vector4(0, 1, 0, 1) }, uSnowLine: { value: 3400 } };
  }
  async load() {} setTime() {} setWeather() {} update(frame) { if (frame.season) { this.uniforms.uSeason.value.set(frame.season.autumn, frame.season.green, frame.season.larchGold, frame.season.leaves); this.uniforms.uSnowLine.value = frame.season.snowLine; } }
  render(scene, camera, target) { this.renderer.setRenderTarget(target); this.renderer.setClearColor(0x86a9d6, 1); this.renderer.clear(); this.renderer.render(scene, camera); }
  setQuality() {} dispose() {}
}
export const LIGHT_GLSL = FRAME_GLSL + /* glsl */`
#ifndef LIGHT_GLSL
#define LIGHT_GLSL
uniform vec3 uSunDir, uSunColor; uniform vec4 uSeason; uniform float uSnowLine;
float sunVisible(vec3 world, vec3 normal, float blur) { return 1.0; }
float canopyShade(vec3 world) { return 0.0; }
vec3 skyLight(vec3 world, vec3 n, float skyVis) { return mix(vec3(0.55, 0.60, 0.50), vec3(2.0, 2.7, 3.9), 0.5 + 0.5 * n.y) * skyVis; }
vec3 air(vec3 c, vec3 world) { float d = distance(world, uCamera); vec3 t = exp(-d * vec3(1.6e-5, 2.4e-5, 4.2e-5)); return c * t + vec3(1.5, 2.2, 3.4) * (1.0 - t); }
float snow(vec3 world, vec3 n, float skyVis, out float depth) { float a = smoothstep(uSnowLine - 150.0, uSnowLine + 250.0, world.y + 200.0 * n.z) * smoothstep(0.45, 0.70, n.y); depth = a; return a; }
vec3 shade(vec3 albedo, vec3 world, vec3 n, vec3 v, float rough, float skyVis, float sunVis) { return albedo / 3.14159265 * (uSunColor * max(dot(n, uSunDir), 0.0) * sunVis + skyLight(world, n, skyVis)); }
#endif
`;
