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
    // Home console has no outer frame or background card around the cover, even on D-pad focus.
    await key('car-open-player').focus();
    const consoleStyle = await page.locator('.tv-car-console').evaluate(element => {
        const style = getComputedStyle(element);
        return { background: style.backgroundColor, border: style.borderTopWidth, shadow: style.boxShadow };
    });
    expect(consoleStyle).toEqual({ background: 'rgba(0, 0, 0, 0)', border: '0px', shadow: 'none' });
    const nowPlayingStyle = await key('car-open-player').evaluate(element => {
        const style = getComputedStyle(element);
        return { background: style.backgroundColor, border: style.borderTopWidth, outline: style.outlineStyle, shadow: style.boxShadow };
    });
    expect(nowPlayingStyle).toEqual({
        background: 'rgba(0, 0, 0, 0)', border: '0px', outline: 'none', shadow: 'none',
    });
    // Every secondary menu header omits the large badge icon.
    await key('car-section-liked').tap();
    await expect(page.locator('.car-cockpit .tv-overlay-icon, .car-cockpit .car-collection-badge')).toHaveCount(0);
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
    // Online update lives in settings as a manual check-update text button (no auto-update switch).
    await page.setViewportSize({ width: 1280, height: 720 });
    await key('car-section-settings').tap();
    const updatePanel = page.getByTestId('car-online-update');
    await expect(updatePanel).toBeVisible();
    await expect(key('settings-auto-update')).toHaveCount(0);
    await expect(key('settings-check-update')).toBeVisible();
    await expect(page.locator('.car-settings-footnote')).toHaveCount(0);
});

test('check-update button opens update dialog when a newer release is found', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/car.html');
    await page.evaluate(() => {
        (window as unknown as { Capacitor?: unknown }).Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
                FoliaAppUpdater: {
                    getStatus: async () => ({ state: 'idle', currentVersion: '0.7.27-android.463' }),
                    setAutoEnabled: async () => undefined,
                    checkNow: async () => ({
                        state: 'available',
                        currentVersion: '0.7.27-android.463',
                        versionName: '0.7.27-android.464',
                        tag: 'v0.7.27-android.464',
                        notes: '<p>修复若干问题</p>',
                        percent: 0,
                    }),
                    downloadAndInstall: async () => ({
                        state: 'ready',
                        currentVersion: '0.7.27-android.463',
                        versionName: '0.7.27-android.464',
                        tag: 'v0.7.27-android.464',
                        percent: 100,
                    }),
                    openInstaller: async () => ({ state: 'installing', percent: 100 }),
                    addListener: async () => ({ remove: () => undefined }),
                },
            },
        };
    });
    await page.locator('[data-tv-focus-key="car-section-settings"]').tap();
    await page.locator('[data-tv-focus-key="settings-check-update"]').tap();
    const dialog = page.getByTestId('car-update-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('0.7.27-android.464');
    await expect(dialog).toContainText('修复若干问题');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
});

test('recent songs open the full player and return to the library', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    let releaseFullCover = () => {};
    const fullCover = new Promise<void>(resolve => { releaseFullCover = resolve; });
    await page.route('https://p1.music.126.net/folia-car-fixture*', async route => {
        if (new URL(route.request().url()).searchParams.get('param') === '1024y1024') await fullCover;
        await route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="mediumpurple"/></svg>',
        });
    });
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
        if (!localStorage.getItem('folia_car_player_look')) {
            localStorage.setItem('folia_car_player_look', JSON.stringify({ dock: 'violetLyrics' }));
        }
        localStorage.setItem('folia_recent_plays', JSON.stringify({
            '#local:': ['山间晚风', '日落公路', '遥远的海岸线'.repeat(10), '夜色渐浓', '星河', '城市漫游', '晴日', '晨光'].map((name, id) => ({
                name, id: id + 1, artists: [{ id, name: 'Folia Studio' }],
                album: { id, name, coverUrl: id === 0 ? 'https://p1.music.126.net/folia-car-fixture' : undefined },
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
    const wave = page.locator('canvas.car-player-ripple');
    await page.evaluate(() => {
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
            const animation = animate.apply(this, args);
            if (this instanceof HTMLElement && this.classList.contains('car-themed-player')) {
                animation.pause();
                animation.currentTime = 0;
            }
            return animation;
        };
        document.addEventListener('restore-entry-animation', () => { Element.prototype.animate = animate; }, { once: true });
    });
    await keyTap('car-open-player');
    await page.evaluate(() => document.dispatchEvent(new Event('restore-entry-animation')));
    await expect(wave).toHaveCount(1);
    await expect(home).toHaveAttribute('inert', '');
    await expect(home.locator('.tv-car-console')).toBeVisible();
    const playerPage = page.locator('.tv-player-page');
    await expect(playerPage).toHaveCSS('clip-path', 'none');
    await expect(playerPage).toHaveCSS('opacity', '0');
    await playerPage.evaluate(async element => {
        const reveal = element.getAnimations()[0];
        reveal.currentTime = 320;
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    });
    const colors = await wave.evaluate((canvas: HTMLCanvasElement) => {
        const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
        if (!pixels) return { blue: false, photons: false, violet: false };
        const result = { blue: false, photons: false, violet: false };
        for (let i = 0; i < pixels.length; i += 4) {
            const [r, g, b, alpha] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
            if (alpha < 60) continue;
            if (r < 164 && g > 175 && b > 230) result.blue = true;
            if (r > 234 && g > 234 && b > 245) result.photons = true;
            if (r > 217 && r < 235 && g > 198 && g < 221 && b > 240) result.violet = true;
        }
        return result;
    });
    expect(colors).toEqual({ blue: true, photons: true, violet: true });
    await playerPage.evaluate(element => element.getAnimations()[0].finish());
    await expect(wave).toHaveCount(0);
    await expect(home).toBeHidden();
    expect(await playerPage.evaluate(el => ({
        top: el.getBoundingClientRect().top,
        playerScroll: el.scrollTop,
        appScroll: el.parentElement?.scrollTop,
    }))).toEqual({ top: 0, playerScroll: 0, appScroll: 0 });
    await expect(playerPage.locator('.tv-control-main > .tv-control-song strong')).toBeInViewport({ ratio: 1 });
    const preview = page.locator('.car-theme-cover img').first();
    const fullImage = page.locator('.car-cover-detail');
    await expect(preview).toHaveAttribute('src', /param=512y512/);
    await expect(preview).toHaveAttribute('data-ready', '');
    await expect(fullImage).toHaveCSS('opacity', '0');
    releaseFullCover();
    await expect(fullImage).toHaveCSS('opacity', '1');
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
    await expect(queue.locator('.tv-overlay-icon')).toHaveCount(0);
    await expect(queue.locator('.car-queue-cover .tv-playing-bars')).toBeVisible();
    await expect.poll(async () => Math.round((await page.locator('.tv-player-page').boundingBox())!.width)).toBe(533);
    await expect.poll(async () => Math.round((await queue.boundingBox())!.width)).toBe(267);
    const queueTransportBox = await page.locator('.tv-control-transport').boundingBox();
    if (!queueTransportBox) throw new Error('Playback controls are hidden behind the queue');
    expect(Math.abs(queueTransportBox.x + queueTransportBox.width / 2 - 800 / 3)).toBeLessThan(2);
    await page.screenshot({ path: testInfo.outputPath('queue.png') });
    await queue.locator('[aria-current="true"]').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.car-themed-player :focus')).toHaveCount(1);
    await keyTap('controls-queue');
    await expect(queue).toBeHidden();
    await page.setViewportSize({ width: 640, height: 360 });
    await keyTap('controls-queue');
    await expect(queue).toBeVisible();
    for (const id of ['controls-queue', 'controls-play-mode', 'controls-like']) {
        await expect(page.locator(`[data-tv-focus-key="${id}"]`)).toBeInViewport({ ratio: 1 });
    }
    await expect(page.locator('[data-tv-focus-key="controls-effects"]')).toHaveCount(0);
    await keyTap('controls-queue');
    await expect(queue).toBeHidden();
    const play = page.locator('[data-tv-focus-key="controls-play"]');
    const slider = page.locator('.tv-control-dock input');
    for (const width of [800, 1280, 1920]) {
        await page.setViewportSize({ width, height: Math.round(width * 9 / 16) });
        // Focus scrolls from earlier steps can offset the overflow-hidden player container.
        await page.locator('.car-themed-player').evaluate(el => el.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
        await page.clock.runFor(300);
        await page.evaluate(() => new Promise<void>(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        const playBox = await play.boundingBox();
        const sliderBox = await slider.boundingBox();
        if (!playBox || !sliderBox) throw new Error('Player controls are not visible');
        const transportBox = await page.locator('.tv-control-transport').boundingBox();
        if (!transportBox) throw new Error('Missing transport container');
        expect(Math.abs(transportBox.x + transportBox.width / 2 - width / 2)).toBeLessThan(2);
        expect(Math.abs(sliderBox.x + sliderBox.width / 2 - width / 2)).toBeLessThan(2);
        expect(sliderBox.y).toBeLessThan(playBox.y);
        expect(playBox.height).toBeGreaterThanOrEqual(56);
        await expect(play).toBeInViewport({ ratio: 1 });
        await expect(page.locator('[data-tv-focus-key="controls-effects"]')).toHaveCount(0);
        for (const id of ['controls-prev', 'controls-next', 'controls-play-mode', 'controls-like', 'controls-queue']) {
            const actionBox = await page.locator(`[data-tv-focus-key="${id}"]`).boundingBox();
            if (!actionBox) throw new Error(`Missing player control: ${id}`);
            expect(Math.min(actionBox.width, actionBox.height)).toBeGreaterThanOrEqual(42);
        }
        const prevBox = await page.locator('[data-tv-focus-key="controls-prev"]').boundingBox();
        const nextBox = await page.locator('[data-tv-focus-key="controls-next"]').boundingBox();
        const modeBox = await page.locator('[data-tv-focus-key="controls-play-mode"]').boundingBox();
        const likeBox = await page.locator('[data-tv-focus-key="controls-like"]').boundingBox();
        const queueBox = await page.locator('[data-tv-focus-key="controls-queue"]').boundingBox();
        const backBox = await page.locator('[data-tv-focus-key="car-player-back"]').boundingBox();
        if (!prevBox || !nextBox || !modeBox || !likeBox || !queueBox || !backBox) {
            throw new Error('Missing transport or utility control');
        }
        expect(modeBox.x).toBeGreaterThan(nextBox.x);
        expect(likeBox.x).toBeGreaterThan(modeBox.x);
        expect(likeBox.x).toBeGreaterThan(width * 0.75);
        expect(queueBox.x).toBeGreaterThan(width * 0.7);
        expect(Math.abs((queueBox.y + queueBox.height / 2) - (backBox.y + backBox.height / 2))).toBeLessThanOrEqual(8);
        expect(playBox.height).toBeGreaterThan(prevBox.height);
        // Buttons sit midway between the slider and the bottom of the screen, not flush against the edge.
        const screenBottom = Math.round(width * 9 / 16);
        const dockSeek = page.locator('.tv-control-dock .car-seek-edge').last();
        const dockSeekBox = (await dockSeek.boundingBox())!;
        const realSeekBottom = dockSeekBox.y + dockSeekBox.height;
        const expectedCenterY = (realSeekBottom + screenBottom) / 2;
        expect(Math.abs(playBox.y + playBox.height / 2 - expectedCenterY)).toBeLessThanOrEqual(5);
        expect(Math.abs(modeBox.y + modeBox.height / 2 - expectedCenterY)).toBeLessThanOrEqual(5);
        expect(Math.abs(likeBox.y + likeBox.height / 2 - expectedCenterY)).toBeLessThanOrEqual(5);
        // Song meta sits in the bottom-left dock with an inset margin; artist reads smaller than title.
        const headerLayout = await page.locator('.tv-control-main > .tv-control-song').evaluate(el => {
            const title = el.querySelector('strong');
            const artist = el.querySelector('small');
            if (!title || !artist) throw new Error('Missing song title or artist');
            const titleRect = title.getBoundingClientRect();
            const artistRect = artist.getBoundingClientRect();
            const songRect = el.getBoundingClientRect();
            return { titleLeft: titleRect.left, artistLeft: artistRect.left, songLeft: songRect.left, titleTop: titleRect.top, artistTop: artistRect.top };
        });
        expect(headerLayout.songLeft).toBeGreaterThanOrEqual(40);
        expect(Math.abs(headerLayout.titleLeft - headerLayout.songLeft)).toBeLessThanOrEqual(2);
        expect(Math.abs(headerLayout.artistLeft - headerLayout.songLeft)).toBeLessThanOrEqual(2);
        expect(headerLayout.artistTop).toBeGreaterThan(headerLayout.titleTop);
        const artistStyle = await page.locator('.tv-control-main > .tv-control-song small').evaluate(el => {
            const style = getComputedStyle(el);
            return { background: style.backgroundColor, size: parseFloat(style.fontSize), weight: Number(style.fontWeight) };
        });
        const titleStyle = await page.locator('.tv-control-main > .tv-control-song strong').evaluate(el => {
            const style = getComputedStyle(el);
            return { size: parseFloat(style.fontSize), weight: Number(style.fontWeight) };
        });
        expect(artistStyle.background).toBe('rgba(0, 0, 0, 0)');
        expect(artistStyle.size).toBeLessThan(titleStyle.size);
        expect(artistStyle.weight).toBeLessThan(titleStyle.weight);
    }
    await page.clock.fastForward(8_000);
    await expect(play).toBeInViewport({ ratio: 1 });
    await expect(slider).toBeInViewport({ ratio: 1 });
    // Returning to home preserves the active search query.
    await keyTap('car-player-back');
    await expect(page.locator('.car-cockpit')).toBeVisible();
    await expect(page.locator('[data-tv-focus-key="search-input"]')).toHaveValue('Folia Studio');
    await keyTap('car-open-player');

    const openThemeSettings = async () => {
        await keyTap('car-player-back');
        await expect(page.locator('.car-cockpit')).toBeVisible();
        await keyTap('car-section-settings');
        await keyTap('settings-effects');
    };
    const pickThemeAndReturn = async (dockKey: string, colorKey?: string) => {
        await openThemeSettings();
        await keyTap(dockKey);
        if (colorKey) await keyTap(colorKey);
        await page.keyboard.press('Escape');
        await keyTap('car-open-player');
        await page.clock.runFor(1000);
    };

    await page.setViewportSize({ width: 1920, height: 1080 });
    await openThemeSettings();
    const player = page.locator('.car-themed-player');
    const presets = page.locator('.car-preset-grid button');
    await expect(presets).toHaveCount(6);
    await expect(page.locator('[data-tv-focus-key^="car-background-"], [data-tv-focus-key^="car-theme-"], input[type="file"]')).toHaveCount(0);
    await keyTap('car-dock-warmCover');
    await expect(page.locator('[data-tv-focus-key="car-dock-warmCover"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await keyTap('car-open-player');
    await expect(player).toHaveAttribute('data-car-dock', 'warmCover');
    await expect(player.locator('header')).toHaveCount(0);
    await play.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-tv-focus-key="controls-next"]')).toBeFocused();
    await keyTap('controls-next');
    await expect(page.locator('.tv-control-main > .tv-control-song strong')).toHaveText('日落公路');
    await expect(page.locator('.car-theme-current')).toHaveText('天色慢慢亮起来');
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.car-theme-current')).toHaveText('风把夏天吹向了海');
    const lyricsBox = await page.locator('.car-theme-lyrics').boundingBox();
    const stageBox = await page.locator('.car-theme-stage').boundingBox();
    if (!lyricsBox || !stageBox) throw new Error('Missing lyrics viewport or stage');
    expect(lyricsBox.height / stageBox.height).toBeGreaterThanOrEqual(0.45);
    expect(lyricsBox.height / stageBox.height).toBeLessThanOrEqual(0.95);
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
    await pickThemeAndReturn('car-dock-vinyl');
    await expect(page.locator('[data-tv-focus-key="controls-home"]')).toHaveCount(0);
    await expect(page.locator('[data-tv-focus-key="controls-effects"]')).toHaveCount(0);
    await expect(player).toHaveAttribute('data-car-dock', 'vinyl');
    await expect(page.locator('.car-vinyl-platter')).toBeVisible();
    await expect(page.locator('.car-vinyl-tonearm')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('frameless-navy.png') });
    await pickThemeAndReturn('car-dock-warmCover');
    await expect(player).toHaveAttribute('data-car-dock', 'warmCover');
    await page.screenshot({ path: testInfo.outputPath('glass-navy.png') });
    await page.setViewportSize({ width: 1280, height: 720 });
    await pickThemeAndReturn('car-dock-liquidMesh');
    await expect(player).toHaveAttribute('data-car-dock', 'liquidMesh');
    await expect(page.locator('.car-player-backdrop')).toBeVisible();
    {
        const [lmNext, lmMode, lmLike, lmQueue, lmBack, lmCover, lmActiveLyric] = await Promise.all([
            page.locator('[data-tv-focus-key="controls-next"]').boundingBox(),
            page.locator('[data-tv-focus-key="controls-play-mode"]').boundingBox(),
            page.locator('[data-tv-focus-key="controls-like"]').boundingBox(),
            page.locator('[data-tv-focus-key="controls-queue"]').boundingBox(),
            page.locator('[data-tv-focus-key="car-player-back"]').boundingBox(),
            page.locator('.car-themed-player[data-car-dock="liquidMesh"] .car-theme-cover').boundingBox(),
            page.locator('.car-themed-player[data-car-dock="liquidMesh"] .car-lyric-line.is-active').boundingBox(),
        ]);
        expect(lmNext && lmMode && lmLike && lmMode.x > lmNext.x && lmLike.x > lmMode.x && lmLike.y > 360).toBe(true);
        expect(lmQueue && lmBack && lmQueue.x > 900
            && Math.abs((lmQueue.y + lmQueue.height / 2) - (lmBack.y + lmBack.height / 2)) <= 8).toBe(true);
        expect(lmBack && lmCover && lmCover.y >= lmBack.y + lmBack.height).toBe(true);
        expect(lmActiveLyric && Math.abs((lmActiveLyric.y + lmActiveLyric.height / 2) - 360) <= 60).toBe(true);
        // Focusing the back button must never shift its vertical position.
        await page.locator('[data-tv-focus-key="car-player-back"]').focus();
        const focusedBack = await page.locator('[data-tv-focus-key="car-player-back"]').boundingBox();
        expect(lmBack && focusedBack && Math.abs(focusedBack.y - lmBack.y) < 1).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath('liquid-mesh.png') });
    await pickThemeAndReturn('car-dock-cinemaFull');
    await expect(player).toHaveAttribute('data-car-dock', 'cinemaFull');
    await expect(page.locator('[data-tv-focus-key="controls-effects"]')).toHaveCount(0);
    await expect(page.locator('[data-tv-focus-key="controls-play"]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-tv-focus-key="controls-play-mode"]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-tv-focus-key="controls-like"]')).toBeInViewport({ ratio: 1 });
    const [nextBox, modeBox, likeBox] = await Promise.all([
        page.locator('[data-tv-focus-key="controls-next"]').boundingBox(),
        page.locator('[data-tv-focus-key="controls-play-mode"]').boundingBox(),
        page.locator('[data-tv-focus-key="controls-like"]').boundingBox(),
    ]);
    expect(nextBox && modeBox && likeBox && modeBox.x > nextBox.x && likeBox.x > modeBox.x && likeBox.x < 640).toBe(true);
    const [cinemaMetaBox, cinemaArtistBox, cinemaLyricsBox] = await Promise.all([
        page.locator('.car-themed-player[data-car-dock="cinemaFull"] .car-player-meta').boundingBox(),
        page.locator('.car-themed-player[data-car-dock="cinemaFull"] .car-theme-artist').boundingBox(),
        page.locator('.car-themed-player[data-car-dock="cinemaFull"] .car-lyrics-shell').boundingBox(),
    ]);
    expect(cinemaMetaBox && cinemaArtistBox && cinemaMetaBox.x > 800 && cinemaMetaBox.y > 400).toBe(true);
    expect(cinemaLyricsBox && Math.abs((cinemaLyricsBox.x + cinemaLyricsBox.width / 2) - 640) < 16
        && cinemaLyricsBox.y > 360).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('cinema-full.png') });
    await pickThemeAndReturn('car-dock-filmWidescreen');
    await expect(player).toHaveAttribute('data-car-dock', 'filmWidescreen');
    await page.screenshot({ path: testInfo.outputPath('film-widescreen.png') });
    await pickThemeAndReturn('car-dock-violetLyrics', 'car-color-ice');
    await expect(page.locator('.tv-app')).toHaveAttribute('data-car-color', 'ice');
    await expect(page.locator('.car-rail')).toHaveCSS('--apple-accent', '#a7eff8');
    await expect(page.locator('.car-rail')).toHaveCSS('--apple-action', '#a7eff8');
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
    for (const id of ['controls-play', 'controls-play-mode', 'controls-like', 'controls-queue']) {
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
