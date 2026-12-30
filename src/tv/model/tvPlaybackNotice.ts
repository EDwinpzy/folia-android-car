// src/tv/model/tvPlaybackNotice.ts
// 车机与电视共用的播放状态/错误提示：把 TvPlayerModel 的失败原因翻成具体可读的标题和可选动作（去登录 / 重试）。

import type { TFunction } from 'i18next';
import { onlineFailureMessage } from '../../services/onlineMusic/failure/onlineFailureTexts';
import type { TvPlayerModel } from './tvTypes';

export type TvPlaybackNoticeAction = 'login' | 'retry' | null;

export type TvPlaybackNotice = {
    title: string;
    note?: string;
    action: TvPlaybackNoticeAction;
};

type NoticePlayer = Pick<TvPlayerModel, 'status' | 'error' | 'sourceFailure' | 'isLyricsLoading' | 'currentSong' | 'lyrics'>;

export const getTvPlaybackErrorNotice = (
    player: Pick<TvPlayerModel, 'status' | 'error' | 'sourceFailure'>,
    t: TFunction,
): TvPlaybackNotice | null => {
    if (player.status !== 'error') return null;
    if (player.sourceFailure) {
        const { title, note } = onlineFailureMessage(player.sourceFailure, t);
        if (player.sourceFailure.case === 'sign-in-needed') {
            return { title, note, action: 'login' };
        }
        if (player.sourceFailure.case === 'subscription-required'
            || player.sourceFailure.case === 'purchase-required'
            || player.sourceFailure.case === 'entitlement-required'
            || player.sourceFailure.case === 'preview-only'
            || player.sourceFailure.case === 'region-restricted') {
            return { title, note, action: null };
        }
        return { title, note, action: 'retry' };
    }
    if (player.error === 'local-file-unavailable' || player.error === 'local-record-missing') {
        return { title: t('status.localFilePlaybackError'), action: null };
    }
    return { title: t('failure.audioUnplayable'), action: 'retry' };
};

export const getTvPlayerStatusText = (player: NoticePlayer, t: TFunction): string => {
    const errorNotice = getTvPlaybackErrorNotice(player, t);
    if (errorNotice) return errorNotice.note ? `${errorNotice.title} · ${errorNotice.note}` : errorNotice.title;
    if (player.status === 'loading') return t('tv.player.loading');
    if (player.currentSong && player.isLyricsLoading) return t('tv.player.lyricsLoading');
    return '';
};
