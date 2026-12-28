// Each choice applies to the full car playback screen.
export const CAR_PLAYER_PRESETS = ['frameless', 'glass'] as const;

export type CarPlayerPreset = typeof CAR_PLAYER_PRESETS[number];

// Keep the existing setting's shape readable by installations with a saved dock choice.
export type CarPlayerLook = { dock: CarPlayerPreset };

export const parseCarPlayerLook = (value: unknown): CarPlayerLook | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const { dock } = value as { dock?: unknown };
    const preset = CAR_PLAYER_PRESETS.find(option => option === dock);
    return preset ? { dock: preset } : undefined;
};
