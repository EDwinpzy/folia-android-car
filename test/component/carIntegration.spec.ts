import { expect, test } from './fixtures';

// Exercise the settings component under the car renderer's real CSS and language detection.
test.use({ locale: 'zh-CN', viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
    await page.route(url => /^https?:$/.test(url.protocol) && url.hostname !== '127.0.0.1', route => route.abort());
    await page.goto('/car.html');
    await expect(page.locator('[data-tv-focus-key="car-section-settings"]')).toBeVisible();
});

test('FoliaNative controls, boot overlap, default player and redacted diagnostics', async ({ page }, testInfo) => {
    await page.evaluate(() => {
        let refreshed = false;
        const state = {
            recovery: true, keys: true, metadata: true, voice: true, boot: false, lyrics: false,
            report: 'DiLink · OK\ntoken=private',
        };
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async (text: string) => { document.body.dataset.copied = text; } },
        });
        Object.assign(window, { Capacitor: {
            getPlatform: () => 'android',
            Plugins: { FoliaNative: {
                getCarIntegration: async () => {
                    if (refreshed) throw new Error('offline');
                    if (state.lyrics) {
                        refreshed = true;
                        return { ...state, report: 'latest event' };
                    }
                    return state;
                },
                setCarIntegration: async ({ key, enabled }: { key: string; enabled: boolean }) => {
                    if (key === 'keys' && enabled) throw new Error('failed');
                    Object.assign(state, { [key]: enabled, report: key + '=' + enabled + '\ntoken=private' });
                    return state;
                },
                openDefaultMusicSettings: async () => ({ opened: true, mode: 'default-apps' }),
            } },
        } });
    });
    const row = (id: string) => page.locator(`[data-tv-focus-key="settings-${id}"]`);
    await page.locator('[data-tv-focus-key="car-section-settings"]').click();
    const region = page.getByRole('region', { name: '车机适配' });
    await expect(region.getByRole('switch')).toHaveCount(6);
    await expect(region).not.toContainText('private');
    await region.evaluate(node => node.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: testInfo.outputPath('integration.png') });
    await row('default').click();
    await expect(region.getByRole('status')).toBeVisible();
    const boot = row('integration-boot');
    await row('auto-resume').click();
    await expect(boot).toBeDisabled();
    await expect(boot).toContainText('已包含');
    await row('auto-resume').click();
    await expect(boot).toBeEnabled();
    for (const key of ['recovery', 'keys', 'metadata', 'voice', 'boot', 'lyrics']) {
        const button = row('integration-' + key);
        const initial = key !== 'boot' && key !== 'lyrics';
        await expect(button).toHaveAttribute('aria-checked', String(initial));
        await button.click();
        await expect(button).toHaveAttribute('aria-checked', String(!initial));
        await expect(region.locator('pre')).toHaveText(key + '=' + !initial + '\n[…]');
    }
    await row('copy-report').click();
    await expect(page.locator('body')).toHaveAttribute('data-copied', 'lyrics=true\n[…]');
    await row('refresh-report').click();
    await expect(region.locator('pre')).toHaveText('latest event');
    await row('refresh-report').click();
    await expect(region.getByRole('alert')).toContainText('刷新失败');
    await expect(region.locator('pre')).toHaveText('latest event');
    await row('integration-keys').click();
    await expect(region.getByRole('alert')).toContainText('保存失败');
    await expect(row('integration-keys')).toHaveAttribute('aria-checked', 'false');
});

test('missing plugin leaves default player accessible and boot consumption fails closed', async ({ page }) => {
    await page.locator('[data-tv-focus-key="car-section-settings"]').click();
    const region = page.getByRole('region', { name: '车机适配' });
    await expect(region).toContainText('当前设备不支持');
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

for (const [locale, title] of [['en-US', 'Car integration'], ['id-ID', 'Integrasi mobil']]) {
    test.describe(locale, () => {
        test.use({ locale, viewport: { width: 960, height: 540 } });
        test('localized controls fit a compact display', async ({ page }) => {
            await page.evaluate(() => {
                Object.assign(window, { Capacitor: {
                    getPlatform: () => 'android',
                    Plugins: { FoliaNative: {
                        getCarIntegration: async () => ({
                            recovery: false, keys: true, metadata: false, voice: true, boot: true, lyrics: false,
                            report: 'DiLink / Android',
                        }),
                        setCarIntegration: async () => { throw new Error('read only'); },
                    } },
                } });
            });
            await page.locator('[data-tv-focus-key="car-section-settings"]').click();
            const region = page.getByRole('region', { name: title });
            await expect(region.getByRole('switch')).toHaveCount(6);
            await expect(region.getByRole('switch').nth(4)).toBeChecked();
            await expect(region).not.toContainText('tv.car.');
            expect(await region.locator('button, .car-settings-label').evaluateAll(nodes =>
                nodes.every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
        });
    });
}
