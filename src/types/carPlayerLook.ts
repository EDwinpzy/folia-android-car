// Each choice applies to the full car playback screen.
export const CAR_PLAYER_PRESETS = ['vinyl', 'violetLyrics', 'liquidMesh', 'filmWidescreen'] as const;

export type CarPlayerPreset = typeof CAR_PLAYER_PRESETS[number];

// Keep the existing setting's shape readable by installations with a saved dock choice.
export const CAR_PLAYER_COLORS = ['preset', 'sand', 'rose', 'ice', 'violet'] as const;
export type CarPlayerColor = typeof CAR_PLAYER_COLORS[number];
export const CAR_LIGHTING_MODES = ['preset', 'day', 'night', 'system', 'schedule', 'black'] as const;
export type CarLightingMode = typeof CAR_LIGHTING_MODES[number];
export const CAR_DAY_START = '07:00';
export const CAR_NIGHT_START = '19:00';
export type CarPlayerLook = {
    dock: CarPlayerPreset;
    color?: CarPlayerColor;
    lighting?: CarLightingMode;
    dayStart?: string;
    nightStart?: string;
};

export const parseCarLightingTime = (value: unknown): string | undefined => (
    typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : undefined
);

export const parseCarPlayerLook = (value: unknown): CarPlayerLook | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const data = value as Record<string, unknown>;
    const { dock, color } = data;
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
    const themeColor = CAR_PLAYER_COLORS.find(option => option === color);
    const lighting = CAR_LIGHTING_MODES.find(option => option === data.lighting);
    const dayStart = parseCarLightingTime(data.dayStart);
    const nightStart = parseCarLightingTime(data.nightStart);
    return {
        dock: preset,
        ...(themeColor && themeColor !== 'preset' ? { color: themeColor } : {}),
        ...(lighting && lighting !== 'preset' ? { lighting } : {}),
        ...(dayStart ? { dayStart } : {}),
        ...(nightStart ? { nightStart } : {}),
    };
};
