import { ShaderChunk, type MeshStandardMaterial, type Texture } from 'three';

const pointStart = ShaderChunk.lights_fragment_begin.indexOf('#if ( NUM_POINT_LIGHTS > 0 )');
const spotStart = ShaderChunk.lights_fragment_begin.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )');
const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const canLight = 'directLight.visible && ( dot( geometryNormal, directLight.direction ) > 0.0 || dot( geometryClearcoatNormal, directLight.direction ) > 0.0 )';
const boundedLights = ShaderChunk.lights_fragment_begin.replaceAll(direct, `if ( ${canLight} ) { ${direct} }`);

export type PavementLighting = {
  atlas: Texture;
  frame: { value: number };
};

const localDiffuse = `
  #if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
    vec3 stationLambert = BRDF_Lambert( material.diffuseContribution );
    #ifdef STATION_POINT_SPECULAR
      IncidentLight stationHighlight;
      float stationHighlightScore = 0.0;
      vec3 stationReflectedView = reflect(-geometryViewDir, geometryNormal);
    #endif
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
      {
        getPointLightInfo( pointLights[ i ], geometryPosition, directLight );
        vec3 stationIncident = directLight.color * saturate( dot( geometryNormal, directLight.direction ) );
        reflectedLight.directDiffuse += stationIncident * stationLambert;
        #ifdef STATION_POINT_SPECULAR
          float highlight = pow4(saturate(dot(stationReflectedView, directLight.direction)));
          float score = max( max(stationIncident.r, stationIncident.g), stationIncident.b ) * (.20 + .80 * highlight);
          if ( score > stationHighlightScore ) {
            stationHighlightScore = score;
            stationHighlight = directLight;
          }
        #endif
      }
    }
    #pragma unroll_loop_end
    #ifdef STATION_POINT_SPECULAR
      if ( stationHighlightScore > 0.0 ) {
        directLight = stationHighlight;
        reflectedLight.directDiffuse -= directLight.color * saturate( dot(geometryNormal, directLight.direction) ) * stationLambert;
        ${direct}
      }
    #endif
  #endif
`;

const bakedDiffuse = `
  vec2 stationMapUv = clamp((stationWorldXZ + vec2(24.0, 16.0)) / vec2(48.0, 44.0), 0.0, 1.0);
  stationMapUv = (stationMapUv * 191.0 + .5) / 192.0;
  float stationBase = min(floor(stationBakeFrame), 1.0);
  vec4 stationFirst = texture2D(stationBakeAtlas, vec2((stationMapUv.x + stationBase) / 3.0, stationMapUv.y));
  vec4 stationNext = texture2D(stationBakeAtlas, vec2((stationMapUv.x + stationBase + 1.0) / 3.0, stationMapUv.y));
  vec3 stationIrradiance = mix(stationFirst.rgb * stationFirst.rgb, stationNext.rgb * stationNext.rgb, stationBakeFrame - stationBase) * 16.0;
  reflectedLight.directDiffuse += stationIrradiance * BRDF_Lambert(material.diffuseContribution);
  // Keep the moving white forecourt reflection. Its diffuse contribution is
  // already in the atlas, so only retain this light's view-dependent terms.
  vec3 stationWash = mat3(viewMatrix) * vec3(8.9 - stationWorldXZ.x, 1.815, 12.5 - stationWorldXZ.y);
  float stationWashDistance = length(stationWash);
  if (stationWashDistance < 7.0) {
    directLight.direction = stationWash / stationWashDistance;
    float stationWashPower = mix(13.0, 9.0, max(0.0, stationBakeFrame - 1.0));
    directLight.color = vec3(.922, .887, .768) * stationWashPower * getDistanceAttenuation(stationWashDistance, 7.0, 2.0);
    reflectedLight.directDiffuse -= directLight.color * saturate(dot(geometryNormal, directLight.direction)) * BRDF_Lambert(material.diffuseContribution);
    ${direct}
  }
`;

export function optimizeStationLighting(material: MeshStandardMaterial, highlight: boolean, pavement?: PavementLighting) {
  const mode = pavement ? 'baked' : highlight ? 'highlight' : 'diffuse';
  material.customProgramCacheKey = () => `kvolt-lighting-${mode}`;
  material.onBeforeCompile = (shader) => {
    if (pointStart < 0 || spotStart < 0) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', boundedLights);
      return;
    }
    const local = pavement ? bakedDiffuse : (highlight ? '#define STATION_POINT_SPECULAR\n' : '') + localDiffuse;
    const lights = ShaderChunk.lights_fragment_begin.slice(0, pointStart) + local
      + ShaderChunk.lights_fragment_begin.slice(spotStart).replaceAll(direct, `if ( ${canLight} ) { ${direct} }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', lights);
    if (!pavement) return;
    shader.uniforms.stationBakeAtlas = { value: pavement.atlas };
    shader.uniforms.stationBakeFrame = pavement.frame;
    shader.vertexShader = 'varying vec2 stationWorldXZ;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nstationWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
    );
    shader.fragmentShader = 'uniform sampler2D stationBakeAtlas;\nuniform float stationBakeFrame;\nvarying vec2 stationWorldXZ;\n'
      + shader.fragmentShader.replace('#include <aomap_fragment>',
        '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= stationFirst.a;');
  };
}
