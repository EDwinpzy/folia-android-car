import { beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/onlineMusic/kugouBridgeRefusal.test.ts
// 内置桥（安卓车机）返回结构化拒绝原因时：不轮询无意义的音质、不误报为「未返回音频」，并能区分登录与会员。

const requestMock = vi.hoisted(() => vi.fn());
const legacyMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/onlineMusic/kugou/kugouTransport', async importOriginal => ({
    ...await importOriginal<typeof import('@/services/onlineMusic/kugou/kugouTransport')>(),
    getKugouTransportAvailability: () => ({ configured: true }),
    hasKugouAuthenticatedSearchSession: () => true,
    requestKugou: requestMock,
    requestKugouLegacyPlayInfo: legacyMock,
}));

import { raceKGPlayTasks } from '../../../src/nativeBridge/api/kugou.js';
import { kugouProvider, normalizeKugouSong } from '@/services/onlineMusic/kugou/kugouProvider';
import { describeKugouFailure } from '@/services/onlineMusic/kugou/kugouFailure';
import { noteOnlineFailure, onlineFailureOf, stopsPlayback } from '@/services/onlineMusic/failure/onlineFailureCase';
import { onlineFailureMessage } from '@/services/onlineMusic/failure/onlineFailureTexts';
import zh from '@/i18n/locales/zh-CN';

const zhT = (key: string, values?: Record<string, string | number>) => {
    const text = key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], zh);
    return (typeof text === 'string' ? text : key)
        .replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ''));
};

const song = () => normalizeKugouSong({
    FileHash: 'b33246241a04d565d904dff522c98d2a',
    SongName: '爱意藏风里',
    AlbumID: '108021820',
    album_audio_id: '693613429',
});

describe('kugou built-in bridge refusal', () => {
    beforeEach(() => {
        requestMock.mockReset();
        legacyMock.mockReset();
    });

    it('tries hash-only and standard fallback before reporting LOGIN_REQUIRED when all fail', async () => {
        requestMock.mockResolvedValue({
            status: 1, error_code: 20027, playable: false, error: 'LOGIN_REQUIRED', loggedIn: false,
            message: '酷狗会员歌曲需要登录后播放', data: { play_url: '' },
        });
        legacyMock.mockResolvedValue({ status: 0, errcode: 0, error: '需要付费' });

        const thrown = await kugouProvider.playback!.getAudioSource(song(), 'high').catch((e: unknown) => e);

        expect(requestMock).toHaveBeenCalledTimes(5);
        expect(requestMock.mock.calls[1][1]).toMatchObject({ album_id: '', album_audio_id: '' });
        expect(legacyMock).toHaveBeenCalledTimes(1);

        const detail = describeKugouFailure('audio', thrown);
        expect(detail).toMatchObject({ case: 'sign-in-needed', code: 'LOGIN_REQUIRED', signedOut: true });
        const shown = onlineFailureOf({ operation: 'audio', providerId: 'kugou', signedOut: true }, { error: thrown });
        expect(shown.case).toBe('sign-in-needed');
        expect(stopsPlayback(shown)).toBe(true);
        const message = onlineFailureMessage(shown, zhT);
        expect(message.title).toBe('登录酷狗后播放');
        expect(message.title).not.toContain('未返回音频');
    });

    it('still plays a free song when hash-only succeeds after metadata album_id was refused', async () => {
        requestMock
            .mockResolvedValueOnce({
                status: 1, error_code: 20027, error: 'LOGIN_REQUIRED', loggedIn: false, data: { play_url: '' },
            })
            .mockResolvedValueOnce({
                status: 1, error_code: 0, data: { play_url: 'https://sharefs.kugou.com/free.mp3' },
            });

        const source = await kugouProvider.playback!.getAudioSource(song(), 'high');

        expect(source?.url).toBe('https://sharefs.kugou.com/free.mp3');
        expect(requestMock).toHaveBeenCalledTimes(2);
        expect(legacyMock).not.toHaveBeenCalled();
    });

    it('tries lower quality fallback after VIP_REQUIRED and only reports subscription when all qualities fail', async () => {
        requestMock.mockResolvedValue({
            status: 1, error_code: 20027, playable: false, error: 'VIP_REQUIRED', reason: 'vip_required',
            loggedIn: true, isVip: false, trackerStatus: 2, message: '酷狗会员歌曲取链失败', data: { play_url: '' },
        });

        const thrown = await kugouProvider.playback!.getAudioSource(song(), 'high').catch((e: unknown) => e);

        // high (metadata + hash-only), standard (metadata + hash-only) and collection context are all given a chance
        expect(requestMock).toHaveBeenCalledTimes(5);
        expect(legacyMock).not.toHaveBeenCalled();
        const shown = onlineFailureOf({ operation: 'audio', providerId: 'kugou' }, { error: thrown });
        expect(shown.case).toBe('subscription-required');
        expect(onlineFailureMessage(shown, zhT).title).toBe('酷狗需要会员才能播放');
    });

    it('plays 128k standard audio when a VIP-only high quality is refused', async () => {
        requestMock
            .mockResolvedValueOnce({
                status: 1, error_code: 20027, error: 'VIP_REQUIRED', reason: 'vip_required', loggedIn: true, isVip: false, data: { play_url: '' },
            })
            .mockResolvedValueOnce({
                status: 1, error_code: 20027, error: 'VIP_REQUIRED', reason: 'vip_required', loggedIn: true, isVip: false, data: { play_url: '' },
            })
            .mockResolvedValueOnce({
                status: 1, error_code: 0, data: { play_url: 'https://sharefs.kugou.com/std128.mp3' },
            });

        const source = await kugouProvider.playback!.getAudioSource(song(), 'high');

        expect(source?.url).toBe('https://sharefs.kugou.com/std128.mp3');
        expect(source?.quality).toBe('standard');
        expect(requestMock).toHaveBeenCalledTimes(3);
    });

    it('records bridge loggedIn even on URL_UNAVAILABLE so legacy paid refusal reports sign-in when signed out', async () => {
        requestMock.mockResolvedValue({
            status: 1, error_code: 20027, error: 'URL_UNAVAILABLE', loggedIn: false, data: { play_url: '' },
        });
        legacyMock.mockResolvedValue({ status: 0, errcode: 0, error: '需要付费' });

        const thrown = await kugouProvider.playback!.getAudioSource(song(), 'high').catch((e: unknown) => e);
        const detail = describeKugouFailure('audio', thrown);
        expect(detail).toMatchObject({ case: 'sign-in-needed', signedOut: true });
        noteOnlineFailure(thrown, detail);
        const shown = onlineFailureOf({ operation: 'audio', providerId: 'kugou' }, { error: thrown });
        expect(onlineFailureMessage(shown, zhT).title).toBe('登录酷狗后播放');
    });

    it('raceKGPlayTasks never lets a null/empty result win over a slower URL and returns null when all miss', async () => {
        const noUrl = (): Promise<null> => Promise.resolve(null);

        const picked = await raceKGPlayTasks(
            [noUrl, () => new Promise(resolve => setTimeout(() => resolve({ url: 'https://ok' }), 10))],
            (result: { url?: string } | null) => (result?.url ? result : null),
        );
        expect(picked).toMatchObject({ url: 'https://ok' });

        const allMissed = await raceKGPlayTasks([noUrl, noUrl], (result: { url?: string } | null) => (result?.url ? result : null));
        expect(allMissed).toBeNull();
    });
});
