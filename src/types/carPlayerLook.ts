// Each choice applies to the full car playback screen.
export const CAR_PLAYER_PRESETS = ['vinyl', 'warmCover', 'violetLyrics', 'liquidMesh', 'cinemaFull', 'filmWidescreen'] as const;

export type CarPlayerPreset = typeof CAR_PLAYER_PRESETS[number];

// Keep the existing setting's shape readable by installations with a saved dock choice.
export const CAR_PLAYER_COLORS = ['preset', 'sand', 'rose', 'ice', 'violet'] as const;
export type CarPlayerColor = typeof CAR_PLAYER_COLORS[number];
export type CarPlayerLook = { dock: CarPlayerPreset; color?: CarPlayerColor };

export const parseCarPlayerLook = (value: unknown): CarPlayerLook | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const { dock, color } = value as { dock?: unknown; color?: unknown };
    const preset = dock === 'frameless' ? 'vinyl' : dock === 'glass' ? 'warmCover'
        : CAR_PLAYER_PRESETS.find(option => option === dock);
    if (!preset) return undefined;
    const themeColor = CAR_PLAYER_COLORS.find(option => option === color);
    return themeColor && themeColor !== 'preset' ? { dock: preset, color: themeColor } : { dock: preset };
};
