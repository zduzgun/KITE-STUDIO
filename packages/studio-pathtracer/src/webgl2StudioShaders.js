// SPDX-License-Identifier: Apache-2.0
// Real-time Three.js WebGL2 Studio-Grade material shaders & depth-prepass utilities.
// Brings Raspberry-style backlit Subsurface Scattering (SSS), velvet/micro-fur Fresnel rim,
// and artifact-free thin-film iridescent glass to every GPU without WebGPU.
// Zero new dependencies, zero GPL (pure Three.js MeshPhysicalMaterial.onBeforeCompile).

import * as THREE from 'three/webgpu';

function toThreeColor(value, fallbackHex = 0xe89c1a) {
  if (value && value.isColor) return value.clone();
  if (typeof value === 'number' && Number.isFinite(value)) return new THREE.Color(value);
  if (typeof value === 'string' && value.trim()) {
    try {
      return new THREE.Color(value.trim());
    } catch {
      return new THREE.Color(fallbackHex);
    }
  }
  return new THREE.Color(fallbackHex);
}

/**
 * Raspberry-inspired fast backlit Subsurface Scattering + wrap diffuse lobe for WebGL2.
 * Based on Barré-Brisebois & Bouchard (GDC 2011) view-dependent translucent transmission
 * combined with Beer-Lambert warm internal glow so honey/wax/jade/ceramic SSS materials
 * glow organically on non-WebGPU GPUs without breaking `transmission = 0` WebGL2 contracts.
 *
 * @param {THREE.MeshPhysicalMaterial} material
 * @param {{
 *   scatterColor?: THREE.Color | string | number,
 *   strength?: number,
 *   distortion?: number,
 *   power?: number,
 *   scale?: number,
 *   ambient?: number,
 *   wrap?: number,
 * }} [opts]
 */
export function applyWebGL2SubsurfaceShader(material, opts = {}) {
  if (!material || typeof material !== 'object') return material;
  const scatterColor = toThreeColor(opts.scatterColor, 0xe89c1a);
  const strength = Math.max(0.05, Math.min(2.0, Number(opts.strength ?? 0.92)));
  const distortion = Math.max(0.05, Math.min(1.5, Number(opts.distortion ?? 0.34)));
  const power = Math.max(1.0, Math.min(8.0, Number(opts.power ?? 2.6)));
  const scale = Math.max(0.1, Math.min(3.0, Number(opts.scale ?? 1.15)));
  const ambient = Math.max(0.0, Math.min(0.85, Number(opts.ambient ?? 0.24)));
  const wrap = Math.max(0.0, Math.min(1.0, Number(opts.wrap ?? 0.52)));

  const prevCompile = typeof material.onBeforeCompile === 'function' ? material.onBeforeCompile : null;
  material.customProgramCacheKey = () => 'kite-webgl2-sss-v1';
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uKiteSssColor = { value: scatterColor.clone() };
    shader.uniforms.uKiteSssStrength = { value: strength };
    shader.uniforms.uKiteSssDistortion = { value: distortion };
    shader.uniforms.uKiteSssPower = { value: power };
    shader.uniforms.uKiteSssScale = { value: scale };
    shader.uniforms.uKiteSssAmbient = { value: ambient };
    shader.uniforms.uKiteSssWrap = { value: wrap };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uKiteSssColor;
uniform float uKiteSssStrength;
uniform float uKiteSssDistortion;
uniform float uKiteSssPower;
uniform float uKiteSssScale;
uniform float uKiteSssAmbient;
uniform float uKiteSssWrap;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  vec3 kiteN = normalize(geometryNormal);
  vec3 kiteV = normalize(geometryViewDir);
  float kiteNdotV = clamp(abs(dot(kiteN, kiteV)), 0.0, 1.0);
  float kiteThinEdge = 0.34 + 0.66 * pow(1.0 - kiteNdotV, 1.55);
  vec3 kiteSssAccum = vec3(0.0);
  #if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    vec3 kiteL = normalize(directionalLights[i].direction);
    vec3 kiteLC = directionalLights[i].color;
    float kiteNDL = dot(kiteN, kiteL);
    float kiteWrap = max(0.0, (kiteNDL + uKiteSssWrap) / (1.0 + uKiteSssWrap)) - max(0.0, kiteNDL);
    vec3 kiteBackH = normalize(kiteL + kiteN * uKiteSssDistortion);
    float kiteBack = pow(clamp(dot(kiteV, -kiteBackH), 0.0, 1.0), uKiteSssPower) * uKiteSssScale;
    kiteSssAccum += kiteLC * (kiteWrap * 0.55 + kiteBack * kiteThinEdge);
  }
  #endif
  vec3 kiteInternalGlow = uKiteSssColor * uKiteSssAmbient * (0.48 + 0.52 * pow(1.0 - kiteNdotV, 1.8));
  reflectedLight.directDiffuse += kiteSssAccum * uKiteSssColor * uKiteSssStrength * 0.42;
  reflectedLight.indirectDiffuse += kiteInternalGlow * uKiteSssStrength;
}`
      );
  };

  material.userData = {
    ...(material.userData || {}),
    kiteWebGL2Shader: 'subsurface',
    kiteWebGL2SssParams: {
      scatterColor: `#${scatterColor.getHexString()}`,
      strength,
      distortion,
      power,
      scale,
      ambient,
      wrap,
    },
  };
  return material;
}

/**
 * Raspberry-inspired soft wrap scatter + Fresnel velvet silhouette rim for WebGL2 3D fur,
 * felt, plush, and botanical moss fibers so hairline geometry looks soft and plush without
 * shadow-map root speckles.
 *
 * @param {THREE.MeshPhysicalMaterial} material
 * @param {{
 *   rimColor?: THREE.Color | string | number,
 *   rimStrength?: number,
 *   rimPower?: number,
 *   wrap?: number,
 * }} [opts]
 */
export function applyWebGL2VelvetFurShader(material, opts = {}) {
  if (!material || typeof material !== 'object') return material;
  const rimColor = toThreeColor(opts.rimColor, 0x99f6e4);
  const rimStrength = Math.max(0.0, Math.min(2.0, Number(opts.rimStrength ?? 0.44)));
  const rimPower = Math.max(1.0, Math.min(6.0, Number(opts.rimPower ?? 2.35)));
  const wrap = Math.max(0.0, Math.min(1.0, Number(opts.wrap ?? 0.62)));

  const prevCompile = typeof material.onBeforeCompile === 'function' ? material.onBeforeCompile : null;
  material.customProgramCacheKey = () => 'kite-webgl2-velvet-fur-v1';
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uKiteVelvetColor = { value: rimColor.clone() };
    shader.uniforms.uKiteVelvetStrength = { value: rimStrength };
    shader.uniforms.uKiteVelvetPower = { value: rimPower };
    shader.uniforms.uKiteVelvetWrap = { value: wrap };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uKiteVelvetColor;
uniform float uKiteVelvetStrength;
uniform float uKiteVelvetPower;
uniform float uKiteVelvetWrap;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  vec3 kiteN = normalize(geometryNormal);
  vec3 kiteV = normalize(geometryViewDir);
  float kiteNdotV = clamp(abs(dot(kiteN, kiteV)), 0.0, 1.0);
  float kiteRim = pow(1.0 - kiteNdotV, uKiteVelvetPower) * uKiteVelvetStrength;
  vec3 kiteWrapAccum = vec3(0.0);
  #if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    vec3 kiteL = normalize(directionalLights[i].direction);
    float kiteNDL = dot(kiteN, kiteL);
    float kiteSoft = max(0.0, (kiteNDL + uKiteVelvetWrap) / (1.0 + uKiteVelvetWrap)) - max(0.0, kiteNDL);
    kiteWrapAccum += directionalLights[i].color * kiteSoft * 0.28;
  }
  #endif
  reflectedLight.directDiffuse += kiteWrapAccum * diffuseColor.rgb;
  reflectedLight.indirectDiffuse += uKiteVelvetColor * kiteRim * 0.55;
}`
      );
  };

  material.userData = {
    ...(material.userData || {}),
    kiteWebGL2Shader: 'velvet-fur',
    kiteWebGL2VelvetParams: {
      rimColor: `#${rimColor.getHexString()}`,
      rimStrength,
      rimPower,
      wrap,
    },
  };
  return material;
}

/**
 * Analytic Fresnel rim-opacity + physical thin-film spectral iridescence for WebGL2
 * frosted-glass, soap-bubble, frozen-ice, and transmissive Freestyle molecular shells.
 * Pairs with `createWebGL2DepthPrepassMesh` to render a crystal-clear single outer shell
 * with zero interior polygon overlap and vibrant thin-film interference colors.
 *
 * @param {THREE.MeshPhysicalMaterial} material
 * @param {{
 *   baseOpacity?: number,
 *   rimOpacity?: number,
 *   fresnelPower?: number,
 *   iridescence?: number,
 *   thicknessNm?: number,
 *   tintColor?: THREE.Color | string | number,
 *   tintStrength?: number,
 * }} [opts]
 */
export function applyWebGL2ThinFilmGlassShader(material, opts = {}) {
  if (!material || typeof material !== 'object') return material;
  const baseOpacity = Math.max(0.04, Math.min(0.85, Number(opts.baseOpacity ?? material.opacity ?? 0.22)));
  const rimOpacity = Math.max(baseOpacity, Math.min(0.96, Number(opts.rimOpacity ?? Math.min(0.90, baseOpacity + 0.58))));
  const fresnelPower = Math.max(1.0, Math.min(5.0, Number(opts.fresnelPower ?? 2.15)));
  const iridescence = Math.max(0.0, Math.min(1.0, Number(opts.iridescence ?? material.iridescence ?? 0.0)));
  const thicknessNm = Math.max(120, Math.min(900, Number(opts.thicknessNm ?? 420)));
  const tintColor = toThreeColor(opts.tintColor, 0x7dd3fc);
  const tintStrength = Math.max(0.0, Math.min(1.0, Number(opts.tintStrength ?? 0.34)));

  const prevCompile = typeof material.onBeforeCompile === 'function' ? material.onBeforeCompile : null;
  material.customProgramCacheKey = () => 'kite-webgl2-thinfilm-glass-v1';
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uKiteGlassBaseAlpha = { value: baseOpacity };
    shader.uniforms.uKiteGlassRimAlpha = { value: rimOpacity };
    shader.uniforms.uKiteGlassFresnelPow = { value: fresnelPower };
    shader.uniforms.uKiteFilmIrid = { value: iridescence };
    shader.uniforms.uKiteFilmNm = { value: thicknessNm };
    shader.uniforms.uKiteGlassTint = { value: tintColor.clone() };
    shader.uniforms.uKiteGlassTintStr = { value: tintStrength };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uKiteGlassBaseAlpha;
uniform float uKiteGlassRimAlpha;
uniform float uKiteGlassFresnelPow;
uniform float uKiteFilmIrid;
uniform float uKiteFilmNm;
uniform vec3 uKiteGlassTint;
uniform float uKiteGlassTintStr;`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  vec3 kiteGN = normalize(geometryNormal);
  vec3 kiteGV = normalize(geometryViewDir);
  float kiteGNdotV = clamp(abs(dot(kiteGN, kiteGV)), 0.0, 1.0);
  float kiteFresnel = pow(1.0 - kiteGNdotV, uKiteGlassFresnelPow);
  diffuseColor.a = mix(uKiteGlassBaseAlpha * 0.58, uKiteGlassRimAlpha, kiteFresnel);
  outgoingLight += uKiteGlassTint * kiteFresnel * uKiteGlassTintStr;
  if (uKiteFilmIrid > 0.01) {
    float kiteSin2 = max(0.0, 1.0 - kiteGNdotV * kiteGNdotV);
    float kiteCosT = sqrt(max(0.06, 1.0 - kiteSin2 / (1.38 * 1.38)));
    float kiteOpd = 2.0 * 1.38 * uKiteFilmNm * kiteCosT;
    vec3 kiteSpec = 0.5 + 0.5 * cos(6.2831853 * (kiteOpd / vec3(640.0, 520.0, 440.0) + vec3(0.0, 0.12, 0.24)));
    float kiteIridWeight = uKiteFilmIrid * (0.22 + 0.78 * kiteFresnel);
    outgoingLight += kiteSpec * kiteIridWeight * 0.72;
    diffuseColor.a = clamp(diffuseColor.a + kiteIridWeight * 0.16, 0.06, 0.96);
  }
}
#include <opaque_fragment>`
      );
  };

  material.userData = {
    ...(material.userData || {}),
    kiteWebGL2Shader: 'thin-film-glass',
    kiteWebGL2GlassParams: {
      baseOpacity,
      rimOpacity,
      fresnelPower,
      iridescence,
      thicknessNm,
      tintColor: `#${tintColor.getHexString()}`,
    },
  };
  return material;
}

/**
 * Builds a depth-only FrontSide prepass sibling mesh for translucent molecular surfaces in WebGL2.
 * Opaque objects (ligand/pocket/ribbon, renderOrder=0) render first; the prepass (renderOrder=8)
 * writes only the frontmost surface shell depth; the colored shell (renderOrder=9, LessEqualDepth)
 * then renders cleanly with ZERO interior overlapping back-polygon sorting artifacts while
 * keeping the internal ligand 100% visible through the bubble/glass.
 *
 * @param {THREE.Mesh} surfaceMesh
 * @returns {THREE.Mesh | null}
 */
export function createWebGL2DepthPrepassMesh(surfaceMesh) {
  if (!surfaceMesh?.isMesh || !surfaceMesh.geometry || !surfaceMesh.material) return null;
  const depthMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    transparent: true,
    opacity: 0.0,
    side: THREE.FrontSide,
  });
  depthMat.userData = { kiteInternalDepthPrepass: true };

  surfaceMesh.renderOrder = 9;
  surfaceMesh.material.side = THREE.FrontSide;
  surfaceMesh.material.depthFunc = THREE.LessEqualDepth;

  const prepass = new THREE.Mesh(surfaceMesh.geometry, depthMat);
  prepass.name = `${surfaceMesh.name || 'ProteinSurface'}_WebGL2DepthPrepass`;
  prepass.renderOrder = 8;
  prepass.castShadow = false;
  prepass.receiveShadow = false;
  prepass.visibleToShadowRays = false;
  prepass.userData = {
    kiteComponent: surfaceMesh.userData?.kiteComponent || 'surface',
    kiteInternalDepthPrepass: true,
    kiteMeshKey: prepass.name,
  };
  return prepass;
}
