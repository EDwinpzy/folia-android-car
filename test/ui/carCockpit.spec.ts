import { expect, test } from '@playwright/test';

// Exercise the actual car entry with isolated history and silent audio and no credentials.
test.use({ hasTouch: true, locale: 'zh-CN' });

test('car library and transport stay reachable across head unit sizes', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('folia_app_language', 'en'));
    await page.goto('/car.html');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    expect(await page.evaluate(() => localStorage.getItem('folia_app_language'))).toBe('en');
    const key = (id: string) => page.locator(`[data-tv-focus-key="${id}"]`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await key('car-play').focus();
    await page.keyboard.press('ArrowUp');
    await expect(key('car-open-player')).toBeFocused({ timeout: 3000 });
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.car-rail :focus')).toHaveCount(1, { timeout: 3000 });
    const [railBox, consoleBox, libraryBox] = await Promise.all([
        page.locator('.car-rail').boundingBox(),
        page.locator('.tv-car-console').boundingBox(),
        page.locator('.car-library-body').boundingBox(),
    ]);
    expect(railBox && consoleBox && libraryBox && railBox.x < consoleBox.x && consoleBox.x < libraryBox.x).toBe(true);
    await expect(page.locator('.car-topbar')).toHaveCount(0);
    await expect(page.locator('.car-rail-brand-text')).toHaveText('Folia');
    for (const [width, height] of [[1280, 720], [800, 480], [1024, 600], [1920, 1080]]) {
        await page.setViewportSize({ width, height });
        for (const section of ['liked', 'playlists', 'radio', 'settings', 'local']) {
            const tab = key('car-section-' + section);
            await tab.tap();
            await expect(tab).toHaveAttribute('data-car-active', 'true');
            expect(await tab.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
            for (const id of ['car-play', 'home-search']) {
                await expect(key(id)).toBeInViewport({ ratio: 0.99 });
                const box = await key(id).boundingBox();
                expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(47);
            }
            expect(await page.locator('.car-cockpit').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        }
    }
    await page.setViewportSize({ width: 800, height: 480 });
    await key('car-section-settings').tap();
    await key('home-search').focus();
    await page.keyboard.press('Enter');
    await expect(key('search-input')).toBeFocused();
    await expect(page.locator('#tv-layer-search .tv-overlay-header')).toHaveCount(0);
    await expect(page.locator('.tv-overlay-panel')).toHaveCount(0);
    await key('car-section-settings').tap();
    for (const id of ['settings-effects', 'settings-account']) {
        await key(id).tap();
        await expect(page.locator('.tv-overlay-panel')).toBeVisible();
        await expect(page.locator('.tv-overlay-panel')).toBeInViewport();
        await page.keyboard.press('Escape');
        await expect(page.locator('.tv-overlay-panel')).toBeHidden();
    }
});

test('recent songs open the full player and return to the library', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    // Supply a silent PCM clip at the media boundary, preserving the actual player and queue.
    const clip = Buffer.alloc(44 + 8000 * 30, 128);
    clip.write('RIFF');
    clip.writeUInt32LE(clip.length - 8, 4);
    clip.write('WAVEfmt ', 8);
    clip.writeUInt32LE(16, 16);
    clip.writeUInt16LE(1, 20);
    clip.writeUInt16LE(1, 22);
    clip.writeUInt32LE(8000, 24);
    clip.writeUInt32LE(8000, 28);
    clip.writeUInt16LE(1, 32);
    clip.writeUInt16LE(8, 34);
    clip.write('data', 36);
    clip.writeUInt32LE(clip.length - 44, 40);
    await page.route('**/tvPlaybackSource.ts*', async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('original')) return route.continue();
        url.searchParams.set('original', '1');
        await route.fulfill({ contentType: 'application/javascript', body: `
            export * from '${url.pathname}${url.search}';
            export const loadTvSongAudio = async song => ({
                song, localSong: null, audioSrc: 'data:audio/wav;base64,${clip.toString('base64')}',
            });
            export const loadTvSongLyrics = async ({ song, onLyrics }) => onLyrics(song?.name === '日落公路'
                ? { lines: [
                    { startTime: 0, endTime: 5, fullText: '天色慢慢亮起来', words: [] },
                    { startTime: 5, endTime: 30, fullText: '风把夏天吹向了海', words: [] },
                ] } : null);
        ` });
    });
    await page.addInitScript(() => {
        localStorage.setItem('folia_recent_plays', JSON.stringify({
            '#local:': ['山间晚风', '日落公路', '遥远的海岸线'.repeat(10), '夜色渐浓', '星河', '城市漫游', '晴日', '晨光'].map((name, id) => ({
                name, id: id + 1, artists: [{ id, name: 'Folia Studio' }], album: { id, name },
                durationMs: 183000 + id * 7200, sourceRef: { kind: 'local', mediaId: String(id + 1) },
            })),
        }));
    });
    await page.clock.install();
    await page.goto('/car.html');
    await keyTap('car-play');
    await expect(page.locator('[data-tv-focus-key="car-like"]')).toBeVisible();
    await expect(page.locator('.car-song-copy strong')).toHaveText('山间晚风');
    await expect.poll(async () => Number(await page.locator('.tv-car-console input').inputValue())).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('playing.png') });
    await keyTap('home-search');
    await page.locator('[data-tv-focus-key="search-input"]').fill('Folia Studio');
    const home = page.locator('.car-cockpit');
    const wave = page.locator('.car-player-ripple');
    const homeCover = await page.locator('.tv-car-art').boundingBox();
    if (!homeCover) throw new Error('The home cover is missing');
    await keyTap('car-open-player');
    await expect(wave).toHaveCount(1, { timeout: 800 });
    const waveLeft = await wave.evaluate(el => parseFloat(getComputedStyle(el).left));
    expect(waveLeft).toBeCloseTo(homeCover.x + homeCover.width / 2, 1);
    await expect(home).toHaveAttribute('inert', '');
    await expect(home.locator('.tv-car-console')).toBeVisible();
    await expect(page.locator('.tv-player-page')).toHaveCSS('clip-path', /^circle\(/);
    await expect(wave).toHaveCount(0);
    await expect(home).toBeHidden();
    await expect(page.locator('.tv-player-page')).toHaveCSS('clip-path', 'none');
    await expect(page.locator('.tv-player-page')).toBeVisible();
    await expect(page.locator('.tv-control-dock')).toBeVisible();
    await expect(page.locator('.car-theme-art')).toBeVisible();
    await expect(page.locator('.car-theme-art')).toHaveCSS('grid-template-columns', /^\d+(?:\.\d+)?px$/);
    await expect.poll(async () => Number(await page.locator('.tv-control-dock input').inputValue())).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('player.png') });
    await page.setViewportSize({ width: 800, height: 480 });
    await page.screenshot({ path: testInfo.outputPath('small.png') });
    await keyTap('controls-queue');
    const queue = page.locator('#tv-layer-queue');
    await expect(queue).toBeVisible();
    await expect(queue).toHaveRole('complementary');
    await expect(queue.getByRole('dialog')).toHaveCount(0);
    await expect(queue.locator('.car-queue-cover .tv-playing-bars')).toBeVisible();
    await expect.poll(async () => Math.round((await page.locator('.tv-player-page').boundingBox())!.width)).toBe(533);
    await expect.poll(async () => Math.round((await queue.boundingBox())!.width)).toBe(267);
    const queuePlayBox = await page.locator('[data-tv-focus-key="controls-play"]').boundingBox();
    if (!queuePlayBox) throw new Error('Playback controls are hidden behind the queue');
    expect(Math.abs(queuePlayBox.x + queuePlayBox.width / 2 - 800 / 3)).toBeLessThan(2);
    await page.screenshot({ path: testInfo.outputPath('queue.png') });
    await queue.locator('[aria-current="true"]').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.car-themed-player :focus')).toHaveCount(1);
    await keyTap('controls-queue');
    await expect(queue).toBeHidden();
    await page.setViewportSize({ width: 640, height: 360 });
    await keyTap('controls-queue');
    await expect(queue).toBeVisible();
    for (const id of ['controls-queue', 'controls-effects']) {
        await expect(page.locator(`[data-tv-focus-key="${id}"]`)).toBeInViewport({ ratio: 1 });
    }
    await keyTap('controls-queue');
    await expect(queue).toBeHidden();
    const play = page.locator('[data-tv-focus-key="controls-play"]');
    const slider = page.locator('.tv-control-dock input');
    for (const width of [800, 1280, 1920]) {
        await page.setViewportSize({ width, height: Math.round(width * 9 / 16) });
        const playBox = await play.boundingBox();
        const sliderBox = await slider.boundingBox();
        if (!playBox || !sliderBox) throw new Error('Player controls are not visible');
        expect(Math.abs(playBox.x + playBox.width / 2 - width / 2)).toBeLessThan(2);
        expect(Math.abs(sliderBox.x + sliderBox.width / 2 - width / 2)).toBeLessThan(2);
        expect(sliderBox.y).toBeLessThan(playBox.y);
        expect(playBox.height).toBeGreaterThanOrEqual(56);
        await expect(play).toBeInViewport({ ratio: 1 });
        for (const id of ['controls-prev', 'controls-next', 'controls-like', 'controls-queue', 'controls-effects']) {
            const actionBox = await page.locator(`[data-tv-focus-key="${id}"]`).boundingBox();
            if (!actionBox) throw new Error(`Missing player control: ${id}`);
            expect(Math.min(actionBox.width, actionBox.height)).toBeGreaterThanOrEqual(42);
        }
        const prevBox = await page.locator('[data-tv-focus-key="controls-prev"]').boundingBox();
        const likeBox = await page.locator('[data-tv-focus-key="controls-like"]').boundingBox();
        if (!prevBox || !likeBox) throw new Error('Missing transport or utility control');
        expect(prevBox.height).toBeGreaterThan(likeBox.height);
        expect(playBox.height).toBeGreaterThan(prevBox.height);
    }
    await page.clock.fastForward(8_000);
    await expect(play).toBeInViewport({ ratio: 1 });
    await expect(slider).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await keyTap('controls-effects');
    const themeOverlay = page.locator('[data-above-car-player]');
    await expect.poll(async () => {
        const overlayBox = await themeOverlay.boundingBox();
        const panelBox = await page.locator('[data-above-car-player] .tv-overlay-panel').boundingBox();
        if (!overlayBox || !panelBox) return Infinity;
        return Math.max(
            Math.abs(overlayBox.x + overlayBox.width / 2 - 1920 / 2),
            Math.abs(overlayBox.y + overlayBox.height / 2 - 1080 / 2),
            Math.abs(panelBox.x + panelBox.width / 2 - 1920 / 2),
            Math.abs(panelBox.y + panelBox.height / 2 - 1080 / 2),
        );
    }).toBeLessThanOrEqual(1);
    // Chromium 83 does not enforce inert.
    await page.locator('.car-themed-player').evaluate(el => el.removeAttribute('inert'));
    await expect(page.locator('[data-tv-focus-key="controls-queue"]')).toBeDisabled();
    await expect(slider).toBeDisabled();
    const blockedQueue = await page.locator('[data-tv-focus-key="controls-queue"]').boundingBox();
    if (!blockedQueue) throw new Error('Playback dock is missing while changing appearance');
    await page.touchscreen.tap(blockedQueue.x + blockedQueue.width / 2, blockedQueue.y + blockedQueue.height / 2);
    await expect(themeOverlay).toBeVisible();
    await expect(queue).toBeHidden();
    const player = page.locator('.car-themed-player');
    const presets = page.locator('.car-preset-grid button');
    await expect(presets).toHaveCount(3);
    await expect(page.locator('[data-tv-focus-key^="car-background-"], [data-tv-focus-key^="car-theme-"], input[type="file"]')).toHaveCount(0);
    await expect(player.locator('header')).toHaveCount(0);
    await keyTap('car-dock-warmCover');
    await expect(player).toHaveAttribute('data-car-dock', 'warmCover');
    await expect(page.locator('[data-tv-focus-key="car-dock-warmCover"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await play.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-tv-focus-key="controls-next"]')).toBeFocused();
    await keyTap('controls-next');
    await expect(page.locator('.car-player-title')).toHaveText('日落公路');
    await expect(page.locator('.car-theme-current')).toHaveText('天色慢慢亮起来');
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.car-theme-current')).toHaveText('风把夏天吹向了海');
    const lyricsBox = await page.locator('.car-theme-lyrics').boundingBox();
    const stageBox = await page.locator('.car-theme-stage').boundingBox();
    if (!lyricsBox || !stageBox) throw new Error('Missing lyrics viewport or stage');
    expect(lyricsBox.height / stageBox.height).toBeGreaterThanOrEqual(0.45);
    expect(lyricsBox.height / stageBox.height).toBeLessThanOrEqual(0.7);
    await page.locator('.car-lyric-line').filter({ hasText: '天色慢慢亮起来' }).click();
    await expect(page.locator('.car-theme-current')).toHaveText('天色慢慢亮起来');
    await page.locator('.car-theme-lyrics').evaluate(element => {
        element.dispatchEvent(new WheelEvent('wheel', { deltaY: 160, bubbles: true }));
        element.scrollTop = element.scrollHeight;
        element.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await expect(page.locator('.car-lyric-scrub-guide')).toBeVisible();
    await page.clock.fastForward(400);
    await expect(page.locator('.car-theme-current')).toHaveText('风把夏天吹向了海');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await keyTap('controls-effects');
    await keyTap('car-dock-vinyl');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-tv-focus-key="controls-home"]')).toHaveCount(0);
    await expect(player).toHaveAttribute('data-car-dock', 'vinyl');
    await expect(page.locator('.car-vinyl-platter')).toBeVisible();
    await expect(page.locator('.car-vinyl-tonearm')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('frameless-navy.png') });
    await keyTap('controls-effects');
    await keyTap('car-dock-warmCover');
    await page.keyboard.press('Escape');
    await expect(player).toHaveAttribute('data-car-dock', 'warmCover');
    await page.screenshot({ path: testInfo.outputPath('glass-navy.png') });
    await page.setViewportSize({ width: 1280, height: 720 });
    await keyTap('controls-effects');
    await keyTap('car-dock-violetLyrics');
    await keyTap('car-color-ice');
    await expect(page.locator('.tv-app')).toHaveAttribute('data-car-color', 'ice');
    await expect(page.locator('.car-rail')).toHaveCSS('--apple-accent', '#a7eff8');
    await expect(page.locator('.car-rail')).toHaveCSS('--apple-action', '#a7eff8');
    await page.keyboard.press('Escape');
    const photonCanvas = page.locator('.car-seek.is-photon-wave .car-photon-wave-canvas');
    await expect(photonCanvas).toBeVisible();
    const canvasBox = await photonCanvas.boundingBox();
    expect(canvasBox && canvasBox.width > 200 && canvasBox.height >= 36).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('violet-lyrics.png') });
    await keyTap('controls-queue');
    await expect(queue).toBeVisible();
    await expect.poll(async () => {
        const [playerBox, queueBox] = await Promise.all([player.boundingBox(), queue.boundingBox()]);
        return !!playerBox && !!queueBox && Math.abs(playerBox.width - 2 * queueBox.width) < 2
            && Math.abs(playerBox.height - queueBox.height) < 2;
    }).toBe(true);
    for (const id of ['controls-play', 'controls-like', 'controls-queue', 'controls-effects']) {
        const button = page.locator(`[data-tv-focus-key="${id}"]`);
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = await button.boundingBox();
        if (!box) throw new Error(`Missing glass dock control: ${id}`);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(42);
    }
    await keyTap('controls-queue');
    await expect(queue).toBeHidden();
    const backBox = await page.locator('[data-tv-focus-key="car-player-back"]').boundingBox();
    const playerBox = await player.boundingBox();
    expect(backBox && playerBox && backBox.x < playerBox.x + playerBox.width / 2
        && backBox.y < playerBox.y + playerBox.height / 2).toBe(true);
    await keyTap('car-player-back');
    await expect(page.locator('.car-cockpit')).toBeVisible();
    await expect(page.locator('[data-tv-focus-key="search-input"]')).toHaveValue('Folia Studio');
    await page.reload();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await keyTap('car-open-player');
    await expect(player).toHaveAttribute('data-car-dock', 'violetLyrics');
    await expect(wave).toHaveCount(0);
    await expect(home).toBeHidden();
    await expect(page.locator('.tv-app')).toHaveAttribute('data-car-color', 'ice');

    async function keyTap(id: string) {
        await page.locator(`[data-tv-focus-key="${id}"]`).tap({ timeout: 5000 });
    }
});
