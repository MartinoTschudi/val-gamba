// Pictures of every tree variant from all sides, made on the GPU from the finest mesh when the model starts and again when leaves fall.
// So the far trees are the same trees as the near ones, and nothing has to be downloaded for them.
import * as THREE from 'three';
import { bakeVertex, bakeFragment, ridgeFragment, reduceFragment } from './shaders.js'; import { FINER } from '../core/small.js';

const rad = d => d * Math.PI / 180;
export const FORMATS = {                                      // w, h: texels of a picture; az, el: number of directions; from el0 upwards in steps of dEl; ss: drawn so many times larger; cut: least coverage of a pixel that is drawn (without multisampling every pixel is all or nothing)
  high: { w: 64, h: 192, az: 16, el: 7, el0: rad(-30), dEl: rad(19), ss: 3, cut: 0.02 }, medium: { w: 48, h: 128, az: 14, el: 6, el0: rad(-30), dEl: rad(22.5), ss: 3, cut: 0.02 }, low: { w: 32, h: 96, az: 12, el: 5, el0: rad(-22), dEl: rad(26), ss: 4, cut: 0.45 } }; if (FINER) Object.assign(FORMATS.low, { w: 48, h: 128 });

export class Pictures {
  constructor(renderer, format, layers) {
    this.renderer = renderer; const gl = this.gl = renderer.getContext(), F = this.F = format; this.levels = Math.floor(Math.log2(Math.max(F.w, F.h))) - 1; this.layers = layers; this.per = F.az * F.el;
    const make = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, this.levels, gl.RGBA8, F.w, F.h, layers); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, this.levels - 1); return t; };
    gl.activeTexture(gl.TEXTURE0); this.tex = [make(), make()]; this.A = new THREE.ExternalTexture(this.tex[0]); this.B = new THREE.ExternalTexture(this.tex[1]); this.fbo = gl.createFramebuffer(); this.src = gl.createFramebuffer();
    this.bytes = 2 * 4 * F.w * F.h * layers * 1.33;
    const compile = text => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, '#version 300 es\n' + text.trim()]]) { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); gl.deleteShader(o); } gl.linkProgram(p); return p; };
    this.program = compile(reduceFragment); this.ridge = compile(ridgeFragment); const at = (p, ...n) => Object.fromEntries(n.map(n => [n, gl.getUniformLocation(p, n)])); this.at = at(this.program, 'uFrom', 'uA', 'uB', 'uC'); this.ridgeAt = at(this.ridge, 'uB', 'uFrame', 'uScale'); this.vao = gl.createVertexArray();
    this.sampler = gl.createSampler(); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.samplerParameteri(this.sampler, k, gl.NEAREST);
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera();
  }
  // One row (all azimuths of one elevation, or only those from .. to) of one variant. leaf: share of needles or leaves on the tree, shift: place of the bare twigs in the texture or null
  row(v, first, e, leaf, shift, from = 0, to = this.F.az) {
    const { gl, F, renderer: r } = this, W = F.w * F.ss, H = F.h * F.ss; this.big ||= new THREE.WebGLRenderTarget(W * F.az, H, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); const old = r.getRenderTarget(), oldAuto = r.autoClear; r.autoClear = false;
    const shared = this.shared ||= { uR: { value: new THREE.Vector3() }, uU: { value: new THREE.Vector3() }, uF: { value: new THREE.Vector3() }, uExt: { value: new THREE.Vector4() } };
    while (this.scene.children.length) this.scene.remove(this.scene.children[0]);
    for (const p of v.lods[0].parts) {
      const m = p.baker ||= new THREE.Mesh(p.geometry, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, vertexShader: bakeVertex, fragmentShader: bakeFragment, uniforms: { ...shared, uTex: { value: p.map }, uNor: { value: p.normal || p.map }, uMean: { value: v.mean }, uPart: { value: new THREE.Vector2(p.wood ? 0 : 1, p.normal ? 1 : 0) }, uCard: { value: new THREE.Vector4() }, uShift: { value: new THREE.Vector2() } } }));
      m.frustumCulled = false; const U = m.material.uniforms, bare = !p.wood && shift && leaf < 0.04; U.uCard.value.set(p.map.image.width, p.map.image.height, p.gain, bare ? 1 : leaf); U.uShift.value.set(bare ? shift[0] : 0, bare ? shift[1] : 0); this.scene.add(m); }
    r.setRenderTarget(this.big); r.state.buffers.color.setMask(true); r.state.buffers.depth.setMask(true); this.big.viewport.set(0, 0, W * F.az, H); this.big.scissorTest = false; r.setRenderTarget(this.big); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 0.5, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
    const ae = F.el0 + F.dEl * e, f = shared.uF.value, a = shared.uR.value, u = shared.uU.value;
    for (let i = from; i < to; i++) { const aa = i / F.az * Math.PI * 2; f.set(Math.cos(ae) * Math.cos(aa), Math.sin(ae), Math.cos(ae) * Math.sin(aa)); a.set(Math.sin(aa), 0, -Math.cos(aa)); u.crossVectors(f, a); shared.uExt.value.set(v.box.x, v.box.y * Math.cos(ae) + v.box.x * Math.abs(Math.sin(ae)), v.box.z, 0); this.big.viewport.set(i * W, 0, W, H); r.setRenderTarget(this.big); r.render(this.scene, this.cam); }
    // Reduce into the layers and all smaller copies, straight from the large picture
    const T = r.properties.get(this.big.textures[0]).__webglTexture, T2 = r.properties.get(this.big.textures[1]).__webglTexture; r.setRenderTarget(null); r.resetState(); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true);
    const bind = (k, t) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); gl.bindSampler(k, this.sampler); }; gl.bindVertexArray(this.vao); if (!this.relief) { this.relief = gl.createTexture(); bind(2, this.relief); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, W * F.az >> 1, H >> 1); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.src); bind(2, null); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.relief, 0); gl.viewport(0, 0, W * F.az >> 1, H >> 1); gl.enable(gl.SCISSOR_TEST); gl.scissor(from * W >> 1, 0, (to - from) * W >> 1, H >> 1); gl.useProgram(this.ridge); bind(1, T2); gl.uniform1i(this.ridgeAt.uB, 1); gl.uniform2i(this.ridgeAt.uFrame, W, H); gl.uniform3f(this.ridgeAt.uScale, shared.uExt.value.x, shared.uExt.value.y, shared.uExt.value.z); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.useProgram(this.program); bind(0, T); bind(1, T2); bind(2, this.relief); gl.uniform1i(this.at.uA, 0); gl.uniform1i(this.at.uB, 1); gl.uniform1i(this.at.uC, 2);
    for (let i = from; i < to; i++) for (let l = 0; l < this.levels; l++) { const w = Math.max(F.w >> l, 1), h = Math.max(F.h >> l, 1); for (let k = 0; k < 2; k++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, this.tex[k], l, first + e * F.az + i); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.viewport(0, 0, w, h); gl.uniform3i(this.at.uFrom, i * W, 0, F.ss << l); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    for (let k = 0; k < 3; k++) gl.bindSampler(k, null); gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); r.resetState(); r.setRenderTarget(old); r.autoClear = oldAuto;
  }
  done() { this.big?.dispose(); this.big = null; if (this.relief) this.gl.deleteTexture(this.relief); this.relief = null; }            // free the large picture until it is needed again
  dispose() { this.done(); const gl = this.gl; for (const t of this.tex) gl.deleteTexture(t); gl.deleteFramebuffer(this.fbo); gl.deleteFramebuffer(this.src); gl.deleteProgram(this.program); gl.deleteProgram(this.ridge); gl.deleteVertexArray(this.vao); gl.deleteSampler(this.sampler); }
}
