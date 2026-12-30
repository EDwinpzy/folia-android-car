import type { ReplayGainInfo } from '../types';
import type { CarNavigationAudioMode } from '../stores/useCarPlaybackSettingsStore';
import { AUDIO_EQUALIZER_BANDS, type AudioEqualizerSettings } from '../utils/audioEqualizer';
import { readTvNativePlaybackPlugin } from '../tv/services/tvNativePlayback';

// Shared car audio FX parameters and dual-path runtime (Web Audio + Media3) with anti-clipping headroom.

export type CarAudioEffectsParams = {
    eqEnabled: boolean;
    gains: number[];
    headroomDb: number;
    loudnessGainDb: number;
    fadeEnabled: boolean;
};

const PEAKING_Q = 1.41;
const MIN_GAIN_DB = -12;
const MAX_GAIN_DB = 12;
const MIN_LOUDNESS_DB = -12;
const MAX_LOUDNESS_DB = 6;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const dbToLinear = (db: number) => Math.pow(10, db / 20);

export const computeCarAudioHeadroomDb = (eqEnabled: boolean, gains: readonly number[]): number => {
    if (!eqEnabled) return 0;
    let maxPositive = 0;
    for (const gain of gains) {
        if (Number.isFinite(gain) && gain > maxPositive) maxPositive = gain;
    }
    return -maxPositive;
};

export const computeCarAudioEffectsParams = ({
    equalizer,
    loudnessEnabled,
    replayGain,
    fadeEnabled,
}: {
    equalizer: Pick<AudioEqualizerSettings, 'enabled' | 'gains'>;
    loudnessEnabled: boolean;
    replayGain?: ReplayGainInfo | null;
    fadeEnabled: boolean;
}): CarAudioEffectsParams => {
    const gains = AUDIO_EQUALIZER_BANDS.map((_, index) => {
        const raw = equalizer.gains[index] ?? 0;
        return Number.isFinite(raw) ? clamp(raw, MIN_GAIN_DB, MAX_GAIN_DB) : 0;
    });
    const eqEnabled = equalizer.enabled;
    const headroomDb = computeCarAudioHeadroomDb(eqEnabled, gains);
    let loudnessGainDb = 0;
    if (loudnessEnabled) {
        const rawTrackGain = Number(replayGain?.trackGain);
        if (Number.isFinite(rawTrackGain)) {
            loudnessGainDb = clamp(rawTrackGain, MIN_LOUDNESS_DB, MAX_LOUDNESS_DB);
            const peak = Number(replayGain?.trackPeak);
            if (Number.isFinite(peak) && peak > 0) {
                const maxSafeGainDb = -20 * Math.log10(peak);
                loudnessGainDb = Math.min(loudnessGainDb, maxSafeGainDb);
            }
        }
    }
    return {
        eqEnabled,
        gains,
        headroomDb,
        loudnessGainDb,
        fadeEnabled,
    };
};

export const syncCarNativeAudioEffects = (
    params: CarAudioEffectsParams,
    navAudioMode: CarNavigationAudioMode = 'system',
): void => {
    const plugin = readTvNativePlaybackPlugin();
    if (!plugin?.carAudio) return;
    void plugin.carAudio({
        action: 'effects',
        request: 'fx',
        eqEnabled: params.eqEnabled,
        gains: params.gains,
        loudnessGainDb: params.loudnessGainDb,
        fadeEnabled: params.fadeEnabled,
        navAudioMode,
    }).catch(() => undefined);
};

type WebAudioFxGraph = {
    context: AudioContext;
    preGain: GainNode;
    filters: BiquadFilterNode[];
};

const webGraphs = new WeakMap<HTMLAudioElement, WebAudioFxGraph>();

const ensureWebGraph = (audio: HTMLAudioElement): WebAudioFxGraph | null => {
    const existing = webGraphs.get(audio);
    if (existing) return existing;
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
    };
    const AudioContextCtor = win.AudioContext ?? win.webkitAudioContext;
    if (!AudioContextCtor) return null;
    try {
        const context = new AudioContextCtor();
        const source = context.createMediaElementSource(audio);
        const preGain = context.createGain();
        const filters = AUDIO_EQUALIZER_BANDS.map(band => {
            const filter = context.createBiquadFilter();
            filter.type = 'peaking';
            filter.frequency.value = band.frequency;
            filter.Q.value = PEAKING_Q;
            filter.gain.value = 0;
            return filter;
        });
        source.connect(preGain);
        let tail: AudioNode = preGain;
        for (const filter of filters) {
            tail.connect(filter);
            tail = filter;
        }
        tail.connect(context.destination);
        const graph: WebAudioFxGraph = { context, preGain, filters };
        webGraphs.set(audio, graph);
        return graph;
    } catch {
        return null;
    }
};

export const applyCarWebAudioEffects = (
    audio: HTMLAudioElement | null,
    params: CarAudioEffectsParams,
): void => {
    if (!audio) return;
    const needsGraph = params.eqEnabled || Math.abs(params.loudnessGainDb) >= 0.05;
    const graph = needsGraph ? ensureWebGraph(audio) : webGraphs.get(audio) ?? null;
    if (!graph) return;
    const now = graph.context.currentTime;
    const targetLinear = dbToLinear(params.headroomDb + params.loudnessGainDb);
    graph.preGain.gain.setTargetAtTime(targetLinear, now, 0.025);
    graph.filters.forEach((filter, index) => {
        const targetGain = params.eqEnabled ? (params.gains[index] ?? 0) : 0;
        filter.gain.setTargetAtTime(targetGain, now, 0.025);
    });
    if (!audio.paused && graph.context.state === 'suspended') {
        void graph.context.resume().catch(() => undefined);
    }
};
