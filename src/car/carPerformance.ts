// src/car/carPerformance.ts
// Automatic performance tiering for car head units; manual preference is retired.

import { removeStoredKey } from '../stores/storagePrimitives';

export type CarPerformanceTier = 'high' | 'balanced' | 'eco';

export const CAR_PERFORMANCE_TIER_KEY = 'folia_car_performance_tier';

export const detectCarHardwareTier = (): CarPerformanceTier => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'balanced';
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return 'eco';
    }
    const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 0;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const memoryGb = typeof memory === 'number' ? memory : 0;
    if ((cores > 0 && cores <= 4) || (memoryGb > 0 && memoryGb <= 4)) {
        return 'eco';
    }
    if (cores >= 8 && (memoryGb === 0 || memoryGb >= 8)) {
        return 'high';
    }
    return 'balanced';
};

export const resolveCarPerformanceTier = (): CarPerformanceTier => detectCarHardwareTier();

export const getCarTargetFps = (tier: CarPerformanceTier = resolveCarPerformanceTier()): number => {
    if (tier === 'high') return 60;
    if (tier === 'eco') return 15;
    return 30;
};

export const applyCarPerformanceAttribute = (tier: CarPerformanceTier = resolveCarPerformanceTier()): void => {
    if (typeof document === 'undefined') return;
    removeStoredKey(CAR_PERFORMANCE_TIER_KEY);
    document.documentElement.dataset.carPerf = tier;
};

// Adjust only the visualizer budget. Sustained slack is required before raising it again.
export const createCarFrameBudget = (maximumFps: number) => {
    const levels = [60, 30, 15, 8].filter(fps => fps <= maximumFps);
    let level = 0;
    let slowFrames = 0;
    let fastFrames = 0;
    return {
        get intervalMs() { return 1000 / (levels[level] ?? 8); },
        observe(drawMs: number, frameMs: number) {
            const interval = 1000 / (levels[level] ?? 8);
            const overloaded = drawMs > interval * 0.45 || frameMs > interval * 1.5;
            slowFrames = overloaded ? slowFrames + 1 : 0;
            const fasterInterval = 1000 / (levels[level - 1] ?? maximumFps);
            fastFrames = !overloaded && drawMs < fasterInterval * 0.2 && frameMs <= fasterInterval * 1.25
                ? fastFrames + 1 : 0;
            if (slowFrames >= 4 && level < levels.length - 1) {
                level += 1;
                slowFrames = 0;
                fastFrames = 0;
            } else if (fastFrames >= 90 && level > 0) {
                level -= 1;
                fastFrames = 0;
            }
        },
    };
};
