// The built-in themes available in the car player and in its appearance settings.
export const CAR_PLAYER_THEMES = [
    'focus', 'coast', 'obsidian', 'glacier', 'blueWave', 'deepSea', 'copper', 'tealSpectrum',
] as const;

export type CarPlayerTheme = typeof CAR_PLAYER_THEMES[number];

export const isCarPlayerTheme = (value: unknown): value is CarPlayerTheme =>
    CAR_PLAYER_THEMES.some(theme => theme === value);
