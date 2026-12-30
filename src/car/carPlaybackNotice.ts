import type { TFunction } from 'i18next';
import { onlineFailureMessage } from '../services/onlineMusic/failure/onlineFailureTexts';
import type { TvPlayerModel } from '../tv/model/tvTypes';

// Share short, translated failures across both car screens. Never show raw transport errors.
const failureTitle = (
    player: Pick<TvPlayerModel, 'status' | 'error' | 'recovering' | 'skipSeconds' | 'sourceFailure'>,
    t: TFunction,
): string => {
    if (player.recovering) return t('status.songRetrying');
    if (player.status !== 'error') return '';
    if (player.sourceFailure?.case === 'sign-in-needed' && player.sourceFailure.facts.signedOut) {
        return t('status.songLoginRequired');
    }
    if (player.sourceFailure) {
        const { title, note } = onlineFailureMessage(player.sourceFailure, t);
        return note ? `${title} · ${note}` : title;
    }
    if (player.error === 'local-file-unavailable' || player.error === 'local-record-missing') {
        return t('tv.player.localFileUnavailable');
    }
    return player.error ? t('tv.player.playbackFailed') : t('failure.audioUnplayable');
};

export const carPlaybackNotice = (player: Parameters<typeof failureTitle>[0], t: TFunction) => {
    const title = failureTitle(player, t);
    return player.skipSeconds ? `${title} · ${t('failure.skipCountdown', { seconds: player.skipSeconds })}` : title;
};
