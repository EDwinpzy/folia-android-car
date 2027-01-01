import { expect, test, type Page } from '@playwright/test';

// Exercise the actual car entry with isolated history and silent audio and no credentials.
test.use({ hasTouch: true, locale: 'zh-CN', serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
    await page.route(url => /^https?:$/.test(url.protocol) && url.hostname !== '127.0.0.1', route => route.abort());
});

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
    await expect(key('search-input')).not.toBeFocused();
    await expect(key('home-search')).toBeFocused();
    await key('search-input').click();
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
    await seedCarAudio(page);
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
    const queueSongLayout = await page.locator('.tv-control-main > .tv-control-song').evaluate(el => {
        const title = el.querySelector('strong');
        if (!title) throw new Error('Missing song title while queue is open');
        const songRect = el.getBoundingClientRect();
        return {
            songRight: songRect.right,
            titleClientWidth: title.clientWidth,
            titleScrollWidth: title.scrollWidth,
        };
    });
    expect(queueSongLayout.songRight).toBeLessThanOrEqual(queueTransportBox.x + 1);
    expect(queueSongLayout.titleClientWidth).toBeGreaterThanOrEqual(queueSongLayout.titleScrollWidth - 1);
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
        expect(queueBox.x + queueBox.width).toBeGreaterThanOrEqual(width - 4);
        expect(Math.abs((queueBox.y + queueBox.height / 2) - Math.round(width * 9 / 16) / 2)).toBeLessThanOrEqual(24);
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
        // Song cover, title and artist sit in the bottom-left dock with an inset margin.
        const headerLayout = await page.locator('.tv-control-main > .tv-control-song').evaluate(el => {
            const cover = el.querySelector('img');
            const title = el.querySelector('strong');
            const artist = el.querySelector('small');
            if (!title || !artist) throw new Error('Missing song title or artist');
            const coverRect = cover?.getBoundingClientRect();
            const titleRect = title.getBoundingClientRect();
            const artistRect = artist.getBoundingClientRect();
            const songRect = el.getBoundingClientRect();
            return {
                hasCover: Boolean(coverRect && coverRect.width > 20),
                titleLeft: titleRect.left,
                artistLeft: artistRect.left,
                coverRight: coverRect ? coverRect.right : 0,
                songLeft: songRect.left,
                titleTop: titleRect.top,
                artistTop: artistRect.top,
            };
        });
        expect(headerLayout.songLeft).toBeGreaterThanOrEqual(20);
        expect(headerLayout.hasCover).toBe(true);
        expect(headerLayout.titleLeft).toBeGreaterThan(headerLayout.coverRight);
        expect(Math.abs(headerLayout.artistLeft - headerLayout.titleLeft)).toBeLessThanOrEqual(2);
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
    const pickThemeAndReturn = async (dockKey: string) => {
        await openThemeSettings();
        await keyTap(dockKey);
        await page.keyboard.press('Escape');
        await keyTap('car-open-player');
        await page.clock.runFor(1000);
    };

    await page.setViewportSize({ width: 1920, height: 1080 });
    await openThemeSettings();
    const player = page.locator('.car-themed-player');
    const presets = page.locator('.car-preset-grid button');
    await expect(presets).toHaveCount(4);
    await expect(page.locator('.car-preset-grid .car-preset-svg')).toHaveCount(4);
    await expect(page.locator('[data-tv-focus-key^="car-color-"], [data-tv-focus-key^="car-lighting-"], [data-tv-focus-group="car-colors"], [data-tv-focus-group="car-lighting"]')).toHaveCount(0);
    await expect(page.locator('[data-tv-focus-key^="car-background-"], [data-tv-focus-key^="car-theme-"], input[type="file"]')).toHaveCount(0);
    await keyTap('car-dock-vinyl');
    await expect(page.locator('[data-tv-focus-key="car-dock-vinyl"]')).toHaveAttribute('aria-pressed', 'true');
    // Clicking the backdrop outside the modal closes theme settings.
    await page.locator('#tv-layer-effects').click({ position: { x: 16, y: 16 } });
    await expect(page.locator('#tv-layer-effects')).toHaveCount(0);
    await keyTap('car-open-player');
    await expect(player).toHaveAttribute('data-car-dock', 'vinyl');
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
        element.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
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
    await page.setViewportSize({ width: 1280, height: 720 });
    await pickThemeAndReturn('car-dock-liquidMesh');
    await expect(player).toHaveAttribute('data-car-dock', 'liquidMesh');
    await expect(page.locator('.car-player-backdrop')).toBeVisible();
    {
        const [lmPrev, lmNext, lmMode, lmLike, lmQueue, lmBack, lmCover, lmActiveLyric] = await Promise.all([
            page.locator('[data-tv-focus-key="controls-prev"]').boundingBox(),
            page.locator('[data-tv-focus-key="controls-next"]').boundingBox(),
            page.locator('[data-tv-focus-key="controls-play-mode"]').boundingBox(),
            page.locator('[data-tv-focus-key="controls-like"]').boundingBox(),
            page.locator('[data-tv-focus-key="controls-queue"]').boundingBox(),
            page.locator('[data-tv-focus-key="car-player-back"]').boundingBox(),
            page.locator('.car-themed-player[data-car-dock="liquidMesh"] .car-theme-cover').boundingBox(),
            page.locator('.car-themed-player[data-car-dock="liquidMesh"] .car-lyric-line.is-active').boundingBox(),
        ]);
        expect(lmPrev && lmNext && lmMode && lmLike && lmMode.x < lmPrev.x && lmLike.x > lmNext.x && lmLike.y > 360).toBe(true);
        expect(lmQueue && lmQueue.x + lmQueue.width >= 1276 && Math.abs((lmQueue.y + lmQueue.height / 2) - 360) <= 24).toBe(true);
        expect(lmBack && lmCover && lmCover.y >= lmBack.y + lmBack.height).toBe(true);
        expect(lmActiveLyric && Math.abs((lmActiveLyric.y + lmActiveLyric.height / 2) - 360) <= 8).toBe(true);
        const artwork = await player.locator('.car-theme-art').boundingBox();
        expect(artwork && Math.abs(artwork.y + artwork.height / 2 - (360 - 720 * 0.045)) <= 3).toBe(true);
        // Focusing the back button must never shift its vertical position.
        await page.locator('[data-tv-focus-key="car-player-back"]').focus();
        const focusedBack = await page.locator('[data-tv-focus-key="car-player-back"]').boundingBox();
        expect(lmBack && focusedBack && Math.abs(focusedBack.y - lmBack.y) < 1).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath('liquid-mesh.png') });
    await pickThemeAndReturn('car-dock-filmWidescreen');
    await expect(player).toHaveAttribute('data-car-dock', 'filmWidescreen');
    await page.screenshot({ path: testInfo.outputPath('film-widescreen.png') });
    await pickThemeAndReturn('car-dock-violetLyrics');
    await expect(page.locator('.car-rail')).toHaveCSS('--apple-accent', '#ead5ff');
    await expect(play).toHaveCSS('background-color', 'rgb(255, 255, 255)');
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
    await expect(page.locator('[data-tv-focus-key="car-open-player"]')).toBeVisible();
    await keyTap('car-open-player');
    await expect(player).toHaveAttribute('data-car-dock', 'violetLyrics');
    await expect(wave).toHaveCount(0);
    await expect(home).toBeHidden();
    await expect(player).toHaveAttribute('data-car-dock', 'violetLyrics');

    async function keyTap(id: string) {
        await page.locator(`[data-tv-focus-key="${id}"]`).tap({ timeout: 5000 });
    }
});

test('car gestures switch tracks on home cover and open/dismiss queue from right edge', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedCarAudio(page);
    await page.route('**/folia-car-fixture*', route => route.abort());
    await page.goto('/car.html', { waitUntil: 'domcontentloaded' });
    const key = (id: string) => page.locator(`[data-tv-focus-key="${id}"]`);
    await key('car-play').tap();
    const homeSongTitle = page.locator('.tv-car-now-playing .car-song-copy strong');
    const initialTitle = await homeSongTitle.textContent();
    const coverBox = await page.locator('.tv-car-now-playing').boundingBox();
    if (!coverBox) throw new Error('Missing home cover card');

    const touch = await page.context().newCDPSession(page);
    const coverX = coverBox.x + coverBox.width / 2;
    const coverY = coverBox.y + coverBox.height / 2;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: coverX + 40, y: coverY }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: coverX - 50, y: coverY }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await expect(homeSongTitle).not.toHaveText(initialTitle || '');
    await expect(page.locator('#tv-layer-player')).toHaveCount(0);

    await key('car-open-player').click();
    const player = page.locator('#tv-layer-player');
    await expect(player).toBeVisible();
    const playerBox = await player.boundingBox();
    if (!playerBox) throw new Error('Missing player box');
    const edgeStartX = playerBox.x + playerBox.width - 12;
    const edgeY = playerBox.y + playerBox.height / 2;
    const edgeTouch = await page.context().newCDPSession(page);
    await edgeTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 2, x: edgeStartX, y: edgeY }] });
    await edgeTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 2, x: edgeStartX - 96, y: edgeY }] });
    await edgeTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await edgeTouch.detach();

    await expect(page.locator('#tv-layer-queue')).toBeVisible();
    await expect(page.locator('.car-queue-backdrop')).toHaveCount(0);
    const stageBox = await page.locator('.car-theme-stage').boundingBox();
    if (!stageBox) throw new Error('Missing player stage while queue is open');
    await page.mouse.click(stageBox.x + 24, stageBox.y + stageBox.height - 24);
    await expect(page.locator('#tv-layer-queue')).toBeVisible();

    const modeButton = page.locator('[data-tv-focus-key="controls-play-mode"]');
    const modeLabelBefore = await modeButton.getAttribute('aria-label');
    await modeButton.click();
    await expect(modeButton).not.toHaveAttribute('aria-label', modeLabelBefore || '');
    await expect(page.locator('#tv-layer-queue')).toBeVisible();

    const songTitleBeforeSwipe = await page.locator('.tv-control-main > .tv-control-song strong').textContent();
    const stageTouch = await page.context().newCDPSession(page);
    const stageCenterX = stageBox.x + stageBox.width / 2;
    const stageCenterY = stageBox.y + stageBox.height / 2;
    await stageTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 3, x: stageCenterX + 48, y: stageCenterY }] });
    await stageTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 3, x: stageCenterX - 56, y: stageCenterY }] });
    await stageTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await stageTouch.detach();
    await expect(page.locator('.tv-control-main > .tv-control-song strong')).not.toHaveText(songTitleBeforeSwipe || '');
    await expect(page.locator('#tv-layer-queue')).toBeVisible();

    const queueBox = await page.locator('#tv-layer-queue').boundingBox();
    if (!queueBox) throw new Error('Missing queue sidebar');
    const dismissTouch = await page.context().newCDPSession(page);
    const queueY = queueBox.y + queueBox.height / 2;
    await dismissTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 4, x: queueBox.x + 28, y: queueY }] });
    await dismissTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 4, x: queueBox.x + 120, y: queueY }] });
    await dismissTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await dismissTouch.detach();
    await expect(page.locator('#tv-layer-queue')).toBeHidden();
});

test('car opens around the current song in a 1000-track queue and plays the original index', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedCarAudio(page);
    await page.route('**/src/services/db.ts*', async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('original')) return route.continue();
        url.searchParams.set('original', '1');
        const original = JSON.stringify(url.pathname + url.search);
        await route.fulfill({ contentType: 'application/javascript', body: `
            export * from ${original};
            import { getFromCache as read } from ${original};
            const queue = Array.from({ length: 1000 }, (_, id) => ({
                id: id + 101, name: 'Queue track ' + (id + 1), artists: [],
                sourceRef: { kind: 'local', mediaId: String(id + 101) },
            }));
            export const getFromCache = key => key === 'last_queue'
                ? Promise.resolve(queue)
                : key === 'last_song' ? Promise.resolve(queue[500]) : read(key);
        ` });
    });
    await page.goto('/car.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.car-song-copy strong')).toHaveText('Queue track 501');
    await page.locator('[data-tv-focus-key="car-open-player"]').click();
    await page.locator('[data-tv-focus-key="controls-queue"]').click();
    const queue = page.locator('#tv-layer-queue');
    const current = queue.locator('[data-tv-focus-key="queue-current"]');
    await expect(current).toContainText('Queue track 501');
    expect(await queue.locator('[data-car-queue-index]').count()).toBeLessThan(40);
    await queue.getByRole('button', { name: /Queue track 502/ }).click();
    await expect(current).toContainText('Queue track 502');
});

test('theme settings omit lyric color and day/night controls and reset legacy saved overrides to defaults', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.addInitScript(() => {
        localStorage.setItem('folia_car_player_look', JSON.stringify({
            dock: 'violetLyrics', color: 'ice', lighting: 'day', dayStart: '08:00', nightStart: '20:00', spectrum: 'neon',
        }));
    });
    await seedCarAudio(page);
    await page.goto('/car.html');
    const key = (id: string) => page.locator(`[data-tv-focus-key="${id}"]`);
    const app = page.locator('.tv-app');

    await key('car-section-settings').tap();
    await key('settings-effects').tap();
    const themePanel = page.locator('#tv-layer-effects');
    await expect(themePanel).toBeVisible();
    await expect(themePanel.locator('[data-tv-focus-key^="car-color-"], [data-tv-focus-key^="car-lighting-"], input[type="time"]')).toHaveCount(0);
    await expect(themePanel.locator('[data-tv-focus-group="car-colors"], [data-tv-focus-group="car-lighting"]')).toHaveCount(0);
    await expect(themePanel.getByText('歌词颜色设置')).toHaveCount(0);
    await expect(themePanel.getByText('日夜模式')).toHaveCount(0);
    await expect(themePanel.getByRole('heading', { name: '播放主题' })).toBeVisible();
    await expect(themePanel.getByRole('heading', { name: '主题配色' })).toBeVisible();
    await expect(themePanel.getByRole('heading', { name: '音乐频谱' })).toBeVisible();
    await expect(themePanel.locator('.car-theme-section-current')).toHaveText(['紫色大字歌词', '跟随预设', '霓虹峰值']);
    await expect(key('car-palette-classic')).toHaveAttribute('aria-pressed', 'true');
    await expect(key('car-spectrum-preset')).toHaveAttribute('aria-label', '跟随预设');
    await expect(key('car-spectrum-neon')).toHaveAttribute('aria-pressed', 'true');
    await expect(app).not.toHaveAttribute('data-car-color');
    await expect(app).not.toHaveAttribute('data-car-lighting');

    await key('car-dock-filmWidescreen').tap();
    await expect(themePanel.locator('.car-theme-section-current').first()).toHaveText('胶片宽银幕');
    await key('car-palette-deepTeal').tap();
    await expect(themePanel.locator('.car-theme-section-current').nth(1)).toHaveText('深海青');
    await expect(app).toHaveAttribute('data-liquid-palette', 'deepTeal');
    await key('car-spectrum-preset').tap();
    await expect(themePanel.locator('.car-theme-section-current').last()).toHaveText('跟随预设');
    await key('car-spectrum-neon').tap();
    await expect(themePanel.locator('.car-theme-section-current').last()).toHaveText('霓虹峰值');
    await page.locator('#tv-layer-effects [data-tv-focus-key="overlay-close"]').tap();
    await expect(themePanel).toHaveCount(0);
    const saved = await page.evaluate(() => localStorage.getItem('folia_car_player_look'));
    expect(saved).toBe(JSON.stringify({ dock: 'filmWidescreen', spectrum: 'neon', liquidMeshPalette: 'deepTeal' }));
});

test('car spectrum options persist and reserve space beside the open queue', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 480 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const samples = Array.from({ length: 8000 }, (_, index) =>
        String.fromCharCode(128 + Math.round(70 * Math.sin(2 * Math.PI * 440 * index / 8000)))).join('').repeat(30);
    await seedCarAudio(page, false, samples);
    await page.goto('/car.html');
    const key = (id: string) => page.locator(`[data-tv-focus-key="${id}"]`);
    const player = page.locator('#tv-layer-player');
    const canvas = player.locator('.car-spectrum-canvas');
    const openTheme = async () => {
        await key('car-section-settings').tap();
        await key('settings-effects').tap();
    };
    const closeTheme = () => page.locator('#tv-layer-effects [data-tv-focus-key="overlay-close"]').tap();
    await openTheme();
    await expect(page.locator('.car-spectrum-grid button')).toHaveCount(12);
    await expect(page.locator('.car-spectrum-grid .car-spectrum-thumb')).toHaveCount(12);
    expect(await page.locator('.car-spectrum-grid button').evaluateAll(
        buttons => buttons.map(button => button.textContent?.trim()),
    )).toEqual(Array.from({ length: 12 }, () => ''));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(page.locator('.car-spectrum-bars span').first()).toHaveCSS('animation-name', 'car-spectrum-bar');
    await expect(page.locator('.car-spectrum-ribbon-primary')).toHaveCSS('animation-name', 'car-spectrum-flow');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(key('car-spectrum-preset')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#tv-layer-effects .car-theme-section-current').last()).toHaveText('跟随预设');
    await key('car-spectrum-scope').tap();
    await expect(key('car-spectrum-scope')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#tv-layer-effects .car-theme-section-current').last()).toHaveText('数字示波器');
    await closeTheme();
    await page.reload();
    await key('car-play').tap();
    await expect(page.locator('.car-song-copy strong')).toHaveText('山间晚风');
    await key('car-open-player').tap();
    await expect(canvas).toHaveAttribute('data-car-spectrum-style', 'scope');
    const waveform = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
    await key('controls-play').tap();
    await expect(player).not.toHaveAttribute('data-car-playing', 'true');
    const resting = await waveform();
    await key('controls-play').tap();
    await expect(player).toHaveAttribute('data-car-playing', 'true');
    await expect.poll(waveform).not.toBe(resting);
    const backgroundWork = await canvas.evaluate(async element => {
        let hidden = true;
        let paints = 0;
        let samples = 0;
        const canvasPrototype = CanvasRenderingContext2D.prototype;
        const analyserPrototype = AnalyserNode.prototype;
        const clear = Object.getOwnPropertyDescriptor(canvasPrototype, 'clearRect')?.value as
            CanvasRenderingContext2D['clearRect'];
        const read = Object.getOwnPropertyDescriptor(analyserPrototype, 'getByteFrequencyData')?.value as
            AnalyserNode['getByteFrequencyData'];
        const previousVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => hidden ? 'hidden' : 'visible',
        });
        canvasPrototype.clearRect = function (x, y, w, h) {
            if (this.canvas === element) paints += 1;
            clear.call(this, x, y, w, h);
        };
        analyserPrototype.getByteFrequencyData = function (buffer) {
            samples += 1;
            read.call(this, buffer);
        };
        const waitForFrames = () => new Promise(resolve => setTimeout(resolve, 400));
        try {
            document.dispatchEvent(new Event('visibilitychange'));
            await waitForFrames();
            const background = { paints, samples };
            hidden = false;
            document.dispatchEvent(new Event('visibilitychange'));
            await waitForFrames();
            return { background, resumed: { paints, samples } };
        } finally {
            canvasPrototype.clearRect = clear;
            analyserPrototype.getByteFrequencyData = read;
            if (previousVisibility) Object.defineProperty(document, 'visibilityState', previousVisibility);
            else Reflect.deleteProperty(document, 'visibilityState');
            document.dispatchEvent(new Event('visibilitychange'));
        }
    });
    expect(backgroundWork.background).toEqual({ paints: 0, samples: 0 });
    expect(backgroundWork.resumed.paints).toBeGreaterThan(0);
    expect(backgroundWork.resumed.samples).toBeGreaterThan(0);
    for (const [dock, height] of [
        ['vinyl', 480], ['violetLyrics', 480], ['liquidMesh', 320], ['liquidMesh', 280], ['filmWidescreen', 480],
    ] as const) {
        await page.setViewportSize({ width: 800, height });
        await key('car-player-back').tap();
        await openTheme();
        await key(`car-dock-${dock}`).tap();
        await closeTheme();
        await key('car-open-player').tap();
        await key('controls-queue').tap();
        await expect(page.locator('#tv-layer-queue')).toBeVisible();
        await expect.poll(() => player.evaluate(element => {
            const bounds = (selector: string) => element.querySelector(selector)?.getBoundingClientRect();
            const spectrum = bounds('.car-spectrum-canvas');
            const seek = bounds('.car-seek-edge');
            const controls = bounds('.tv-control-main');
            const panel = document.querySelector('#tv-layer-queue')?.getBoundingClientRect();
            const art = bounds('.car-theme-art');
            const buttons = Array.from(element.querySelectorAll('.tv-control-buttons button'));
            const playerBounds = element.getBoundingClientRect();
            const spectrumAtBottom = element.getAttribute('data-car-dock') === 'liquidMesh';
            return Boolean(spectrum && seek && controls && panel && art && spectrum.width > 0
                && seek.bottom <= controls.top + 1
                && art.bottom <= spectrum.top + 1
                && (!spectrumAtBottom || (
                    Math.abs(spectrum.bottom - playerBounds.bottom) <= 1
                    && Math.abs(spectrum.width - playerBounds.width) <= 1
                    && controls.bottom <= spectrum.top + 1
                    && art.bottom <= seek.top + 1
                    && art.width >= 140
                    && (playerBounds.height < 320
                        || (art.y + art.height / 2) < (playerBounds.y + playerBounds.height / 2))
                ))
                && spectrum.right <= panel.left + 1
                && buttons.every(button => button.getBoundingClientRect().right <= panel.left + 1));
        })).toBe(true);
        await key('controls-queue').tap();
        await expect(page.locator('#tv-layer-queue')).toBeHidden();
    }
    await key('car-player-back').tap();
    await openTheme();
    await key('car-dock-violetLyrics').tap();
    await key('car-spectrum-off').tap();
    await closeTheme();
    await page.reload();
    await key('car-open-player').tap();
    await expect(player).toBeVisible();
    await expect(player.locator('.car-spectrum-canvas, .car-photon-wave-canvas')).toHaveCount(0);
});

async function seedCarAudio(page: Page, online = false, samples = String.fromCharCode(128).repeat(8000 * 30)) {
    // Supply a PCM clip at the media boundary, preserving the actual player and queue.
    const header = new Uint8Array(44);
    const pcm = new DataView(header.buffer);
    const encoder = new TextEncoder();
    header.set(encoder.encode('RIFF'));
    pcm.setUint32(4, 36 + 8000 * 30, true);
    header.set(encoder.encode('WAVEfmt '), 8);
    pcm.setUint32(16, 16, true);
    pcm.setUint16(20, 1, true);
    pcm.setUint16(22, 1, true);
    pcm.setUint32(24, 8000, true);
    pcm.setUint32(28, 8000, true);
    pcm.setUint16(32, 1, true);
    pcm.setUint16(34, 8, true);
    header.set(encoder.encode('data'), 36);
    pcm.setUint32(40, 8000 * 30, true);
    const clip = btoa(String.fromCharCode(...header) + samples);
    await page.route('**/tvPlaybackSource.ts*', async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('original')) return route.continue();
        url.searchParams.set('original', '1');
        await route.fulfill({ contentType: 'application/javascript', body: `
            export * from '${url.pathname}${url.search}';
            import { TvPlaybackSourceError } from '${url.pathname}${url.search}';
            export const loadTvSongAudio = async song => {
                const attempts = Number(sessionStorage.getItem('loads') || 0) + 1;
                sessionStorage.setItem('loads', String(attempts));
                const reason = sessionStorage.getItem('failure');
                if (reason === 'broken') return { song, localSong: null, audioSrc: 'data:audio/wav;base64,YnJva2Vu' };
                if (reason === 'local-file-unavailable') throw new TvPlaybackSourceError(reason);
                if (reason) throw new TvPlaybackSourceError(reason, {
                    case: reason, providerId: 'netease', operation: 'audio', facts: { signedOut: true },
                });
                if (sessionStorage.getItem('offline')) throw new TvPlaybackSourceError('unreachable');
                return { song, localSong: null, audioSrc: 'data:audio/wav;base64,${clip}' };
            };
            export const loadTvSongLyrics = async ({ song, onLyrics }) => onLyrics(song?.name === '日落公路'
                ? { lines: [
                    { startTime: 0, endTime: 5, fullText: '天色慢慢亮起来', words: [] },
                    { startTime: 5, endTime: 30, fullText: '风把夏天吹向了海', words: [] },
                ] } : null);
        ` });
    });
    await page.addInitScript(useOnline => {
        if (!localStorage.getItem('folia_car_player_look')) {
            localStorage.setItem('folia_car_player_look', JSON.stringify({ dock: 'violetLyrics' }));
        }
        localStorage.setItem('folia_recent_plays', JSON.stringify({
            '#local:': ['山间晚风', '日落公路', '遥远的海岸线'.repeat(10), '夜色渐浓', '星河', '城市漫游', '晴日', '晨光'].map((name, id) => ({
                name, id: id + 1, artists: [{ id, name: 'Folia Studio' }],
                album: { id, name, coverUrl: id === 0 ? 'https://p1.music.126.net/folia-car-fixture' : undefined },
                durationMs: 183000 + id * 7200, sourceRef: useOnline
                    ? { kind: 'online', providerId: 'netease', mediaId: String(id + 1) }
                    : { kind: 'local', mediaId: String(id + 1) },
            })),
        }));
    }, online);
}

test('system catalog plays just the selected song and yields to a newer car playback action', async ({ page }) => {
    await seedCarAudio(page, true);
    await page.addInitScript(() => {
        let listener: (() => void) | undefined;
        let pending: Promise<unknown> | undefined;
        let resolveSelection: (value: unknown) => void = () => undefined;
        const host = window as unknown as { Capacitor?: unknown; CapacitorCustomPlatform?: { name: string } };
        host.CapacitorCustomPlatform = { name: 'android' };
        host.Capacitor = {
            getPlatform: () => 'android',
            Plugins: {
                FoliaNative: {
                    updatePlaybackState: (payload: { queue: unknown[] }) => {
                        sessionStorage.setItem('testNativeQueueSize', String(payload.queue.length));
                        return Promise.resolve();
                    },
                    clearPlaybackState: () => Promise.resolve(),
                    updateCarMediaCatalog: ({ snapshot }: { snapshot: { recent: unknown[] } }) => {
                        sessionStorage.setItem('testRecentCatalogSize', String(snapshot.recent.length));
                    },
                    consumeCarCatalogSelection: () => {
                        const selection = pending;
                        pending = undefined;
                        if (selection) document.documentElement.dataset.testCatalogConsuming = 'true';
                        return selection ?? Promise.resolve({});
                    },
                    addListener: (event: string, handler: () => void) => {
                        if (event === 'carCatalogSelection') listener = handler;
                        return { remove: () => Promise.resolve() };
                    },
                },
            },
        };
        document.addEventListener('test-catalog-select', () => {
            pending = new Promise(resolve => { resolveSelection = resolve; });
            listener?.();
        });
        document.addEventListener('test-catalog-resolve', event => {
            resolveSelection((event as CustomEvent<unknown>).detail);
        });
    });
    await page.goto('/car.html');
    await expect.poll(() => page.evaluate(() => Number(sessionStorage.getItem('testRecentCatalogSize')))).toBeGreaterThan(1);
    const select = () => page.evaluate(() => {
        delete document.documentElement.dataset.testCatalogConsuming;
        document.dispatchEvent(new Event('test-catalog-select'));
    });
    const resolve = (id: number, key: string) => page.evaluate(detail => {
        document.dispatchEvent(new CustomEvent('test-catalog-resolve', { detail }));
    }, { id, group: 'recent', key });
    await select();
    await expect(page.locator('html')).toHaveAttribute('data-test-catalog-consuming', 'true');
    await resolve(1, 'online:netease:2');
    await expect(page.locator('.tv-control-song strong').first()).toHaveText('日落公路');
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('testNativeQueueSize'))).toBe('1');
    const audio = page.locator('audio').first();
    await expect(audio).toHaveJSProperty('paused', false);

    await select();
    await expect(page.locator('html')).toHaveAttribute('data-test-catalog-consuming', 'true');
    await page.locator('[data-tv-focus-key="controls-play"]').tap();
    await expect(audio).toHaveJSProperty('paused', true);
    await resolve(2, 'online:netease:1');
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await expect(audio).toHaveJSProperty('paused', true);
    await expect(page.locator('.tv-control-song strong').first()).toHaveText('日落公路');
    expect(await page.evaluate(() => sessionStorage.getItem('loads'))).toBe('1');
});

test('car restores paused audio at the saved queue position only', async ({ page }) => {
    await seedCarAudio(page);
    await page.route('https://p1.music.126.net/folia-car-fixture*', route => route.abort());
    await page.goto('/car.html', { waitUntil: 'commit' });
    const tap = (key: string) => page.locator(`[data-tv-focus-key="${key}"]`).tap();
    const audio = page.locator('audio').first();
    const position = () => audio.evaluate((el: HTMLAudioElement) => el.currentTime);
    await tap('car-play');
    await expect.poll(position).toBeGreaterThan(0);
    await tap('car-next');
    await expect(page.locator('.car-song-copy strong')).toHaveText('日落公路');
    await expect.poll(position).toBeGreaterThan(0);
    await tap('car-play');
    await audio.evaluate((el: HTMLAudioElement) => { el.currentTime = 16.5; });
    await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('folia_car_playback_position') || '{}') as { seconds?: number }).seconds)).toBe(16.5);
    await page.reload({ waitUntil: 'commit' });
    await expect(page.locator('.car-song-copy strong')).toHaveText('日落公路');
    await expect(audio).toHaveJSProperty('paused', true);
    const slider = page.locator('.tv-car-console input');
    await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(16.5, 1);
    await slider.evaluate((el: HTMLInputElement) => {
        el.value = '10';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.reload({ waitUntil: 'commit' });
    await expect(page.locator('.car-song-copy strong')).toHaveText('日落公路');
    await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(10, 1);
    await tap('car-play');
    await expect.poll(position).toBeGreaterThan(10);
    expect(await position()).toBeLessThan(12);
    await tap('car-next');
    await expect(page.locator('.car-song-copy strong')).toHaveText('遥远的海岸线'.repeat(10));
    await expect.poll(position).toBeLessThan(2);
    await expect(audio).toHaveJSProperty('paused', false);
});

test('car retries an unavailable online track once connectivity returns', async ({ page, context }) => {
    await seedCarAudio(page, true);
    await page.goto('/car.html');
    const play = page.locator('[data-tv-focus-key="car-play"]');
    await expect(play).toBeVisible();
    await page.evaluate(() => sessionStorage.setItem('offline', '1'));
    await context.setOffline(true);
    await play.tap();
    const loads = () => page.evaluate(() => Number(sessionStorage.getItem('loads')));
    await expect.poll(loads).toBe(1);
    await page.evaluate(() => sessionStorage.removeItem('offline'));
    await context.setOffline(false);
    await expect.poll(loads, { timeout: 5000 }).toBe(2);
    const audio = page.locator('audio').first();
    await expect(audio).toHaveJSProperty('paused', false);
    await audio.evaluate((el: HTMLAudioElement) => { el.currentTime = 12; });
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(12);
    await context.setOffline(true);
    await audio.evaluate((el: HTMLAudioElement) => {
        Object.defineProperty(el, 'error', { configurable: true, value: { code: 2 } });
        el.dispatchEvent(new Event('error'));
        Reflect.deleteProperty(el, 'error');
    });
    await context.setOffline(false);
    await expect.poll(loads, { timeout: 5000 }).toBe(3);
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(12);
    await expect(audio).toHaveJSProperty('paused', false);
});

test('car pause cancels offline recovery until the driver presses play', async ({ page, context }) => {
    await seedCarAudio(page, true);
    await page.goto('/car.html');
    const play = page.locator('[data-tv-focus-key="car-play"]');
    await expect(play).toBeVisible();
    const playLabel = await play.getAttribute('aria-label');
    await page.evaluate(() => sessionStorage.setItem('offline', '1'));
    await context.setOffline(true);
    await play.tap();
    const loads = () => page.evaluate(() => Number(sessionStorage.getItem('loads')));
    await expect.poll(loads).toBe(1);
    await expect.poll(() => play.getAttribute('aria-label')).not.toBe(playLabel);
    await play.tap();
    await expect.poll(() => play.getAttribute('aria-label')).toBe(playLabel);
    await page.evaluate(() => sessionStorage.removeItem('offline'));
    await context.setOffline(false);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    expect(await loads()).toBe(1);
    await expect(page.locator('audio').first()).toHaveJSProperty('paused', true);
    await play.tap();
    await expect.poll(loads).toBe(2);
    await expect(page.locator('audio').first()).toHaveJSProperty('paused', false);
});

test('car identifies playback failures in the toolbar and full player', async ({ page }, testInfo) => {
    await seedCarAudio(page, true);
    await page.addInitScript(() => localStorage.setItem('folia_tv_play_mode', 'single'));
    await page.goto('/car.html');
    const detail = page.locator('.car-song-copy small');
    await page.route('https://p1.music.126.net/folia-car-fixture*', route => route.abort());
    for (const [reason, message] of [
        ['sign-in-needed', '登录后才能播放'],
        ['subscription-required', '需要会员'],
        ['taken-down', '歌曲已下架'],
        ['no-audio', '未返回音频'],
        ['unreachable', '无法连接'],
    ]) {
        await page.evaluate(value => sessionStorage.setItem('failure', value), reason);
        await page.locator('[data-tv-focus-key="car-play"]').tap();
        if (reason === 'unreachable') await expect(detail).toContainText('正在重试');
        await expect(detail).toContainText(message);
    }
    await page.locator('[data-tv-focus-key="car-open-player"]').tap();
    await expect(page.locator('.car-theme-status')).toContainText('无法连接');
    await expect(page.locator('.car-cockpit')).toBeHidden();
    await expect(page.locator('.car-theme-status')).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('car-failure.png') });
});

test('car limits automatic skips, preserves login failures and cancels on pause', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await seedCarAudio(page, true);
    await page.goto('/car.html');
    const key = (id: string) => page.locator(`[data-tv-focus-key="${id}"]`);
    await key('car-section-settings').tap();
    await expect(key('settings-skip-unplayable')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('skip-setting.png') });
    const fail = (reason: string) => page.evaluate(value => sessionStorage.setItem('failure', value), reason);
    const detail = page.locator('.car-song-copy small');
    const loads = () => page.evaluate(() => Number(sessionStorage.getItem('loads')));
    await fail('sign-in-needed');
    await key('car-play').tap();
    await expect(detail).toContainText('登录后才能播放');
    await fail('taken-down');
    await key('car-play').tap();
    await expect(detail).toContainText('歌曲已下架 · 3 秒后跳到下一首');
    await key('car-play').tap();
    await expect(detail).toHaveText('歌曲已下架');
    expect(await loads()).toBe(2);
    await key('car-play').tap();
    await expect.poll(loads, { timeout: 10000 }).toBe(5);
    await expect(detail).toHaveText('歌曲已下架');
    await expect(page.locator('.car-song-copy strong')).toHaveText('遥远的海岸线'.repeat(10));
    await page.evaluate(() => sessionStorage.removeItem('failure'));
    await key('car-play').tap();
    await expect(page.locator('audio').first()).toHaveJSProperty('paused', false);
});

test('car skips missing local tracks and allows cancelling decoder errors', async ({ page }) => {
    await seedCarAudio(page);
    await page.goto('/car.html');
    const play = page.locator('[data-tv-focus-key="car-play"]');
    const detail = page.locator('.car-song-copy small');
    await page.evaluate(() => sessionStorage.setItem('failure', 'local-file-unavailable'));
    await play.tap();
    await expect(detail).toContainText('本地文件不可用 ·');
    await page.evaluate(() => sessionStorage.removeItem('failure'));
    await expect(page.locator('.car-song-copy strong')).toHaveText('日落公路');
    const audio = page.locator('audio').first();
    await expect(audio).toHaveJSProperty('paused', false);
    await audio.evaluate((el: HTMLAudioElement) => {
        el.pause();
        Object.defineProperty(el, 'error', { configurable: true, value: { code: 3 } });
        el.dispatchEvent(new Event('error'));
    });
    await expect(detail).toContainText('秒后跳到下一首');
    await play.tap();
    await expect(detail).not.toContainText('秒后跳到下一首');
    await expect(audio).toHaveJSProperty('paused', true);
});

test('car rejects invalid audio, exhausts the online retry budget and skips once', async ({ page }) => {
    await seedCarAudio(page, true);
    await page.addInitScript(() => localStorage.setItem('folia_auto_skip_unplayable', 'true'));
    await page.goto('/car.html');
    await page.evaluate(() => sessionStorage.setItem('failure', 'broken'));
    await page.locator('[data-tv-focus-key="car-play"]').tap();
    const detail = page.locator('.car-song-copy small');
    await expect(detail).toContainText('音频无法播放 ·');
    expect(await page.evaluate(() => sessionStorage.getItem('loads'))).toBe('4');
    await page.evaluate(() => sessionStorage.removeItem('failure'));
    await expect(page.locator('.car-song-copy strong')).toHaveText('日落公路');
    await expect(page.locator('audio').first()).toHaveJSProperty('paused', false);
});

test('car rail puts search above settings, settings offer folder browser, recommend target, and auto-resume', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
        localStorage.setItem('folia_car_performance_tier', 'high');
        localStorage.setItem('folia_car_nav_audio_mode', 'duck');
        localStorage.setItem('folia_car_loudness_balance', 'true');
    });
    await seedCarAudio(page);
    await page.goto('/car.html');
    const key = (id: string) => page.locator(`[data-tv-focus-key="${id}"]`);

    const railKeys = await page.locator('.car-rail button[data-tv-focus-key]').evaluateAll(
        elements => elements.map(el => el.getAttribute('data-tv-focus-key')),
    );
    expect(railKeys.indexOf('home-search')).toBe(railKeys.indexOf('car-section-settings') - 1);

    await key('car-section-settings').tap();
    await key('settings-local-dirs').tap();
    await expect(page.locator('.car-settings-dirs input[type="text"]')).toHaveCount(0);
    await expect(key('settings-dir-browse')).toHaveCount(0);
    await expect(page.getByTestId('car-dir-browser')).toBeVisible();

    await key('settings-recommend-target').tap();
    await key('settings-recommend-daily').tap();
    expect(await page.evaluate(() => localStorage.getItem('folia_car_recommend_target'))).toBe('daily');

    await expect(key('settings-performance')).toHaveCount(0);
    await expect(key('settings-nav-audio')).toHaveCount(0);
    await expect(key('settings-audio-fx')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-car-perf', 'eco');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('folia_car_performance_tier'))).toBeNull();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('folia_car_nav_audio_mode'))).toBeNull();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('folia_car_loudness_balance'))).toBeNull();

    await key('settings-auto-resume').tap();
    expect(await page.evaluate(() => localStorage.getItem('folia_car_auto_resume'))).toBe('true');

    await key('car-play').tap();
    const audio = page.locator('audio').first();
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0);
    await key('car-play').tap();
    await audio.evaluate((el: HTMLAudioElement) => { el.currentTime = 11.5; });
    await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('folia_car_playback_position') || '{}') as { seconds?: number }).seconds)).toBe(11.5);

    await page.addInitScript(() => {
        const originalPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (...args) {
            sessionStorage.setItem('autoResumePlayCalled', '1');
            return originalPlay.apply(this, args);
        };
    });
    await page.evaluate(() => sessionStorage.removeItem('loads'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-car-perf', 'eco');
    await expect(page.locator('.car-song-copy strong')).toHaveText('山间晚风');
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('loads'))).toBe('1');
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('autoResumePlayCalled'))).toBe('1');
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeCloseTo(11.5, 0);
});

test('car split-screen layouts keep settings compact and the queue chrome minimal', async ({ page }) => {
    const key = (name: string) => page.locator(`[data-tv-focus-key="${name}"]`);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 720, height: 540 });
    await page.addInitScript(() => {
        localStorage.setItem('folia_app_language', 'zh-CN');
    });
    await page.route('**/src/services/db.ts*', async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('original')) return route.continue();
        url.searchParams.set('original', '1');
        const original = JSON.stringify(url.pathname + url.search);
        await route.fulfill({ contentType: 'application/javascript', body: `
            export * from ${original};
            import { getFromCache as read } from ${original};
            const songs = [
                {
                    id: 'split-1',
                    name: '海边日落',
                    artists: [{ id: 'a1', name: '林间风' }],
                    album: { id: 'al1', name: '海岸线', picUrl: '' },
                    durationMs: 185000,
                    sourceRef: { kind: 'local', mediaId: 'split-1' },
                    localRef: { songId: 'split-1' },
                },
                {
                    id: 'split-2',
                    name: '高速巡航',
                    artists: [{ id: 'a2', name: '夜行者' }],
                    album: { id: 'al2', name: '午夜公路', picUrl: '' },
                    durationMs: 240000,
                    sourceRef: { kind: 'local', mediaId: 'split-2' },
                    localRef: { songId: 'split-2' },
                },
            ];
            export const getFromCache = key => key === 'last_queue'
                ? Promise.resolve(songs)
                : key === 'last_song' ? Promise.resolve(songs[0]) : read(key);
        ` });
    });

    await page.goto('/car.html');
    await expect(page.locator('.car-cockpit')).toBeVisible();
    await expect(key('car-section-settings')).toBeVisible();

    // Verify retired audio/performance settings stay absent in split-screen size.
    await key('car-section-settings').tap();
    await expect(key('settings-performance')).toHaveCount(0);
    await expect(key('settings-nav-audio')).toHaveCount(0);
    await expect(key('settings-audio-fx')).toHaveCount(0);
    await expect(key('settings-effects')).toBeVisible();

    // Open queue in narrow split-screen (640x720) and verify the header is fully gone.
    await page.setViewportSize({ width: 640, height: 720 });
    await key('car-open-player').click();
    await key('controls-queue').click();
    await expect(page.locator('#tv-layer-queue')).toBeVisible();
    await expect(page.locator('#tv-layer-queue header')).toHaveCount(0);
    await expect(page.locator('#tv-layer-queue .tv-track-row')).toHaveCount(2);
});

test('clicking recommend opens its queue in the right pane, focuses the recommend tab, and plays immediately', async ({ page }) => {
    const key = (name: string) => page.locator(`[data-tv-focus-key="${name}"]`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedCarAudio(page);
    await page.addInitScript(() => {
        localStorage.setItem('folia_car_recommend_target', 'daily');
    });
    await page.route('**/src/tv/hooks/useTvAccount.ts*', async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('original')) return route.continue();
        url.searchParams.set('original', '1');
        const original = JSON.stringify(url.pathname + url.search);
        await route.fulfill({
            contentType: 'application/javascript',
            body: `
                import { useTvAccount as baseUseTvAccount } from ${original};
                export const useTvAccount = options => {
                    const model = baseUseTvAccount(options);
                    return {
                        ...model,
                        isAuthenticated: true,
                        activeProviderId: 'netease',
                        activeAccount: {
                            status: 'authenticated',
                            user: { id: 42, nickname: 'Driver' },
                            collections: [],
                            likedSongIds: [],
                        },
                    };
                };
            `,
        });
    });
    await page.route('**/src/services/onlineMusic/omni.ts*', async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('original')) return route.continue();
        url.searchParams.set('original', '1');
        const original = JSON.stringify(url.pathname + url.search);
        await route.fulfill({
            contentType: 'application/javascript',
            body: `
                import * as orig from ${original};
                export * from ${original};
                const dailySongs = [
                    {
                        id: 901, name: '晨雾微光', artists: [{ id: 1, name: '云端乐队' }],
                        album: { id: 1, name: '晨间' }, durationMs: 185000,
                        sourceRef: { kind: 'local', mediaId: '901' },
                    },
                    {
                        id: 902, name: '午后晴空', artists: [{ id: 2, name: '风筝电台' }],
                        album: { id: 2, name: '晴天' }, durationMs: 201000,
                        sourceRef: { kind: 'local', mediaId: '902' },
                    },
                ];
                export const omni = new Proxy(orig.omni, {
                    get(target, prop, receiver) {
                        if (prop === 'getHomeFeed') {
                            return async () => ({ personalFm: [], dailySongs, recommendedCollections: [] });
                        }
                        if (prop === 'getDailySongs') {
                            return async refresh => refresh ? [
                                { ...dailySongs[0], id: 903, name: '雨后晚风', sourceRef: { kind: 'local', mediaId: '903' } },
                            ] : dailySongs;
                        }
                        const value = Reflect.get(target, prop, receiver);
                        return typeof value === 'function' ? value.bind(target) : value;
                    },
                });
            `,
        });
    });

    await page.goto('/car.html');
    await expect(page.locator('.car-cockpit')).toBeVisible();
    await key('car-section-settings').tap();
    await expect(key('car-section-settings')).toHaveAttribute('data-car-active', 'true');

    await key('car-section-radio').tap();
    const rightQueue = page.locator('[data-car-recommend-queue="daily"]');
    await expect(rightQueue).toBeVisible();
    await expect(rightQueue.locator('h2')).toHaveText('每日推荐');
    await expect(rightQueue.locator('.car-row')).toHaveCount(2);
    await expect(key('car-section-radio')).toHaveAttribute('data-car-active', 'true');
    await expect(key('car-section-settings')).not.toHaveAttribute('data-car-active', 'true');
    await expect(key('car-section-radio')).toBeFocused();
    await expect(page.locator('.car-song-copy strong')).toHaveText('晨雾微光');
    await expect(page.locator('#tv-layer-player')).toHaveCount(0);

    await key('recommend-queue-1').click();
    await expect(page.locator('.car-song-copy strong')).toHaveText('午后晴空');

    await key('car-section-radio').tap();
    await expect(rightQueue.locator('.car-row')).toHaveCount(1);
    await expect(rightQueue).toContainText('雨后晚风');
    await expect(page.locator('.car-song-copy strong')).toHaveText('午后晴空');
    await key('recommend-queue-0').click();
    await expect(page.locator('.car-song-copy strong')).toHaveText('雨后晚风');
});

test('all four player themes keep circular dock buttons in both modern and legacy WebView fallback modes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await seedCarAudio(page);
    const themes = ['vinyl', 'violetLyrics', 'liquidMesh', 'filmWidescreen'] as const;
    const buttonKeys = [
        'controls-prev',
        'controls-play',
        'controls-next',
        'controls-play-mode',
        'controls-like',
    ];

    const assertCircularButtons = async (label: string) => {
        const metrics = await page.evaluate((keys) => keys.map(focusKey => {
            const el = document.querySelector<HTMLElement>(`.car-themed-player [data-tv-focus-key="${focusKey}"]`);
            const rect = el?.getBoundingClientRect();
            return {
                focusKey,
                width: rect?.width ?? 0,
                height: rect?.height ?? 0,
            };
        }), buttonKeys);
        for (const item of metrics) {
            expect(item.width, `${label} ${item.focusKey} width`).toBeGreaterThanOrEqual(36);
            expect(item.height, `${label} ${item.focusKey} height`).toBeGreaterThanOrEqual(36);
            expect(Math.abs(item.width - item.height), `${label} ${item.focusKey} aspect (${item.width}x${item.height})`).toBeLessThanOrEqual(1.5);
        }
    };

    for (const dock of themes) {
        if (dock === themes[0]) {
            await page.goto('/car.html');
        }
        await page.evaluate((targetDock) => {
            localStorage.setItem('folia_car_player_look', JSON.stringify({ dock: targetDock }));
        }, dock);
        await page.reload();
        await page.locator('[data-tv-focus-key="car-play"]').click();
        await expect(page.locator('.car-song-copy strong')).toHaveText('山间晚风');
        await page.locator('[data-tv-focus-key="car-open-player"]').click();
        const player = page.locator(`.car-themed-player[data-car-dock="${dock}"]`);
        await expect(player).toBeVisible();
        await assertCircularButtons(`${dock}:modern`);

        // Simulate Chromium 83 WebView: strip @supports (width: 1cqw) rules and enable legacy-flex-gap.
        await page.evaluate(() => {
            document.documentElement.classList.add('legacy-flex-gap');
            for (const sheet of Array.from(document.styleSheets)) {
                let rules: CSSRuleList;
                try {
                    rules = sheet.cssRules;
                } catch {
                    continue;
                }
                for (let index = rules.length - 1; index >= 0; index -= 1) {
                    const rule = rules[index];
                    if (rule instanceof CSSSupportsRule && rule.conditionText.includes('cqw')) {
                        sheet.deleteRule(index);
                    }
                }
            }
        });
        await assertCircularButtons(`${dock}:legacy`);
    }
});
