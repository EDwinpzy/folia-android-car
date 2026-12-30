import type { OnlineFailure } from '../services/onlineMusic/failure/onlineFailureCase';
import { stopsPlayback } from '../services/onlineMusic/failure/onlineFailureCase';
import type { TvPlayMode } from '../tv/model/tvTypes';

// Limit one chain to three failed tracks, never retry the same slot or wrap an FM batch.
export const carFailureNext = (
    failure: OnlineFailure,
    mode: TvPlayMode,
    fm: boolean,
    length: number,
    failed: readonly number[],
): number | null => {
    if (failed.length >= 3 || length <= failed.length || (!fm && mode === 'single')) return null;
    if (stopsPlayback(failure, true) || ![
        'taken-down', 'no-audio', 'audio-unplayable', 'not-public', 'subscription-required',
        'purchase-required', 'entitlement-required', 'preview-only', 'region-restricted',
    ].includes(failure.case)) return null;
    const index = failed[failed.length - 1];
    if (fm) return index + 1 < length ? index + 1 : null;
    const first = mode === 'shuffle' ? Math.floor(Math.random() * length) : index + 1;
    for (let offset = 0; offset < length; offset++) {
        const candidate = (first + offset) % length;
        if (!failed.includes(candidate)) return candidate;
    }
    return null;
};
