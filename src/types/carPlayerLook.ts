// Each choice applies to the full car playback screen.
export const CAR_PLAYER_PRESETS = ['vinyl', 'violetLyrics', 'liquidMesh', 'filmWidescreen'] as const;

export type CarPlayerPreset = typeof CAR_PLAYER_PRESETS[number];

export const CAR_LIQUID_MESH_PALETTES = [
    'classic', 'deepTeal', 'plumMist', 'smokedAmber', 'glacierBlue', 'cedarGreen', 'graphite',
] as const;
export type CarLiquidMeshPalette = typeof CAR_LIQUID_MESH_PALETTES[number];

export const CAR_SPECTRUM_STYLES = [
    'off',
    'neon',
    'mirror',
    'matrix',
    'ribbon',
    'waterfall',
    'stacks',
    'terrain',
    'arches',
    'scope',
    'sparks',
] as const;
export type CarSpectrumStyle = typeof CAR_SPECTRUM_STYLES[number];
export type CarActiveSpectrumStyle = Exclude<CarSpectrumStyle, 'off'>;
export type CarPlayerLook = {
    dock: CarPlayerPreset;
    spectrum?: CarSpectrumStyle;
    liquidMeshPalette?: CarLiquidMeshPalette;
};

export const parseCarPlayerLook = (value: unknown): CarPlayerLook | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const data = value as Record<string, unknown>;
    const { dock } = data;
    const preset = (
        dock === 'frameless'
        || dock === 'glass'
        || dock === 'warmCover'
        || dock === 'cinemaFull'
        || dock === 'driving'
    )
        ? 'vinyl'
        : CAR_PLAYER_PRESETS.find(option => option === dock);
    if (!preset) return undefined;
    const spectrum = CAR_SPECTRUM_STYLES.find(option => option === data.spectrum);
    const liquidMeshPalette = CAR_LIQUID_MESH_PALETTES.find(option => option === data.liquidMeshPalette);
    return {
        dock: preset,
        ...(spectrum ? { spectrum } : {}),
        ...(liquidMeshPalette && liquidMeshPalette !== 'classic' ? { liquidMeshPalette } : {}),
    };
};
