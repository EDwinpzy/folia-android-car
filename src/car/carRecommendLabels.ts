import type { CarRecommendTarget } from '../stores/useCarPlaybackSettingsStore';

// Shared labels for the car recommendation setting and queue.
export const CAR_RECOMMEND_TARGET_LABEL_KEY: Record<CarRecommendTarget, string> = {
    'guess-you-like': 'tv.car.recommendTargetGuessYouLike',
    'personal-fm': 'tv.car.recommendTargetPersonalFm',
    daily: 'tv.car.recommendTargetDaily',
    'personal-exclusive': 'tv.car.recommendTargetPersonalExclusive',
};
