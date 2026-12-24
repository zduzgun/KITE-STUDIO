// SPDX-License-Identifier: Apache-2.0
// Dual-mode Studio Render catalog (Scientific Visualization vs Artistic Visualization)
// and 12 distinct procedural/physical Artistic Materials starting with 01 · Fur & Wool.
// Kept cleanly separate from the 12 base scientific materials & 72 sub-presets in sceneAppearance.js.

export const STUDIO_MODE_VERSION = 1;

export const STUDIO_RENDER_MODES = Object.freeze([
  Object.freeze({
    id: 'scientific',
    label: 'Scientific Visualization',
    shortLabel: 'Scientific',
    description: 'Neutral lighting and readable materials with intact quantitative scales, legends, and labels.',
  }),
  Object.freeze({
    id: 'artistic',
    label: 'Artistic Visualization',
    shortLabel: 'Artistic',
    description: 'Tactile 3D cover & presentation materials (Fur & Wool and 11 studio looks) using your live molecular structure and camera.',
  }),
]);

export const ARTISTIC_QUALITY_LEVELS = Object.freeze({
  preview: Object.freeze({
    id: 'preview',
    label: 'Preview',
    densityMultiplier: 0.48,
    segmentsPerStrand: 3,
    maxProteinStrands: 34000,
    maxLigandAtomStrands: 3800,
    maxYarnStrandsPerBond: 2,
    yarnRadialSegments: 5,
    yarnTubularStepsPerAngstrom: 8,
    detailMultiplier: 0.60,
    estimatedCost: 'Fast interactive',
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Balanced',
    densityMultiplier: 0.90,
    segmentsPerStrand: 6,
    maxProteinStrands: 62000,
    maxLigandAtomStrands: 7800,
    maxYarnStrandsPerBond: 3,
    yarnRadialSegments: 7,
    yarnTubularStepsPerAngstrom: 12,
    detailMultiplier: 0.90,
    estimatedCost: 'Recommended desktop',
  }),
  final: Object.freeze({
    id: 'final',
    label: 'Final',
    densityMultiplier: 1.0,
    segmentsPerStrand: 8,
    maxProteinStrands: 96000,
    maxLigandAtomStrands: 11000,
    maxYarnStrandsPerBond: 3,
    yarnRadialSegments: 8,
    yarnTubularStepsPerAngstrom: 14,
    detailMultiplier: 1.0,
    estimatedCost: 'High-detail print / 4K',
  }),
});

export const ARTISTIC_QUALITY_LIST = Object.freeze([
  ARTISTIC_QUALITY_LEVELS.preview,
  ARTISTIC_QUALITY_LEVELS.balanced,
  ARTISTIC_QUALITY_LEVELS.final,
]);

export const ARTISTIC_TARGET_IDS = Object.freeze(['proteinSurface', 'ligandAtoms', 'ligandBonds']);

export const ARTISTIC_TARGET_META = Object.freeze({
  proteinSurface: Object.freeze({
    id: 'proteinSurface',
    label: 'Protein Surface',
    shortLabel: 'Surface',
  }),
  ligandAtoms: Object.freeze({
    id: 'ligandAtoms',
    label: 'Ligand Atoms',
    shortLabel: 'Atoms',
  }),
  ligandBonds: Object.freeze({
    id: 'ligandBonds',
    label: 'Ligand Bonds',
    shortLabel: 'Bonds',
  }),
});

export const FUR_CONTROL_SPECS = Object.freeze({
  fiberLength: Object.freeze({
    key: 'fiberLength',
    label: 'Fiber Length',
    unit: 'Å',
    min: 0.15,
    max: 1.80,
    step: 0.01,
    defaultProtein: 0.68,
    defaultLigand: 0.34,
    description: 'Physical 3D strand length extending from the molecular surface without altering scientific coordinates.',
  }),
  density: Object.freeze({
    key: 'density',
    label: 'Density',
    unit: '×',
    min: 0.0,
    max: 1.5,
    step: 0.05,
    defaultProtein: 0.92,
    defaultLigand: 0.88,
    description: 'Relative strand count per unit surface area. At 0.0 no decorative fibers are generated.',
  }),
  thickness: Object.freeze({
    key: 'thickness',
    label: 'Thickness',
    unit: 'Å',
    min: 0.025,
    max: 0.16,
    step: 0.005,
    defaultProtein: 0.068,
    defaultLigand: 0.044,
    description: 'Strand root width tapering smoothly toward the fiber tip.',
  }),
  curl: Object.freeze({
    key: 'curl',
    label: 'Curl',
    unit: '',
    min: 0.0,
    max: 1.0,
    step: 0.05,
    defaultProtein: 0.44,
    defaultLigand: 0.38,
    description: 'Natural wool crimp and curvature along each fiber.',
  }),
  clumping: Object.freeze({
    key: 'clumping',
    label: 'Clumping',
    unit: '',
    min: 0.0,
    max: 1.0,
    step: 0.05,
    defaultProtein: 0.48,
    defaultLigand: 0.32,
    description: 'Gathers neighboring fibers into small organic wool tufts.',
  }),
  fuzziness: Object.freeze({
    key: 'fuzziness',
    label: 'Fuzziness',
    unit: '',
    min: 0.0,
    max: 1.0,
    step: 0.05,
    defaultProtein: 0.36,
    defaultLigand: 0.42,
    description: 'Fraction of finer stray fibers extending softly beyond the main fleece silhouette.',
  }),
  yarnTwist: Object.freeze({
    key: 'yarnTwist',
    label: 'Yarn Twist',
    unit: 'turns/Å',
    min: 0.0,
    max: 3.0,
    step: 0.1,
    defaultBonds: 1.4,
    description: 'Helical twist frequency of the continuous multi-strand yarn bonds.',
  }),
  windStrength: Object.freeze({
    key: 'strength',
    label: 'Wind Strength',
    unit: '',
    min: 0.0,
    max: 1.0,
    step: 0.05,
    defaultValue: 0.35,
  }),
  windSpeed: Object.freeze({
    key: 'speed',
    label: 'Wind Speed',
    unit: 'Hz',
    min: 0.2,
    max: 3.0,
    step: 0.1,
    defaultValue: 1.0,
  }),
  windDirectionDeg: Object.freeze({
    key: 'directionDeg',
    label: 'Wind Direction',
    unit: '°',
    min: 0,
    max: 360,
    step: 5,
    defaultValue: 35,
  }),
});

/**
 * Legacy preset IDs that contain cinematic SSS/glass/mirror-metal optics and therefore
 * belong under Artistic Visualization rather than Scientific Visualization.
 */
export const LEGACY_CINEMATIC_PRESET_IDS = Object.freeze([
  'waxy-sss',
  'frosted-glass',
  'jade-sss',
  'gold-obsidian',
  'clay-matte-surface',
  'pocket-publication',
  'chimerax-porcelain',
]);

export const NON_SCIENTIFIC_MATERIAL_IDS = Object.freeze([
  'organic-sss',
  'frosted-glass',
  'polished-metal',
  'iridescent-pearl',
  'emissive-glow',
  'porcelain',
  'brushed-metal',
  'velvet-matte',
  'micro-grain',
]);

/**
 * The 3 strictly neutral, texture-free publication shaders exposed under Scientific Visualization.
 * They reuse the existing canonical base material IDs for full `.kiteproj` compatibility, while
 * rendering with zero procedural grain, zero metalness, and clean scientific labels in Scientific mode.
 */
export const SCIENTIFIC_MATERIAL_OPTIONS = Object.freeze([
  Object.freeze({
    id: 'matte-clay',
    label: 'Matte Diffuse',
    roughness: 0.78,
    clearcoat: 0.0,
    summary: 'Texture-free diffuse shading for clear structural & quantitative color reading.',
  }),
  Object.freeze({
    id: 'satin-studio',
    label: 'Soft Satin',
    roughness: 0.44,
    clearcoat: 0.08,
    summary: 'Balanced neutral publication shading with subtle depth cues (default).',
  }),
  Object.freeze({
    id: 'glossy-enamel',
    label: 'Clean Gloss',
    roughness: 0.26,
    clearcoat: 0.16,
    summary: 'Crisp ChimeraX/PyMOL-style highlight without metallic or procedural tint bias.',
  }),
]);

export const SCIENTIFIC_MATERIAL_LABELS = Object.freeze({
  'matte-clay': 'Matte Diffuse',
  'satin-studio': 'Soft Satin',
  'glossy-enamel': 'Clean Gloss',
});

export const SCIENTIFIC_BACKGROUND_IDS = Object.freeze(['white', 'light-studio', 'slate-dark']);

export const SCIENTIFIC_BACKGROUND_LABELS = Object.freeze({
  white: 'Pure White Studio (#FFFFFF)',
  'light-studio': 'Light Scientific (#F8FAFC)',
  'slate-dark': 'Dark Presentation (#161B23)',
});

export const SCIENTIFIC_LIGHTING_IDS = Object.freeze(['light-lab', 'soft-depth', 'flat-color']);

export const SCIENTIFIC_LIGHTING_LABELS = Object.freeze({
  'light-lab': 'Publication Neutral',
  'soft-depth': 'Soft Depth (Directional)',
  'flat-color': 'Flat Color (Quantitative)',
});

export const SCIENTIFIC_LIGHT_RIG_TEMPLATE_IDS = Object.freeze(['preset', 'top-editorial']);

export const SCIENTIFIC_LIGHT_RIG_TEMPLATE_LABELS = Object.freeze({
  preset: 'Default',
  'top-editorial': 'Top Key',
});

export const QUANTITATIVE_COLOR_MODES = Object.freeze([
  'sasa',
  'electrostatic',
  'lipophilicity',
  'plddt',
]);

/**
 * Six strictly scientific publication presets exposed inside Scientific Visualization.
 * None of these touch artistic profiles, decorative finishes, SSS, glass, or camera framing.
 */
export const SCIENTIFIC_PUBLICATION_PRESETS = Object.freeze([
  Object.freeze({
    id: 'active-scene',
    label: 'Active Scene',
    summary: 'Preserves your active visibility and colors with neutral scientific lighting.',
  }),
  Object.freeze({
    id: 'sci-journal-white',
    label: 'Journal White (Print)',
    summary: 'Pure white (#FFFFFF) canvas, neutral soft satin, balanced AO and crisp labels.',
  }),
  Object.freeze({
    id: 'sci-dark-slide',
    label: 'Dark Presentation',
    summary: 'Dark slate slide backdrop (#161B23) with soft directional depth and crisp highlights.',
  }),
  Object.freeze({
    id: 'sci-cartoon-active',
    label: 'Cartoon + Active Site',
    summary: 'Clean ribbon backbone paired with active-site sticks, ligand, H-bonds and metals.',
  }),
  Object.freeze({
    id: 'sci-surface-pocket',
    label: 'Surface + Pocket',
    summary: 'Semi-transparent Matte Diffuse SES surface over cartoon, pocket sticks and ligand.',
  }),
  Object.freeze({
    id: 'sci-quantitative-map',
    label: 'Quantitative Color Map',
    summary: 'Shadowless Flat Color illumination with Quantitative Color Protection for SASA/ESP/MLP/pLDDT.',
  }),
]);

function makeArtisticLightRig(lights) {
  return Object.freeze({
    enabled: true,
    template: 'artistic-custom',
    lights: Object.freeze(
      lights.map((l) => {
        const az = Number.isFinite(Number(l.azimuthDeg ?? l.azimuth)) ? Number(l.azimuthDeg ?? l.azimuth) : 0;
        const el = Number.isFinite(Number(l.elevationDeg ?? l.elevation)) ? Number(l.elevationDeg ?? l.elevation) : 30;
        const rawD = Number(l.distance);
        const dist = Number.isFinite(rawD)
          ? Math.round((rawD > 2.5 ? rawD / 46.0 : rawD) * 100) / 100
          : 1.0;
        return Object.freeze({
          id: l.id,
          enabled: l.enabled !== false,
          azimuthDeg: az,
          elevationDeg: el,
          distance: Math.max(0.55, Math.min(2.0, dist)),
          intensity: Number(l.intensity ?? 1.0),
          color: l.color || '#ffffff',
          size: Number(l.size ?? 1.0),
        });
      })
    ),
  });
}

/**
 * Complete catalog of the 12 Artistic Visualization styles (in mandatory order 01..12).
 * Each style defines its own visual geometry/shader family, palette, lighting rig,
 * background, target defaults, editable characteristic control, and output capability matrix.
 */
export const ARTISTIC_STYLES = Object.freeze([
  Object.freeze({
    id: 'fur-wool',
    order: 1,
    displayName: '01 · Fur & Wool',
    shortTitle: 'Fur & Wool',
    effectKind: 'fur-wool',
    tagline: 'Short teal wool cavity, coral felted ligand atoms, twisted yarn bonds',
    distinguishingFeature: '3D silhouette wool fibers, pocket-cleared fleece depth, felted atoms, continuous braided yarn bonds',
    thumbnailFile: 'art_01_fur_wool.png',
    swatches: Object.freeze(['#18A595', '#FF9A6E', '#0B1A36']),
    background: 'custom',
    backgroundHex: '#0b1a36',
    lighting: 'dark-jewel',
    envIntensity: 0.48,
    exposure: 1.24,
    ambientOcclusion: 0.72,
    castShadows: true,
    shadowStrength: 0.56,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -34, elevation: 38, distance: 46, intensity: 2.90, color: '#ffe1b5', size: 1.30 },
      { id: 'fill', enabled: true, azimuth: 46, elevation: -8, distance: 52, intensity: 0.46, color: '#2b8f96', size: 1.60 },
      { id: 'rim', enabled: true, azimuth: 138, elevation: 36, distance: 48, intensity: 2.55, color: '#7be0ff', size: 1.10 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#138a7e',
      rootColor: '#0a5850',
      tipColor: '#38dec9',
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.28,
      sheenRoughness: 0.68,
      sheenColor: '#7beee0',
    }),
    ligandAtomsBase: Object.freeze({
      color: '#ff7a45',
      rootColor: '#e05624',
      tipColor: '#ffad82',
      terminalHighlightColor: '#f7f1e6',
      roughness: 0.88,
      metalness: 0.0,
      sheen: 0.30,
      sheenRoughness: 0.64,
      sheenColor: '#ffd2b5',
      atomScale: 0.27,
    }),
    ligandBondsBase: Object.freeze({
      color: '#ff7540',
      secondaryColor: '#ffb58c',
      roughness: 0.84,
      metalness: 0.0,
      sheen: 0.65,
      sheenColor: '#ffd9c4',
      bondRadius: 0.145,
      yarnStrands: 3,
    }),
    characteristicControl: Object.freeze({
      key: 'fiberLength',
      label: 'Fiber Length',
      min: 0.15,
      max: 1.80,
      step: 0.01,
      unit: 'Å',
      defaultValue: 0.68,
      description: 'Controls physical 3D wool fiber length across the protein shell.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full 3D wool strands, felted atoms, braided yarn bonds + OIDN',
      webgl2: 'Real-time 3D wool strands & braided yarn bonds (raster PBR lighting)',
      glb: 'Exported as baked 3D strand & yarn meshes (higher triangle count)',
      blender: 'Staged geometry exports base mesh; native Blender LookRecipe shaders replace WebGPU strand shading',
      mdVideo: 'Supported per frame (Preview/Balanced recommended for faster multi-frame rebuilds)',
    }),
  }),
  Object.freeze({
    id: 'frozen',
    order: 2,
    displayName: '02 · Frozen',
    shortTitle: 'Frozen',
    effectKind: 'frozen',
    tagline: 'Frosted translucent ice body with glowing warm amber ligand core',
    distinguishingFeature: 'Matte frost rime patches contrasting translucent ice refraction + warm amber inner glow',
    thumbnailFile: 'art_02_frozen.png',
    swatches: Object.freeze(['#9edbff', '#e9f7ff', '#f59e0b']),
    background: 'custom',
    backgroundHex: '#09182b',
    lighting: 'dark-jewel',
    envIntensity: 1.08,
    exposure: 1.06,
    ambientOcclusion: 0.42,
    castShadows: true,
    shadowStrength: 0.45,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -35, elevation: 42, distance: 46, intensity: 1.55, color: '#e6f6ff', size: 0.95 },
      { id: 'fill', enabled: true, azimuth: 55, elevation: -15, distance: 50, intensity: 0.58, color: '#7cc9ff', size: 1.40 },
      { id: 'rim', enabled: true, azimuth: 155, elevation: 28, distance: 48, intensity: 1.85, color: '#c4ecff', size: 0.90 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#d8f3ff',
      rootColor: '#7dc7ec',
      tipColor: '#f3fbff',
      roughness: 0.16,
      metalness: 0.0,
      ior: 1.31,
      transmission: 0.86,
      thickness: 3.4,
      attenuationColor: '#38bdf8',
      attenuationDistance: 4.5,
      clearcoat: 0.88,
      clearcoatRoughness: 0.08,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#ffaa2b',
      rootColor: '#d96b08',
      tipColor: '#ffe08a',
      emissive: '#ff8a14',
      emissiveIntensity: 0.90,
      roughness: 0.14,
      metalness: 0.05,
      clearcoat: 0.92,
      atomScale: 0.29,
    }),
    ligandBondsBase: Object.freeze({
      color: '#f59e0b',
      secondaryColor: '#fde68a',
      emissive: '#d97706',
      emissiveIntensity: 0.72,
      roughness: 0.18,
      metalness: 0.12,
      bondRadius: 0.14,
    }),
    characteristicControl: Object.freeze({
      key: 'frostIntensity',
      label: 'Frost Rime Coverage',
      min: 0.0,
      max: 1.0,
      step: 0.05,
      unit: '%',
      defaultValue: 0.62,
      description: 'Controls matte ice-crystal frost clusters and rime roughness contrast over translucent glacial ice.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full refractive ice transmission, 3D frost rime crystals & glowing amber ligand',
      webgl2: 'Translucent alpha approximation with frost crystals and amber glow',
      glb: 'Exports surface + frost crystal meshes (PBR transmission varies by viewer)',
      blender: 'Base mesh transferred; Blender Glass/SSS look must be selected in Blender window',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'chocolate',
    order: 3,
    displayName: '03 · Chocolate',
    shortTitle: 'Chocolate',
    effectKind: 'chocolate',
    tagline: 'Tempered dark chocolate cavity with white chocolate atoms and caramel bonds',
    distinguishingFeature: 'Micro-cocoa surface texture with warm melted-chocolate specular ridges + creamy white-chocolate & caramel ligand',
    thumbnailFile: 'art_03_chocolate.png',
    swatches: Object.freeze(['#4a2515', '#f6ead7', '#c97b2c']),
    background: 'custom',
    backgroundHex: '#1f130d',
    lighting: 'warm-studio',
    envIntensity: 0.82,
    exposure: 1.04,
    ambientOcclusion: 0.74,
    castShadows: true,
    shadowStrength: 0.56,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -32, elevation: 48, distance: 44, intensity: 1.65, color: '#fff3df', size: 1.05 },
      { id: 'fill', enabled: true, azimuth: 56, elevation: 8, distance: 50, intensity: 0.52, color: '#f7d6b0', size: 1.45 },
      { id: 'rim', enabled: true, azimuth: 145, elevation: 34, distance: 46, intensity: 1.50, color: '#ffd9a8', size: 0.95 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#4b2413',
      rootColor: '#271007',
      tipColor: '#6d3921',
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 0.62,
      clearcoatRoughness: 0.16,
      sheen: 0.18,
      sheenColor: '#8d5135',
    }),
    ligandAtomsBase: Object.freeze({
      color: '#f5e7d0',
      rootColor: '#dfcaa6',
      tipColor: '#fff9ed',
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 0.55,
      clearcoatRoughness: 0.14,
      atomScale: 0.30,
    }),
    ligandBondsBase: Object.freeze({
      color: '#c97524',
      secondaryColor: '#e6a352',
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      bondRadius: 0.155,
    }),
    characteristicControl: Object.freeze({
      key: 'cocoaMelt',
      label: 'Tempered Melt Gloss',
      min: 0.0,
      max: 1.0,
      step: 0.05,
      unit: '%',
      defaultValue: 0.58,
      description: 'Blends velvety dark-cocoa dusting with glossy melted-chocolate specular highlights along cavity rims.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full tempered clearcoat, micro-cocoa bump & caramel specular highlights',
      webgl2: 'Full PBR clearcoat and cocoa normal detail',
      glb: 'Full vertex-baked chocolate shading exported in GLB',
      blender: 'Base mesh transferred; select Blender Clay/Porcelain look for custom Cycles tuning',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'carved-wood',
    order: 4,
    displayName: '04 · Carved Wood',
    shortTitle: 'Carved Wood',
    effectKind: 'carved-wood',
    tagline: 'Hand-carved walnut wood grain locked to 3D object space with polished gold ligand',
    distinguishingFeature: '3D object-space walnut rings invariant under rotation, carved cross-section cavity grain + polished 24K gold ligand',
    thumbnailFile: 'art_04_carved_wood.png',
    swatches: Object.freeze(['#7c4c28', '#442613', '#eab543']),
    background: 'custom',
    backgroundHex: '#171311',
    lighting: 'warm-studio',
    envIntensity: 0.88,
    exposure: 1.04,
    ambientOcclusion: 0.72,
    castShadows: true,
    shadowStrength: 0.55,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -40, elevation: 44, distance: 46, intensity: 1.62, color: '#fff5e4', size: 1.15 },
      { id: 'fill', enabled: true, azimuth: 54, elevation: 6, distance: 50, intensity: 0.55, color: '#e6d2bc', size: 1.50 },
      { id: 'rim', enabled: true, azimuth: 150, elevation: 32, distance: 46, intensity: 1.42, color: '#ffe5bd', size: 1.00 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#8a5832',
      rootColor: '#3f2210',
      tipColor: '#b57b4a',
      roughness: 0.46,
      metalness: 0.0,
      clearcoat: 0.28,
      clearcoatRoughness: 0.26,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#f2bd48',
      rootColor: '#c98e1e',
      tipColor: '#ffe087',
      roughness: 0.14,
      metalness: 0.96,
      clearcoat: 0.42,
      clearcoatRoughness: 0.08,
      atomScale: 0.39,
    }),
    ligandBondsBase: Object.freeze({
      color: '#d9a032',
      secondaryColor: '#f6d27a',
      roughness: 0.18,
      metalness: 0.94,
      clearcoat: 0.36,
      bondRadius: 0.15,
    }),
    characteristicControl: Object.freeze({
      key: 'woodGrainScale',
      label: 'Wood Grain Scale',
      min: 0.4,
      max: 2.8,
      step: 0.1,
      unit: '×',
      defaultValue: 1.15,
      description: 'Controls 3D object-space walnut ring spacing and carved cavity cross-section grain density.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full 3D object-space walnut grain, carved cavity rings & 24K metallic gold reflections',
      webgl2: 'Full 3D object-space wood vertex grain & metallic gold PBR',
      glb: 'Full 3D vertex-baked wood grain & gold metal exported in GLB',
      blender: 'Baked wood vertex colors export cleanly; Blender shader can preserve or override',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'soap-bubble',
    order: 5,
    displayName: '05 · Soap Bubble',
    shortTitle: 'Soap Bubble',
    effectKind: 'soap-bubble',
    tagline: 'Ultra-thin iridescent soap film membrane with water-droplet atoms',
    distinguishingFeature: 'View-angle thin-film interference colors on ultra-thin membrane + refractive water-droplet ligand',
    thumbnailFile: 'art_05_soap_bubble.png',
    swatches: Object.freeze(['#7ce8ff', '#f0a6ff', '#111b33']),
    background: 'custom',
    backgroundHex: '#0a1224',
    lighting: 'dark-jewel',
    envIntensity: 0.46,
    exposure: 0.92,
    ambientOcclusion: 0.12,
    castShadows: false,
    shadowStrength: 0.22,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -38, elevation: 36, distance: 46, intensity: 1.35, color: '#ffcaf2', size: 1.15 },
      { id: 'fill', enabled: true, azimuth: 56, elevation: -12, distance: 52, intensity: 0.85, color: '#78e8ff', size: 1.40 },
      { id: 'rim', enabled: true, azimuth: 148, elevation: 32, distance: 46, intensity: 1.65, color: '#ffe599', size: 1.05 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#cceeff',
      rootColor: '#7be3ff',
      tipColor: '#f5b3ff',
      roughness: 0.02,
      metalness: 0.04,
      ior: 1.33,
      transmission: 0.94,
      thickness: 0.0,
      iridescence: 1.0,
      iridescenceIOR: 1.48,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#e6f8ff',
      rootColor: '#8ad8ff',
      tipColor: '#ffffff',
      roughness: 0.03,
      metalness: 0.0,
      ior: 1.333,
      transmission: 0.94,
      thickness: 1.8,
      attenuationColor: '#67e8f9',
      attenuationDistance: 3.4,
      iridescence: 0.65,
      iridescenceIOR: 1.34,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      atomScale: 0.30,
    }),
    ligandBondsBase: Object.freeze({
      color: '#bae6fd',
      secondaryColor: '#e0f2fe',
      roughness: 0.05,
      metalness: 0.0,
      ior: 1.333,
      transmission: 0.88,
      thickness: 0.8,
      iridescence: 0.45,
      bondRadius: 0.125,
    }),
    characteristicControl: Object.freeze({
      key: 'filmThicknessNm',
      label: 'Film Thickness',
      min: 180,
      max: 720,
      step: 10,
      unit: 'nm',
      defaultValue: 420,
      description: 'Shifts thin-film soap interference spectrum across cyan, magenta, gold, and violet fringes.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full physical thin-film iridescence, Fresnel rim & refractive water droplets',
      webgl2: 'Transparent iridescent sheen approximation (reduced refractive caustics)',
      glb: 'Exports KHR_materials_iridescence + transmission properties',
      blender: 'Base mesh transferred; Cycles thin-film look must be tuned in Blender window',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'living-moss',
    order: 6,
    displayName: '06 · Living Moss',
    shortTitle: 'Living Moss',
    effectKind: 'living-moss',
    tagline: 'Multi-density 3D moss tufts over open forest cavity with botanical bud ligand',
    distinguishingFeature: '3D tufted moss cushions & spores over organic bark-green surface with open cavity + bud atoms & slender stems',
    thumbnailFile: 'art_06_living_moss.png',
    swatches: Object.freeze(['#4f8a2d', '#244717', '#d8b24c']),
    background: 'custom',
    backgroundHex: '#0d1a12',
    lighting: 'warm-studio',
    envIntensity: 0.66,
    exposure: 1.04,
    ambientOcclusion: 0.80,
    castShadows: true,
    shadowStrength: 0.60,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -36, elevation: 48, distance: 46, intensity: 1.58, color: '#fff7de', size: 1.20 },
      { id: 'fill', enabled: true, azimuth: 56, elevation: -8, distance: 52, intensity: 0.46, color: '#78b86a', size: 1.50 },
      { id: 'rim', enabled: true, azimuth: 152, elevation: 34, distance: 46, intensity: 1.55, color: '#c4f299', size: 1.10 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#345e22',
      rootColor: '#1b3511',
      tipColor: '#72b63d',
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.68,
      sheenRoughness: 0.72,
      sheenColor: '#9fdb63',
    }),
    ligandAtomsBase: Object.freeze({
      color: '#e5b84b',
      rootColor: '#a66b1e',
      tipColor: '#fff0a8',
      roughness: 0.42,
      metalness: 0.0,
      sheen: 0.45,
      sheenColor: '#ffe9a3',
      atomScale: 0.29,
    }),
    ligandBondsBase: Object.freeze({
      color: '#5a8c38',
      secondaryColor: '#8ab858',
      roughness: 0.64,
      metalness: 0.0,
      bondRadius: 0.105,
    }),
    characteristicControl: Object.freeze({
      key: 'mossClusterDensity',
      label: 'Moss Tuft Density',
      min: 0.0,
      max: 1.0,
      step: 0.05,
      unit: '%',
      defaultValue: 0.74,
      description: 'Controls multi-density 3D moss cushions and upright spore tufts while keeping the binding cavity unobstructed.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full 3D moss tuft cushions, pocket-open clearance, bud atoms & botanical stems',
      webgl2: 'Full 3D moss tufts & bud-stem geometry in raster PBR',
      glb: 'Exports baked moss tuft & botanical ligand meshes',
      blender: 'Base mesh transferred; Blender native shader overrides WebGPU tuft shading',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'porcelain',
    order: 7,
    displayName: '07 · Porcelain',
    shortTitle: 'Porcelain',
    effectKind: 'porcelain',
    tagline: 'Fine bone-white glazed porcelain with deep cobalt-blue ceramic ligand',
    distinguishingFeature: 'Crisp double-layer ceramic glaze over cool bone-white bisque + hand-painted cobalt-blue glazed ligand',
    thumbnailFile: 'art_07_porcelain.png',
    swatches: Object.freeze(['#f7f9fc', '#1d4ed8', '#1e293b']),
    background: 'custom',
    backgroundHex: '#1a2333',
    lighting: 'sculpted-studio',
    envIntensity: 0.90,
    exposure: 1.02,
    ambientOcclusion: 0.68,
    castShadows: true,
    shadowStrength: 0.56,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -38, elevation: 46, distance: 46, intensity: 1.56, color: '#ffffff', size: 0.92 },
      { id: 'fill', enabled: true, azimuth: 56, elevation: 10, distance: 52, intensity: 0.62, color: '#dbeafe', size: 1.45 },
      { id: 'rim', enabled: true, azimuth: 150, elevation: 30, distance: 48, intensity: 1.48, color: '#e2f1ff', size: 0.88 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#f4f7fb',
      rootColor: '#cfd9e6',
      tipColor: '#ffffff',
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.52,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#1b47b8',
      rootColor: '#0e2873',
      tipColor: '#487bf0',
      roughness: 0.16,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      atomScale: 0.30,
    }),
    ligandBondsBase: Object.freeze({
      color: '#2558d4',
      secondaryColor: '#93c5fd',
      roughness: 0.14,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      bondRadius: 0.15,
    }),
    characteristicControl: Object.freeze({
      key: 'glazeSheen',
      label: 'Ceramic Glaze Depth',
      min: 0.0,
      max: 1.0,
      step: 0.05,
      unit: '%',
      defaultValue: 0.88,
      description: 'Controls secondary clearcoat glaze reflection and subtle celadon/cobalt ceramic rim contrast.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full dual-lobe glazed porcelain clearcoat, fine crazing micro-detail & cobalt ceramic ligand',
      webgl2: 'Full PBR clearcoat glaze and cobalt ceramic highlights',
      glb: 'Full GLB PBR clearcoat + ceramic tint export',
      blender: 'Matches well with Blender Porcelain look',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'crystal-cave',
    order: 8,
    displayName: '08 · Crystal Cave',
    shortTitle: 'Crystal Cave',
    effectKind: 'crystal-cave',
    tagline: 'Faceted amethyst crystal clusters surrounding an open pocket with diamond ligand',
    distinguishingFeature: 'Sharp faceted 3D amethyst prism clusters (open pocket) + high-IOR dispersive faceted diamond ligand',
    thumbnailFile: 'art_08_crystal_cave.png',
    swatches: Object.freeze(['#7c3aed', '#c4b5fd', '#eef9ff']),
    background: 'custom',
    backgroundHex: '#100a1f',
    lighting: 'dark-jewel',
    envIntensity: 1.15,
    exposure: 1.08,
    ambientOcclusion: 0.56,
    castShadows: true,
    shadowStrength: 0.54,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -34, elevation: 44, distance: 46, intensity: 1.75, color: '#f5f0ff', size: 0.82 },
      { id: 'fill', enabled: true, azimuth: 58, elevation: -8, distance: 50, intensity: 0.56, color: '#a78bfa', size: 1.35 },
      { id: 'rim', enabled: true, azimuth: 152, elevation: 34, distance: 46, intensity: 2.05, color: '#e9d5ff', size: 0.78 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#6e3bc7',
      rootColor: '#2c1159',
      tipColor: '#c4a1ff',
      roughness: 0.14,
      metalness: 0.08,
      ior: 1.54,
      clearcoat: 0.92,
      clearcoatRoughness: 0.05,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#f5fbff',
      rootColor: '#cceeff',
      tipColor: '#ffffff',
      roughness: 0.02,
      metalness: 0.0,
      ior: 2.40,
      transmission: 0.94,
      thickness: 2.2,
      dispersion: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.01,
      atomScale: 0.30,
    }),
    ligandBondsBase: Object.freeze({
      color: '#d8f0ff',
      secondaryColor: '#ffffff',
      roughness: 0.05,
      metalness: 0.20,
      ior: 2.1,
      transmission: 0.72,
      clearcoat: 1.0,
      bondRadius: 0.13,
    }),
    characteristicControl: Object.freeze({
      key: 'crystalFacetScale',
      label: 'Crystal Protrusion Scale',
      min: 0.3,
      max: 1.8,
      step: 0.05,
      unit: '×',
      defaultValue: 0.95,
      description: 'Controls height and size of faceted 3D amethyst crystal clusters sprouting outside the binding cavity.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full 3D faceted amethyst crystal clusters & dispersive diamond-IOR ligand',
      webgl2: 'Full 3D crystal cluster geometry & faceted glossy highlights (reduced prism dispersion)',
      glb: 'Exports baked crystal protrusion & faceted ligand meshes',
      blender: 'Base + crystal meshes transfer; Cycles glass dispersion available in Blender window',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'neon',
    order: 9,
    displayName: '09 · Neon',
    shortTitle: 'Neon',
    effectKind: 'neon',
    tagline: 'Smoky dark translucent protein shell with controlled emissive neon ligand',
    distinguishingFeature: 'Controlled non-clipped cyan/magenta emissive neon ligand with distinct bond cores inside smoky dark body',
    thumbnailFile: 'art_09_neon.png',
    swatches: Object.freeze(['#182236', '#00e5ff', '#ff3ea5']),
    background: 'custom',
    backgroundHex: '#050812',
    lighting: 'dark-jewel',
    envIntensity: 0.48,
    exposure: 1.02,
    ambientOcclusion: 0.38,
    castShadows: false,
    shadowStrength: 0.35,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -38, elevation: 40, distance: 48, intensity: 0.95, color: '#8ad8ff', size: 1.20 },
      { id: 'fill', enabled: true, azimuth: 56, elevation: -12, distance: 52, intensity: 0.42, color: '#6b3fa0', size: 1.50 },
      { id: 'rim', enabled: true, azimuth: 156, elevation: 30, distance: 46, intensity: 1.55, color: '#38bdf8', size: 0.95 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#1b273d',
      rootColor: '#0e1526',
      tipColor: '#2c4166',
      roughness: 0.22,
      metalness: 0.10,
      ior: 1.42,
      transmission: 0.74,
      thickness: 2.4,
      attenuationColor: '#1e3a8a',
      attenuationDistance: 4.0,
      clearcoat: 0.65,
      clearcoatRoughness: 0.12,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#00d4ff',
      rootColor: '#00b4d8',
      tipColor: '#ff48b0',
      emissive: '#00d4ff',
      emissiveIntensity: 1.05,
      roughness: 0.16,
      metalness: 0.0,
      atomScale: 0.28,
    }),
    ligandBondsBase: Object.freeze({
      color: '#ff48b0',
      secondaryColor: '#22eeff',
      emissive: '#ff2e97',
      emissiveIntensity: 1.20,
      roughness: 0.20,
      metalness: 0.0,
      bondRadius: 0.12,
    }),
    characteristicControl: Object.freeze({
      key: 'neonGlowIntensity',
      label: 'Neon Glow Intensity',
      min: 0.4,
      max: 2.8,
      step: 0.1,
      unit: '×',
      defaultValue: 1.45,
      description: 'Controls emissive neon radiance on ligand atoms and luminous bond cores without clipping detail.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full path-traced emissive bounce lighting on smoky translucent shell + crisp neon cores',
      webgl2: 'Translucent dark shell with emissive ligand (no GI light bounce)',
      glb: 'Exports emissive PBR material factors',
      blender: 'Base mesh transferred; Cycles emissive GI supported via Blender window',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'plush',
    order: 10,
    displayName: '10 · Plush',
    shortTitle: 'Plush',
    effectKind: 'plush',
    tagline: 'Brushed directional plush pile with stitched fabric panel seams and stuffed atoms',
    distinguishingFeature: 'Longer combed directional plush pile + raised stitched fabric panel seams & quilted ligand atoms (distinct from Fur)',
    thumbnailFile: 'art_10_plush.png',
    swatches: Object.freeze(['#47699e', '#f59ab8', '#f8fafc']),
    background: 'custom',
    backgroundHex: '#151b2b',
    lighting: 'warm-studio',
    envIntensity: 0.70,
    exposure: 1.04,
    ambientOcclusion: 0.72,
    castShadows: true,
    shadowStrength: 0.50,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -36, elevation: 44, distance: 46, intensity: 1.48, color: '#fff4e6', size: 1.35 },
      { id: 'fill', enabled: true, azimuth: 56, elevation: -6, distance: 52, intensity: 0.56, color: '#b4c8eb', size: 1.60 },
      { id: 'rim', enabled: true, azimuth: 150, elevation: 32, distance: 46, intensity: 1.45, color: '#ffd9eb', size: 1.15 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#46689c',
      rootColor: '#253c63',
      tipColor: '#7ea4db',
      seamColor: '#e8effa',
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.94,
      sheenRoughness: 0.42,
      sheenColor: '#b9d4fa',
    }),
    ligandAtomsBase: Object.freeze({
      color: '#f28eb0',
      rootColor: '#c45379',
      tipColor: '#ffc4d9',
      seamColor: '#fff5f8',
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.88,
      sheenRoughness: 0.45,
      sheenColor: '#ffd9e6',
      atomScale: 0.33,
    }),
    ligandBondsBase: Object.freeze({
      color: '#f4c66a',
      secondaryColor: '#fff0cc',
      roughness: 0.78,
      metalness: 0.0,
      sheen: 0.70,
      sheenColor: '#fff4d6',
      bondRadius: 0.165,
    }),
    characteristicControl: Object.freeze({
      key: 'plushSeamDensity',
      label: 'Plush Pile & Stitch Density',
      min: 0.0,
      max: 1.0,
      step: 0.05,
      unit: '%',
      defaultValue: 0.72,
      description: 'Controls combed directional plush pile density and stitched fabric seam ribs across panels and stuffed atoms.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full directional plush pile, 3D stitched panel seams & quilted ligand cushions + OIDN',
      webgl2: 'Full 3D plush pile & stitched seam geometry in raster PBR',
      glb: 'Exports plush pile & stitch meshes as GLB geometry',
      blender: 'Base mesh transferred; Blender native LookRecipe replaces procedural plush shaders',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'lava',
    order: 11,
    displayName: '11 · Lava',
    shortTitle: 'Lava',
    effectKind: 'lava',
    tagline: 'Cooled dark basalt volcanic crust with incandescent magma cracks and glowing bonds',
    distinguishingFeature: 'Surface-locked molten magma fissure network in crevices, dark porous basalt crust, and incandescent ligand',
    thumbnailFile: 'art_11_lava.png',
    swatches: Object.freeze(['#242224', '#ff5400', '#ffbe0b']),
    background: 'custom',
    backgroundHex: '#0d090a',
    lighting: 'dark-jewel',
    envIntensity: 0.44,
    exposure: 1.02,
    ambientOcclusion: 0.76,
    castShadows: true,
    shadowStrength: 0.62,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -35, elevation: 44, distance: 46, intensity: 1.15, color: '#ffd9bf', size: 1.05 },
      { id: 'fill', enabled: true, azimuth: 52, elevation: -14, distance: 50, intensity: 0.48, color: '#ff6e2b', size: 1.40 },
      { id: 'rim', enabled: true, azimuth: 152, elevation: 28, distance: 46, intensity: 1.60, color: '#ff9b47', size: 1.00 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#262326',
      rootColor: '#121012',
      tipColor: '#ff5208',
      roughness: 0.88,
      metalness: 0.04,
      emissive: '#ff4800',
      emissiveIntensity: 0.0,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#e0faff',
      rootColor: '#0284c7',
      tipColor: '#ffffff',
      emissive: '#38e8ff',
      emissiveIntensity: 1.35,
      roughness: 0.16,
      metalness: 0.08,
      clearcoat: 0.85,
      atomScale: 0.30,
    }),
    ligandBondsBase: Object.freeze({
      color: '#7dd3fc',
      secondaryColor: '#e0faff',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.25,
      roughness: 0.18,
      metalness: 0.10,
      bondRadius: 0.15,
    }),
    characteristicControl: Object.freeze({
      key: 'lavaCrackGlow',
      label: 'Magma Crack Radiance',
      min: 0.2,
      max: 2.4,
      step: 0.1,
      unit: '×',
      defaultValue: 1.35,
      description: 'Controls incandescent magma vein radiance along basalt crevices and molten ligand glow.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full dark basalt crust, 3D glowing magma veins with GI bounce & molten ligand',
      webgl2: 'Full basalt + emissive magma crack veins (without path-traced GI spill)',
      glb: 'Exports basalt + emissive magma vein geometry',
      blender: 'Base mesh transferred; Blender emissive shader tuning available in Blender window',
      mdVideo: 'Supported per frame',
    }),
  }),
  Object.freeze({
    id: 'origami',
    order: 12,
    displayName: '12 · Origami',
    shortTitle: 'Origami',
    effectKind: 'origami',
    tagline: 'Matte folded-paper facets and crisp crease shadows with folded atoms & ribbon bonds',
    distinguishingFeature: 'Flat-shaded creased paper facets with matte pulp grain, sharp fold shadows, polygonal paper atoms & flat ribbon bonds',
    thumbnailFile: 'art_12_origami.png',
    swatches: Object.freeze(['#f2ece1', '#18A595', '#e86842']),
    background: 'custom',
    backgroundHex: '#1b2638',
    lighting: 'sculpted-studio',
    envIntensity: 0.78,
    exposure: 1.04,
    ambientOcclusion: 0.66,
    castShadows: true,
    shadowStrength: 0.62,
    lightRig: makeArtisticLightRig([
      { id: 'key', enabled: true, azimuth: -42, elevation: 46, distance: 46, intensity: 1.62, color: '#fff9ef', size: 0.86 },
      { id: 'fill', enabled: true, azimuth: 56, elevation: 12, distance: 52, intensity: 0.52, color: '#dbe8f8', size: 1.45 },
      { id: 'rim', enabled: true, azimuth: 148, elevation: 30, distance: 46, intensity: 1.38, color: '#ffffff', size: 0.90 },
    ]),
    defaultVisibility: Object.freeze({
      surface: true,
      cartoon: false,
      pocket: false,
      ligand: true,
      crystalLigand: false,
      hbonds: false,
      metals: true,
    }),
    surfaceBase: Object.freeze({
      color: '#f2ece0',
      rootColor: '#d9d0c0',
      tipColor: '#faf6ee',
      roughness: 0.94,
      metalness: 0.0,
      flatShading: true,
    }),
    ligandAtomsBase: Object.freeze({
      color: '#e86842',
      rootColor: '#18a595',
      tipColor: '#f4b63d',
      roughness: 0.90,
      metalness: 0.0,
      flatShading: true,
      atomScale: 0.44,
    }),
    ligandBondsBase: Object.freeze({
      color: '#18a595',
      secondaryColor: '#f4b63d',
      roughness: 0.90,
      metalness: 0.0,
      flatShading: true,
      bondRadius: 0.17,
    }),
    characteristicControl: Object.freeze({
      key: 'origamiFoldScale',
      label: 'Paper Fold Scale',
      min: 0.4,
      max: 2.0,
      step: 0.1,
      unit: '×',
      defaultValue: 1.0,
      description: 'Controls facet coarseness, sharp fold crease bevels, and paper-ribbon geometry across protein and ligand.',
    }),
    capabilities: Object.freeze({
      webgpu: 'Full creased flat-shaded origami facets, matte paper grain, polyhedral atoms & folded ribbon bonds',
      webgl2: 'Full flat-shaded origami facets & ribbon bonds in raster PBR',
      glb: 'Exports creased flat-shaded meshes & folded ribbon bonds cleanly',
      blender: 'Faceted origami geometry exports cleanly to Blender',
      mdVideo: 'Supported per frame',
    }),
  }),
]);

export const ARTISTIC_STYLE_MAP = Object.freeze(
  Object.fromEntries(ARTISTIC_STYLES.map((s) => [s.id, s]))
);

export function getArtisticStyleDef(styleId) {
  const key = String(styleId || '').trim().toLowerCase();
  return ARTISTIC_STYLE_MAP[key] || ARTISTIC_STYLES[0];
}

function clampFinite(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeHex(val, fallback) {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
      const r = trimmed[1];
      const g = trimmed[2];
      const b = trimmed[3];
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
  }
  return String(fallback || '#18a595').toLowerCase();
}

export function createDefaultTargetSettings(targetId, styleId = 'fur-wool') {
  const style = getArtisticStyleDef(styleId);
  if (targetId === 'proteinSurface') {
    return {
      enabled: true,
      colorSource: 'artistic', // 'artistic' | 'scientific'
      rootColor: normalizeHex(style.surfaceBase?.rootColor || style.surfaceBase?.color, '#073c38'),
      tipColor: normalizeHex(style.surfaceBase?.tipColor || style.surfaceBase?.color, '#26c4b1'),
      fiberLength: FUR_CONTROL_SPECS.fiberLength.defaultProtein,
      density: FUR_CONTROL_SPECS.density.defaultProtein,
      thickness: FUR_CONTROL_SPECS.thickness.defaultProtein,
      curl: FUR_CONTROL_SPECS.curl.defaultProtein,
      clumping: FUR_CONTROL_SPECS.clumping.defaultProtein,
      fuzziness: FUR_CONTROL_SPECS.fuzziness.defaultProtein,
    };
  }
  if (targetId === 'ligandAtoms') {
    return {
      enabled: true,
      colorSource: 'artistic',
      rootColor: normalizeHex(style.ligandAtomsBase?.rootColor || style.ligandAtomsBase?.color, '#d45a34'),
      tipColor: normalizeHex(style.ligandAtomsBase?.tipColor || style.ligandAtomsBase?.color, '#ffbe9c'),
      fiberLength: FUR_CONTROL_SPECS.fiberLength.defaultLigand * 0.56,
      density: FUR_CONTROL_SPECS.density.defaultLigand,
      thickness: FUR_CONTROL_SPECS.thickness.defaultLigand,
      curl: 0.86,
      clumping: 0.50,
      fuzziness: 0.36,
    };
  }
  return {
    enabled: true,
    colorSource: 'artistic',
    rootColor: normalizeHex(style.ligandBondsBase?.color, '#ff7540'),
    tipColor: normalizeHex(style.ligandBondsBase?.secondaryColor || style.ligandBondsBase?.color, '#ffb58c'),
    yarnTwist: 2.2,
    yarnStrands: style.ligandBondsBase?.yarnStrands ?? 3,
    thickness: 0.088,
    density: 1.0,
  };
}

export function createDefaultStyleParams() {
  const params = {};
  for (const s of ARTISTIC_STYLES) {
    if (s.characteristicControl?.key) {
      params[s.characteristicControl.key] = s.characteristicControl.defaultValue;
    }
  }
  return params;
}

export function createDefaultArtisticProfile(styleId = 'fur-wool') {
  const style = getArtisticStyleDef(styleId);
  return {
    version: STUDIO_MODE_VERSION,
    subMode: 'presets', // 'presets' | 'freestyle'
    styleId: style.id,
    quality: 'balanced',
    seed: 42,
    linkTargets: false,
    targets: {
      proteinSurface: createDefaultTargetSettings('proteinSurface', style.id),
      ligandAtoms: createDefaultTargetSettings('ligandAtoms', style.id),
      ligandBonds: createDefaultTargetSettings('ligandBonds', style.id),
    },
    wind: {
      enabled: false,
      strength: FUR_CONTROL_SPECS.windStrength.defaultValue,
      speed: FUR_CONTROL_SPECS.windSpeed.defaultValue,
      directionDeg: FUR_CONTROL_SPECS.windDirectionDeg.defaultValue,
      phaseSec: 0,
    },
    styleParams: createDefaultStyleParams(),
    background: style.background || 'custom',
    backgroundHex: normalizeHex(style.backgroundHex, '#0b1a36'),
    lighting: style.lighting || 'dark-jewel',
    ambientOcclusion: style.ambientOcclusion ?? 0.78,
    castShadows: style.castShadows !== false,
    shadowStrength: style.shadowStrength ?? 0.58,
    lightRig: style.lightRig
      ? {
          enabled: Boolean(style.lightRig.enabled),
          templateId: style.lightRig.templateId || 'artistic-custom',
          lights: style.lightRig.lights.map((l) => ({ ...l })),
        }
      : null,
    includeLabels: false,
    carveLigandCavity: false,
    dofEnabled: false,
    dofFStop: 5.6,
    componentVisibility: { ...style.defaultVisibility },
    userTouchedVisibility: false,
    manualComponentOverrides: {},
    freestyle: null,
    legacyPresetId: null,
    legacyCinematicBackup: null,
  };
}

export function normalizeArtisticProfile(raw, fallbackStyleId = 'fur-wool') {
  const baseStyle = getArtisticStyleDef(raw?.styleId || fallbackStyleId);
  const def = createDefaultArtisticProfile(baseStyle.id);
  if (!raw || typeof raw !== 'object') return def;

  const qualityKey = String(raw.quality || def.quality).trim().toLowerCase();
  const quality = ARTISTIC_QUALITY_LEVELS[qualityKey] ? qualityKey : def.quality;

  const seedRaw = Number(raw.seed);
  const seed = Number.isFinite(seedRaw) ? Math.max(0, Math.min(999999, Math.trunc(seedRaw))) : def.seed;

  const normalizeTarget = (tid) => {
    const dt = def.targets[tid];
    const rt = raw.targets && typeof raw.targets === 'object' ? raw.targets[tid] : null;
    if (!rt || typeof rt !== 'object') return { ...dt };
    const colorSource = rt.colorSource === 'scientific' ? 'scientific' : 'artistic';
    if (tid === 'ligandBonds') {
      return {
        enabled: rt.enabled !== undefined ? Boolean(rt.enabled) : dt.enabled,
        colorSource,
        rootColor: normalizeHex(rt.rootColor, dt.rootColor),
        tipColor: normalizeHex(rt.tipColor, dt.tipColor),
        yarnTwist: clampFinite(rt.yarnTwist, FUR_CONTROL_SPECS.yarnTwist.min, FUR_CONTROL_SPECS.yarnTwist.max, dt.yarnTwist),
        yarnStrands: Math.round(clampFinite(rt.yarnStrands, 2, 3, dt.yarnStrands)),
        thickness: clampFinite(rt.thickness, 0.025, 0.14, dt.thickness),
        density: clampFinite(rt.density, 0.0, 1.5, dt.density),
      };
    }
    return {
      enabled: rt.enabled !== undefined ? Boolean(rt.enabled) : dt.enabled,
      colorSource,
      rootColor: normalizeHex(rt.rootColor, dt.rootColor),
      tipColor: normalizeHex(rt.tipColor, dt.tipColor),
      fiberLength: clampFinite(rt.fiberLength, FUR_CONTROL_SPECS.fiberLength.min, FUR_CONTROL_SPECS.fiberLength.max, dt.fiberLength),
      density: clampFinite(rt.density, FUR_CONTROL_SPECS.density.min, FUR_CONTROL_SPECS.density.max, dt.density),
      thickness: clampFinite(rt.thickness, FUR_CONTROL_SPECS.thickness.min, FUR_CONTROL_SPECS.thickness.max, dt.thickness),
      curl: clampFinite(rt.curl, FUR_CONTROL_SPECS.curl.min, FUR_CONTROL_SPECS.curl.max, dt.curl),
      clumping: clampFinite(rt.clumping, FUR_CONTROL_SPECS.clumping.min, FUR_CONTROL_SPECS.clumping.max, dt.clumping),
      fuzziness: clampFinite(rt.fuzziness, FUR_CONTROL_SPECS.fuzziness.min, FUR_CONTROL_SPECS.fuzziness.max, dt.fuzziness),
    };
  };

  const rw = raw.wind && typeof raw.wind === 'object' ? raw.wind : {};
  const wind = {
    enabled: Boolean(rw.enabled),
    strength: clampFinite(rw.strength, 0.0, 1.0, def.wind.strength),
    speed: clampFinite(rw.speed, 0.2, 3.0, def.wind.speed),
    directionDeg: ((Number.isFinite(Number(rw.directionDeg)) ? Number(rw.directionDeg) : def.wind.directionDeg) % 360 + 360) % 360,
    phaseSec: Number.isFinite(Number(rw.phaseSec)) ? Math.max(0, Number(rw.phaseSec)) : 0,
  };

  const styleParams = createDefaultStyleParams();
  if (raw.styleParams && typeof raw.styleParams === 'object') {
    for (const s of ARTISTIC_STYLES) {
      const ctrl = s.characteristicControl;
      if (!ctrl) continue;
      if (raw.styleParams[ctrl.key] !== undefined) {
        styleParams[ctrl.key] = clampFinite(raw.styleParams[ctrl.key], ctrl.min, ctrl.max, ctrl.defaultValue);
      }
    }
  }
  // Keep proteinSurface.fiberLength and styleParams.fiberLength synchronized when Fur is active.
  const proteinTarget = normalizeTarget('proteinSurface');
  if (raw.styleParams?.fiberLength !== undefined && raw.targets?.proteinSurface?.fiberLength === undefined) {
    proteinTarget.fiberLength = styleParams.fiberLength;
  } else {
    styleParams.fiberLength = proteinTarget.fiberLength;
  }

  const visRaw = raw.componentVisibility && typeof raw.componentVisibility === 'object' ? raw.componentVisibility : {};
  const componentVisibility = {
    surface: visRaw.surface !== undefined ? Boolean(visRaw.surface) : def.componentVisibility.surface,
    cartoon: visRaw.cartoon !== undefined ? Boolean(visRaw.cartoon) : def.componentVisibility.cartoon,
    pocket: visRaw.pocket !== undefined ? Boolean(visRaw.pocket) : def.componentVisibility.pocket,
    ligand: visRaw.ligand !== undefined ? Boolean(visRaw.ligand) : def.componentVisibility.ligand,
    crystalLigand: visRaw.crystalLigand !== undefined ? Boolean(visRaw.crystalLigand) : def.componentVisibility.crystalLigand,
    hbonds: visRaw.hbonds !== undefined ? Boolean(visRaw.hbonds) : def.componentVisibility.hbonds,
    metals: visRaw.metals !== undefined ? Boolean(visRaw.metals) : def.componentVisibility.metals,
  };

  let lightRig = def.lightRig;
  if (raw.lightRig && typeof raw.lightRig === 'object' && Array.isArray(raw.lightRig.lights)) {
    const rawTpl =
      typeof raw.lightRig.template === 'string' && raw.lightRig.template
        ? raw.lightRig.template
        : typeof raw.lightRig.templateId === 'string' && raw.lightRig.templateId
          ? raw.lightRig.templateId
          : 'artistic-custom';
    lightRig = {
      enabled: Boolean(raw.lightRig.enabled),
      template: rawTpl,
      lights: raw.lightRig.lights.slice(0, 3).map((l, idx) => {
        const dl = def.lightRig?.lights?.[idx] || { id: idx === 0 ? 'key' : idx === 1 ? 'fill' : 'rim', enabled: true, azimuthDeg: 0, elevationDeg: 30, distance: 1.0, intensity: 1.0, color: '#ffffff', size: 1.0 };
        const az = clampFinite(l?.azimuthDeg ?? l?.azimuth, -180, 180, dl.azimuthDeg ?? dl.azimuth ?? 0);
        const el = clampFinite(l?.elevationDeg ?? l?.elevation, -75, 85, dl.elevationDeg ?? dl.elevation ?? 30);
        const rawDist = Number(l?.distance);
        const dist = Number.isFinite(rawDist)
          ? (rawDist > 2.5 ? clampFinite(rawDist / 46.0, 0.55, 2.0, 1.0) : clampFinite(rawDist, 0.55, 2.0, 1.0))
          : 1.0;
        return {
          id: dl.id,
          enabled: l?.enabled !== undefined ? Boolean(l.enabled) : dl.enabled,
          azimuthDeg: az,
          elevationDeg: el,
          distance: dist,
          intensity: clampFinite(l?.intensity, 0, 3, dl.intensity),
          color: normalizeHex(l?.color, dl.color),
          size: clampFinite(l?.size, 0.35, 2.5, dl.size),
        };
      }),
    };
  }

  const manualComponentOverrides = {};
  if (raw.manualComponentOverrides && typeof raw.manualComponentOverrides === 'object' && !Array.isArray(raw.manualComponentOverrides)) {
    for (const [cid, ov] of Object.entries(raw.manualComponentOverrides)) {
      if (ov && typeof ov === 'object' && !Array.isArray(ov) && Object.keys(ov).length > 0) {
        manualComponentOverrides[cid] = JSON.parse(JSON.stringify(ov));
      }
    }
  }
  const subMode = String(raw.subMode || 'presets').trim().toLowerCase() === 'freestyle' ? 'freestyle' : 'presets';

  return {
    version: STUDIO_MODE_VERSION,
    subMode,
    styleId: baseStyle.id,
    quality,
    seed,
    linkTargets: Boolean(raw.linkTargets),
    targets: {
      proteinSurface: proteinTarget,
      ligandAtoms: normalizeTarget('ligandAtoms'),
      ligandBonds: normalizeTarget('ligandBonds'),
    },
    wind,
    styleParams,
    background: typeof raw.background === 'string' && raw.background ? raw.background : def.background,
    backgroundHex: normalizeHex(raw.backgroundHex, def.backgroundHex),
    lighting: typeof raw.lighting === 'string' && raw.lighting ? raw.lighting : def.lighting,
    ambientOcclusion: clampFinite(raw.ambientOcclusion, 0, 1, def.ambientOcclusion),
    castShadows: raw.castShadows !== undefined ? Boolean(raw.castShadows) : def.castShadows,
    shadowStrength: clampFinite(raw.shadowStrength, 0, 1, def.shadowStrength),
    lightRig,
    includeLabels: raw.includeLabels !== undefined ? Boolean(raw.includeLabels) : def.includeLabels,
    carveLigandCavity: raw.carveLigandCavity !== undefined ? Boolean(raw.carveLigandCavity) : def.carveLigandCavity,
    dofEnabled: raw.dofEnabled !== undefined ? Boolean(raw.dofEnabled) : def.dofEnabled,
    dofFStop: clampFinite(raw.dofFStop, 0.7, 16, def.dofFStop),
    componentVisibility,
    userTouchedVisibility: Boolean(raw.userTouchedVisibility),
    manualComponentOverrides,
    freestyle:
      raw.freestyle && typeof raw.freestyle === 'object' && !Array.isArray(raw.freestyle)
        ? JSON.parse(JSON.stringify(raw.freestyle))
        : null,
    legacyPresetId: typeof raw.legacyPresetId === 'string' && raw.legacyPresetId ? raw.legacyPresetId : null,
    legacyCinematicBackup:
      raw.legacyCinematicBackup && typeof raw.legacyCinematicBackup === 'object'
        ? JSON.parse(JSON.stringify(raw.legacyCinematicBackup))
        : null,
  };
}

/**
 * Applies a chosen Artistic style recipe (01..12) to an existing ArtisticProfile.
 * Coordinates material palette, background, lighting rig, shadows, and optionally visibility.
 */
export function applyArtisticStyleToProfile(profile, styleId, { overrideVisibility = true, preserveLigandVisibility = false, currentLigandVisible = true } = {}) {
  const prev = normalizeArtisticProfile(profile);
  const next = createDefaultArtisticProfile(styleId);
  next.subMode = 'presets';
  next.quality = prev.quality;
  next.seed = prev.seed;
  next.linkTargets = prev.linkTargets;
  next.carveLigandCavity = Boolean(prev.carveLigandCavity);
  next.wind = { ...prev.wind };
  next.legacyCinematicBackup = prev.legacyCinematicBackup;
  next.freestyle = prev.freestyle; // Preserve Freestyle draft for Resume draft
  next.manualComponentOverrides = {};
  next.legacyPresetId = null;

  if (!overrideVisibility) {
    next.componentVisibility = { ...prev.componentVisibility };
    next.userTouchedVisibility = prev.userTouchedVisibility;
  } else if (preserveLigandVisibility) {
    next.componentVisibility.ligand = Boolean(currentLigandVisible);
  }
  return next;
}

/**
 * Computes safe strand and geometry budgets against the live GPU adapter storage limit,
 * surfacing a clear user-facing quality notice if a huge protein must be clamped.
 */
export function resolveArtisticGeometryBudget(
  qualityId = 'balanced',
  { surfaceAreaApprox = 4000, maxStorageBufferBytes = 134217728, renderBackend = 'webgpu', segmentsOverride = null } = {}
) {
  const q = ARTISTIC_QUALITY_LEVELS[String(qualityId || 'balanced').toLowerCase()] || ARTISTIC_QUALITY_LEVELS.balanced;
  const effSegs =
    segmentsOverride != null && Number.isFinite(Number(segmentsOverride))
      ? Math.max(2, Math.min(12, Math.round(Number(segmentsOverride))))
      : q.segmentsPerStrand;
  // Each segment adds 2 vertices and 2 triangles (~120 bytes in BVH storage).
  const bytesPerStrand = Math.max(360, 180 + effSegs * 120);
  const maxSafeBytes =
    renderBackend === 'webgl2'
      ? 24 * 1024 * 1024
      : Math.max(24 * 1024 * 1024, Math.min(96 * 1024 * 1024, Math.floor((Number(maxStorageBufferBytes) || 134217728) * 0.42)));
  const adapterStrandCap = Math.max(8000, Math.floor(maxSafeBytes / bytesPerStrand));

  const clampedProteinMax = Math.min(q.maxProteinStrands, adapterStrandCap);
  const hugeProteinScale = surfaceAreaApprox > 22000 ? Math.max(0.45, Math.sqrt(22000 / surfaceAreaApprox)) : 1.0;
  const effectiveProteinCap = Math.max(6000, Math.round(clampedProteinMax * hugeProteinScale));

  let appliedQuality = q.id;
  let notice = null;
  if (effectiveProteinCap < q.maxProteinStrands * 0.85 || (renderBackend === 'webgl2' && q.id === 'final')) {
    if (renderBackend === 'webgl2' && q.id === 'final') {
      appliedQuality = 'balanced';
      notice = 'WebGL2 fallback active: strand detail capped to Balanced for responsive rendering.';
    } else if (surfaceAreaApprox > 22000) {
      appliedQuality = q.id === 'final' ? 'balanced' : q.id;
      notice = `Large protein surface (~${Math.round(surfaceAreaApprox).toLocaleString()} Å²): capped to ${effectiveProteinCap.toLocaleString()} strands (${appliedQuality}) for GPU stability.`;
    } else if (clampedProteinMax < q.maxProteinStrands) {
      notice = `GPU buffer limit (${Math.round(maxSafeBytes / 1048576)} MiB budget): capped to ${effectiveProteinCap.toLocaleString()} strands.`;
    }
  }

  return {
    requestedQuality: q.id,
    appliedQuality,
    densityMultiplier: q.densityMultiplier,
    segmentsPerStrand: effSegs,
    maxProteinStrands: effectiveProteinCap,
    maxLigandAtomStrands: q.maxLigandAtomStrands,
    maxYarnStrandsPerBond: q.maxYarnStrandsPerBond,
    yarnRadialSegments: q.yarnRadialSegments,
    yarnTubularStepsPerAngstrom: q.yarnTubularStepsPerAngstrom,
    detailMultiplier: q.detailMultiplier,
    estimatedCost: q.estimatedCost,
    notice,
  };
}
