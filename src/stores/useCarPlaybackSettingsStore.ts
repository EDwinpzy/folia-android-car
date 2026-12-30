import { create } from 'zustand';
import { getStoredBoolean, getStoredString, setStoredBoolean, setStoredString } from './storagePrimitives';

// Car-only startup resume and recommend-tab target preferences.
const CAR_AUTO_RESUME_STORAGE_KEY = 'folia_car_auto_resume';
const CAR_RECOMMEND_TARGET_STORAGE_KEY = 'folia_car_recommend_target';

export type CarRecommendTarget = 'guess-you-like' | 'personal-fm' | 'daily';

export const CAR_RECOMMEND_TARGETS: readonly CarRecommendTarget[] = [
    'guess-you-like',
    'personal-fm',
    'daily',
];

const isCarRecommendTarget = (value: string): value is CarRecommendTarget => (
    value === 'guess-you-like' || value === 'personal-fm' || value === 'daily'
);

const readRecommendTarget = (): CarRecommendTarget => {
    const stored = getStoredString(CAR_RECOMMEND_TARGET_STORAGE_KEY, 'guess-you-like');
    return isCarRecommendTarget(stored) ? stored : 'guess-you-like';
};

export const useCarPlaybackSettingsStore = create<{
    autoResumeOnLaunch: boolean;
    recommendTarget: CarRecommendTarget;
    setAutoResumeOnLaunch: (enabled: boolean) => void;
    setRecommendTarget: (target: CarRecommendTarget) => void;
}>(set => ({
    autoResumeOnLaunch: getStoredBoolean(CAR_AUTO_RESUME_STORAGE_KEY, false),
    recommendTarget: readRecommendTarget(),
    setAutoResumeOnLaunch: enabled => {
        setStoredBoolean(CAR_AUTO_RESUME_STORAGE_KEY, enabled);
        set({ autoResumeOnLaunch: enabled });
    },
    setRecommendTarget: target => {
        setStoredString(CAR_RECOMMEND_TARGET_STORAGE_KEY, target);
        set({ recommendTarget: target });
    },
}));
