import { expect, test } from './fixtures';

// Exercise the settings component under the car renderer's real CSS and language detection.
test.use({ locale: 'zh-CN', viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
    await page.route(url => /^https?:$/.test(url.protocol) && url.hostname !== '127.0.0.1', route => route.abort());
    await page.goto('/car.html');
    await expect(page.locator('[data-tv-focus-key="car-section-settings"]')).toBeVisible();
});

test('car integration toggles and diagnostics stay hidden; default player remains', async ({ page }) => {
    await page.evaluate(() => {
        Object.assign(window, { Capacitor: {
            getPlatform: () => 'android',
            Plugins: { FoliaNative: {
                getCarIntegration: async () => ({
                    recovery: true, keys: true, metadata: true, voice: true, boot: true, lyrics: true, report: 'DiLink',
                }),
                setCarIntegration: async () => { throw new Error('hidden'); },
                openDefaultMusicSettings: async () => ({ opened: true, mode: 'default-apps' }),
            } },
        } });
    });
    await page.locator('[data-tv-focus-key="car-section-settings"]').click();
    const region = page.getByRole('region', { name: '车机适配' });
    await expect(region.getByRole('switch')).toHaveCount(0);
    await expect(region).not.toContainText('车机诊断');
    await expect(region.locator('pre')).toHaveCount(0);
    await page.locator('[data-tv-focus-key="settings-default"]').click();
    await expect(region.getByRole('status')).toBeVisible();
});
test('missing plugin leaves default player accessible and boot consumption fails closed', async ({ page }) => {
    await page.locator('[data-tv-focus-key="car-section-settings"]').click();
    const region = page.getByRole('region', { name: '车机适配' });
    await expect(region.getByRole('switch')).toHaveCount(0);
    await expect(region.getByRole('button', { name: '默认播放器' })).toBeEnabled();
    expect(await page.evaluate(async () => {
        const path = '/src/car/androidCarSettings.ts';
        const { consumeBootResume } = await import(path) as typeof import('../../src/car/androidCarSettings');
        const missing = await consumeBootResume();
        let calls = 0;
        Object.assign(window, { Capacitor: {
            getPlatform: () => 'android',
            Plugins: { FoliaNative: { consumeBootResume: async () => {
                if (++calls > 2) throw new Error('unavailable');
                return { resume: calls === 1 };
            } } },
        } });
        return [missing, await consumeBootResume(), await consumeBootResume(), await consumeBootResume()];
    })).toEqual([false, true, false, false]);
});
