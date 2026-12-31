import { describe, expect, it } from 'vitest';
import type { SongResult } from '../../../src/types';
import {
    buildTvNativePlaybackIdentity,
    buildTvNativePlaybackPayload,
    resolveTvNativeMediaAction,
    resolveTvNativeMediaActionForTarget,
} from '../../../src/tv/services/tvNativePlayback';

// test/unit/tv/tvNativePlayback.test.ts

const song = {
    id: 42,
    name: '夜航星',
    artists: [{ id: 1, name: '测试歌手' }],
    album: { id: 1, name: '星海', coverUrl: 'https://example.com/cover.jpg' },
    durationMs: 215000,
    sourceRef: { kind: 'online', providerId: 'netease', mediaId: '42' },
} as SongResult;

describe('TV native playback bridge', () => {
    it('builds a TV-owned native session snapshot', () => {
        const payload = buildTvNativePlaybackPayload({
            song,
            queue: [song],
            status: 'playing',
            positionSeconds: 12.4,
            durationSeconds: 215,
            launchTarget: 'car',
        });

        expect(payload).toEqual(expect.objectContaining({
            title: '夜航星',
            artist: '测试歌手',
            album: '星海',
            coverUrl: 'https://example.com/cover.jpg',
            songKey: 'online:netease:42',
            playing: true,
            position: 12400,
            duration: 215000,
            launchTarget: 'car',
            requestNotificationPermission: false,
        }));
        expect(payload?.queue).toEqual([expect.objectContaining({
            index: 0,
            title: '夜航星',
            artist: '测试歌手',
            songKey: 'online:netease:42',
            duration: 215000,
        })]);
    });

    it('keeps absolute queue indices when browsing past the first 300 songs', () => {
        const queue = Array.from({ length: 1000 }, (_, index) => ({ ...song, id: index }));
        const build = (currentIndex: number, positionSeconds: number) => {
            const payload = buildTvNativePlaybackPayload({
                song: queue[currentIndex],
                queue,
                currentIndex,
                status: 'playing',
                positionSeconds,
                durationSeconds: 215,
                launchTarget: 'car',
            });
            if (!payload) throw new Error('Missing native playback payload');
            return payload;
        };
        const middle = build(500, 0);

        expect(middle.queue).toHaveLength(300);
        expect(middle.queue[150].index).toBe(500);
        expect(build(500, 1).queue).toBe(middle.queue);
        expect(build(0, 0).queue[0].index).toBe(0);
        expect(build(999, 0).queue[299].index).toBe(999);
    });

    it('includes lyrics in the payload and identity so late lyrics still sync to widgets', () => {
        const withoutLyrics = buildTvNativePlaybackPayload({
            song,
            status: 'playing',
            positionSeconds: 10,
            durationSeconds: 215,
            lyrics: null,
        })!;
        const withLyrics = buildTvNativePlaybackPayload({
            song,
            status: 'playing',
            positionSeconds: 10,
            durationSeconds: 215,
            lyrics: {
                lines: [
                    { startTime: 1.5, endTime: 4, fullText: '第一句', words: [] },
                    { startTime: 6, endTime: 8, fullText: '第二句', words: [] },
                ],
            },
        })!;

        expect(withoutLyrics.lyricLines).toEqual([]);
        expect(withLyrics.lyricLines).toEqual([[1500, '第一句'], [6000, '第二句']]);
        expect(buildTvNativePlaybackIdentity(withLyrics)).not.toBe(buildTvNativePlaybackIdentity(withoutLyrics));
        expect(buildTvNativePlaybackIdentity(withLyrics)).toBe(buildTvNativePlaybackIdentity(withLyrics));
    });

    it('does not publish or restart the service without a song', () => {
        expect(buildTvNativePlaybackPayload({
            song: null,
            status: 'idle',
            positionSeconds: 0,
            durationSeconds: 0,
        })).toBeNull();
    });

    it('deduplicates unchanged metadata but keeps seek positions distinct', () => {
        const first = buildTvNativePlaybackPayload({
            song,
            status: 'playing',
            positionSeconds: 10,
            durationSeconds: 215,
        })!;
        const second = buildTvNativePlaybackPayload({
            song,
            status: 'playing',
            positionSeconds: 18,
            durationSeconds: 215,
        })!;

        expect(buildTvNativePlaybackIdentity(first)).toBe(buildTvNativePlaybackIdentity(first));
        expect(buildTvNativePlaybackIdentity(first)).not.toBe(buildTvNativePlaybackIdentity(second));
    });

    it('keeps native media actions inside the TV vocabulary', () => {
        expect(resolveTvNativeMediaAction('play')).toBe('play');
        expect(resolveTvNativeMediaAction('pause')).toBe('pause');
        expect(resolveTvNativeMediaAction('toggle')).toBe('toggle');
        expect(resolveTvNativeMediaAction('next')).toBe('next');
        expect(resolveTvNativeMediaAction('previous')).toBe('previous');
        expect(resolveTvNativeMediaAction('stop')).toBe('stop');
        expect(resolveTvNativeMediaAction('seek')).toBe('seek');
        expect(resolveTvNativeMediaAction('toggleLike')).toBe('toggleLike');
        expect(resolveTvNativeMediaAction('seekto')).toBeNull();
        expect(resolveTvNativeMediaAction(undefined)).toBeNull();
    });

    it('includes favorite state in payload and identity for system media controls', () => {
        const unliked = buildTvNativePlaybackPayload({
            song,
            status: 'playing',
            positionSeconds: 10,
            durationSeconds: 215,
            liked: false,
            canLike: true,
        })!;
        const liked = buildTvNativePlaybackPayload({
            song,
            status: 'playing',
            positionSeconds: 10,
            durationSeconds: 215,
            liked: true,
            canLike: true,
        })!;

        expect(unliked.liked).toBe(false);
        expect(unliked.canLike).toBe(true);
        expect(liked.liked).toBe(true);
        expect(buildTvNativePlaybackIdentity(unliked)).not.toBe(buildTvNativePlaybackIdentity(liked));
    });

    it('maps car previous to a real track skip without changing TV behavior', () => {
        expect(resolveTvNativeMediaActionForTarget('previous', 'car')).toBe('skipPrevious');
        expect(resolveTvNativeMediaActionForTarget('previous', 'tv')).toBe('previous');
        expect(resolveTvNativeMediaActionForTarget('next', 'car')).toBe('next');
    });
});
