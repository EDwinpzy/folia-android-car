import { create } from 'zustand';
import { isCarPlayerTheme, type CarPlayerTheme } from '../types/carPlayerTheme';
import { getStoredString, setStoredString } from './storagePrimitives';

// Car themes are independent of the TV and desktop visualizer preferences.
const CAR_PLAYER_THEME_KEY = 'folia_car_player_theme';
const savedTheme = getStoredString(CAR_PLAYER_THEME_KEY, 'focus');

export const useCarPlayerSettingsStore = create<{
    carPlayerTheme: CarPlayerTheme;
    setCarPlayerTheme: (theme: CarPlayerTheme) => void;
}>(set => ({
    carPlayerTheme: isCarPlayerTheme(savedTheme) ? savedTheme : 'focus',
    setCarPlayerTheme: carPlayerTheme => {
        setStoredString(CAR_PLAYER_THEME_KEY, carPlayerTheme);
        set({ carPlayerTheme });
    },
}));
