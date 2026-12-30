import { describe, expect, it } from 'vitest';
import { normalizeKugouAndroidPlaybackUrl } from '@/services/onlineMusic/kugou/kugouProvider';

// test/unit/onlineMusic/kugouAndroidPlaybackUrl.test.ts
// Verifies KuGou fs.*.kugou.com HTTPS-to-HTTP fallback for Android WebView playback.

describe('normalizeKugouAndroidPlaybackUrl', () => {
    it('downgrades KuGou fs.*.kugou.com HTTPS URLs to HTTP on Android WebView', () => {
        expect(normalizeKugouAndroidPlaybackUrl('https://fs.youthandroid2.kugou.com/path/song.mp3', true))
            .toBe('http://fs.youthandroid2.kugou.com/path/song.mp3');
        expect(normalizeKugouAndroidPlaybackUrl('http://fs.youthandroid2.kugou.com/path/song.mp3', true))
            .toBe('http://fs.youthandroid2.kugou.com/path/song.mp3');
    });

    it('keeps non-Android URLs and non-fs KuGou hosts unchanged', () => {
        const fsUrl = 'https://fs.ios.kugou.com/2026/song.mp3';
        expect(normalizeKugouAndroidPlaybackUrl(fsUrl, false)).toBe(fsUrl);
        const otherUrl = 'https://trackercdn.kugou.com/song.mp3';
        expect(normalizeKugouAndroidPlaybackUrl(otherUrl, true)).toBe(otherUrl);
    });
});
