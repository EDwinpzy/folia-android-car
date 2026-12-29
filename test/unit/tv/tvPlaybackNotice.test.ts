// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { getTvPlaybackErrorNotice, getTvPlayerStatusText } from '@/tv/model/tvPlaybackNotice';
import type { TvPlayerModel } from '@/tv/model/tvTypes';

// test/unit/tv/tvPlaybackNotice.test.ts
// 车机/电视播放页把失败原因显示成人能处理的文案，而不是统一的「播放失败」。

const t = ((key: string, values?: Record<string, string | number>) => {
    const table: Record<string, string> = {
        'tv.player.playbackFailed': '播放失败',
        'tv.player.loading': '正在载入歌曲',
        'tv.player.lyricsLoading': '正在载入歌词…',
        'status.playbackFailed': '播放失败',
        'status.songSubscriptionRequired': '{{provider}}需要会员才能播放',
        'status.songLoginRequired': '登录后才能播放这首歌',
        'status.loginExpired': '登录状态已失效',
        'status.localFilePlaybackError': '无法播放本地文件（文件可能已移动或权限丢失）',
        'failure.signInRequired': '登录{{provider}}后播放',
        'failure.audioUnplayable': '音频无法播放',
        'failure.noAudio': '{{provider}}未返回音频',
        'failure.noteUnknown': '未知错误',
        'failure.noteCheckNetwork': '请检查网络',
        'failure.unreachable': '无法连接{{provider}}',
    };
    return (table[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(values?.[k] ?? ''));
}) as never;

const base = (overrides: Partial<TvPlayerModel>): Pick<TvPlayerModel, 'status' | 'error' | 'sourceFailure'> => ({
    status: 'error',
    error: null,
    ...overrides,
});

describe('TV/car playback error notice', () => {
    it('shows sign-in action and concrete title for a signed-out refusal', () => {
        const notice = getTvPlaybackErrorNotice(base({
            sourceFailure: { case: 'sign-in-needed', operation: 'audio', providerId: 'kugou', facts: { signedOut: true, code: 'LOGIN_REQUIRED' } },
        }), t);
        expect(notice).toEqual({ title: '登录酷狗后播放', note: undefined, action: 'login' });
    });

    it('shows VIP subscription message with no futile retry button', () => {
        const notice = getTvPlaybackErrorNotice(base({
            sourceFailure: { case: 'subscription-required', operation: 'audio', providerId: 'kugou', facts: {} },
        }), t);
        expect(notice?.title).toBe('酷狗需要会员才能播放');
        expect(notice?.action).toBeNull();
    });

    it('shows media decode failure with retry instead of raw browser message', () => {
        const player = base({
            sourceFailure: {
                case: 'audio-unplayable', operation: 'media', providerId: 'kugou',
                facts: { code: '3', message: 'MEDIA_ELEMENT_ERROR: Format error' },
            },
        });
        const notice = getTvPlaybackErrorNotice(player, t);
        expect(notice).toMatchObject({ title: '音频无法播放', action: 'retry' });
        expect(getTvPlayerStatusText({ ...player, currentSong: null, lyrics: null, isLyricsLoading: false }, t)).toContain('音频无法播放');
        expect(getTvPlayerStatusText({ ...player, currentSong: null, lyrics: null, isLyricsLoading: false }, t)).not.toContain('Format error');
    });

    it('labels missing local files and falls back cleanly', () => {
        expect(getTvPlaybackErrorNotice(base({ error: 'local-file-unavailable' }), t)?.title).toContain('本地文件');
        expect(getTvPlaybackErrorNotice(base({}), t)).toMatchObject({ title: '音频无法播放', action: 'retry' });
    });
});
