import { create } from 'zustand';
import { saveCarBackgroundImage } from '../services/carBackgroundImage';
import { isCarPlayerTheme, type CarPlayerTheme } from '../types/carPlayerTheme';
import { DEFAULT_CAR_PLAYER_LOOK, parseCarPlayerLook, type CarPlayerLook } from '../types/carPlayerLook';
import { getStoredJson, getStoredString, setStoredJson, setStoredString } from './storagePrimitives';

// Car themes are independent of the TV and desktop visualizer preferences.
const CAR_PLAYER_THEME_KEY = 'folia_car_player_theme';
const CAR_PLAYER_LOOK_KEY = 'folia_car_player_look';
const savedTheme = getStoredString(CAR_PLAYER_THEME_KEY, 'focus');

export const useCarPlayerSettingsStore = create<{
    carPlayerTheme: CarPlayerTheme;
    setCarPlayerTheme: (theme: CarPlayerTheme) => void;
    carPlayerLook: CarPlayerLook;
    setCarPlayerLook: (look: CarPlayerLook) => void;
    backgroundRevision: number;
    savingBackground: boolean;
    uploadBackground: (file: File) => Promise<boolean>;
}>((set, get) => ({
    carPlayerTheme: isCarPlayerTheme(savedTheme) ? savedTheme : 'focus',
    setCarPlayerTheme: carPlayerTheme => {
        setStoredString(CAR_PLAYER_THEME_KEY, carPlayerTheme);
        set({ carPlayerTheme });
    },
    backgroundRevision: 0,
    savingBackground: false,
    uploadBackground: async file => {
        if (get().savingBackground) return false;
        set({ savingBackground: true });
        try {
            if (!await saveCarBackgroundImage(file)) return false;
            get().setCarPlayerLook({ ...get().carPlayerLook, background: 'custom' });
            set(state => ({ backgroundRevision: state.backgroundRevision + 1 }));
            return true;
        } finally {
            set({ savingBackground: false });
        }
    },
    carPlayerLook: parseCarPlayerLook(getStoredJson<unknown>(CAR_PLAYER_LOOK_KEY, null)) ?? DEFAULT_CAR_PLAYER_LOOK,
    setCarPlayerLook: carPlayerLook => {
        setStoredJson(CAR_PLAYER_LOOK_KEY, carPlayerLook);
        set({ carPlayerLook });
    },
}));
