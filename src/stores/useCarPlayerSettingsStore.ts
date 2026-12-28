import { create } from 'zustand';
import { parseCarPlayerLook, type CarPlayerLook } from '../types/carPlayerLook';
import { getStoredJson, setStoredString } from './storagePrimitives';

// The old choice of dock maps directly to one of the two complete presets.
const CAR_PLAYER_LOOK_KEY = 'folia_car_player_look';

export const useCarPlayerSettingsStore = create<{
    carPlayerLook: CarPlayerLook;
    setCarPlayerLook: (look: CarPlayerLook) => void;
}>(set => ({
    carPlayerLook: parseCarPlayerLook(getStoredJson<unknown>(CAR_PLAYER_LOOK_KEY, null)) ?? { dock: 'frameless' },
    setCarPlayerLook: carPlayerLook => {
        setStoredString(CAR_PLAYER_LOOK_KEY, JSON.stringify(carPlayerLook));
        set({ carPlayerLook });
    },
}));
