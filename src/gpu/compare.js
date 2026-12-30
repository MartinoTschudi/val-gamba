// Shadow maps: the graphics chip compares depths itself and smooths the answer. Where it cannot, the shaders do it.
// Safari in the iOS 27 simulator answers every comparison with "in shade" (December 2026), so on phones and tablets a tiny picture asks first.
import * as THREE from 'three'; import { SMALL } from '../core/small.js';
function works() {
  const c = document.createElement('canvas'); c.width = c.height = 2; const gl = c.getContext('webgl2'); if (!gl) return true;
  try {
    const make = (k, s) => { const o = gl.createShader(k); gl.shaderSource(o, '#version 300 es\nprecision highp float; precision highp sampler2DShadow;\n' + s); gl.compileShader(o); return o; }, p = gl.createProgram();
    gl.attachShader(p, make(gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }')); gl.attachShader(p, make(gl.FRAGMENT_SHADER, 'uniform sampler2DShadow t; out vec4 o; void main() { o = vec4(textureLod(t, vec3(0.5, 0.5, 0.3), 0.0), textureLod(t, vec3(0.5, 0.5, 0.7), 0.0), 0.0, 1.0); }')); gl.linkProgram(p); gl.useProgram(p);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, 2, 2); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2, 2, gl.DEPTH_COMPONENT, gl.FLOAT, new Float32Array(4).fill(0.5));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const o = new Uint8Array(4); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, o); return o[0] > 200 && o[1] < 50;
  } finally { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
export const COMPARES = !SMALL || typeof document === 'undefined' || works();
// uniform highp SHADOWMAP map;   shadowTap(map, vec3(place, depth)): 1 = lit
export const COMPARE_GLSL = '\n#ifndef SHADOWMAP\n' + (COMPARES ? '#define SHADOWMAP sampler2DShadow\n#define shadowTap(t, p) textureLod(t, p, 0.0)\n' : /* glsl */`#define SHADOWMAP sampler2D
float shadowTap(highp sampler2D t, highp vec3 p) {
  highp vec2 n = vec2(textureSize(t, 0)), u = p.xy * n - 0.5, b = floor(u), f = u - b; ivec2 i = ivec2(b), m = ivec2(n) - 1, o = ivec2(0); p.z = min(p.z, 1.0);
  highp vec4 d = vec4(texelFetch(t, clamp(i, o, m), 0).r, texelFetch(t, clamp(i + ivec2(1, 0), o, m), 0).r, texelFetch(t, clamp(i + ivec2(0, 1), o, m), 0).r, texelFetch(t, clamp(i + 1, o, m), 0).r), s = step(p.zzzz, d); return mix(mix(s.x, s.y, f.x), mix(s.z, s.w, f.x), f.y);
}
`) + '#endif\n';
// A depth texture to be read that way
export function shadowDepth(d) { if (COMPARES) { d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; } else d.minFilter = d.magFilter = THREE.NearestFilter; return d; }
