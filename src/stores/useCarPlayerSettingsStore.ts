import { create } from 'zustand';
import { parseCarPlayerLook, type CarPlayerLook } from '../types/carPlayerLook';
import { getStoredJson, setStoredString } from './storagePrimitives';

// The old choice of dock maps directly to a supported preset.
const CAR_PLAYER_LOOK_KEY = 'folia_car_player_look';

export const useCarPlayerSettingsStore = create<{
    carPlayerLook: CarPlayerLook;
    setCarPlayerLook: (look: CarPlayerLook) => void;
}>(set => ({
    carPlayerLook: parseCarPlayerLook(getStoredJson<unknown>(CAR_PLAYER_LOOK_KEY, null)) ?? { dock: 'vinyl' },
    setCarPlayerLook: carPlayerLook => {
        const next = parseCarPlayerLook(carPlayerLook) ?? { dock: 'vinyl' };
        setStoredString(CAR_PLAYER_LOOK_KEY, JSON.stringify(next));
        set({ carPlayerLook: next });
    },
}));
