// Playback dock and background preferences are independent of the lyric theme.
export const CAR_DOCK_STYLES = ['frameless', 'glass'] as const;
export const CAR_BACKGROUNDS = ['theme', 'navy', 'charcoal', 'forest', 'plum', 'custom'] as const;

export type CarDockStyle = typeof CAR_DOCK_STYLES[number];
export type CarBackground = typeof CAR_BACKGROUNDS[number];
export type CarPlayerLook = { dock: CarDockStyle; background: CarBackground };

export const DEFAULT_CAR_PLAYER_LOOK: CarPlayerLook = { dock: 'frameless', background: 'theme' };

export const parseCarPlayerLook = (value: unknown): CarPlayerLook | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const { dock, background } = value as { dock?: unknown; background?: unknown };
    const safeDock = CAR_DOCK_STYLES.find(option => option === dock);
    const safeBackground = CAR_BACKGROUNDS.find(option => option === background);
    return safeDock && safeBackground ? { dock: safeDock, background: safeBackground } : undefined;
};
