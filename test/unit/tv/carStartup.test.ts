import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { inlineCarStartup } from '../../../dev/build/carStartup';

// Exercise the checked-in entry so changes to the classic script tags cannot silently undo the optimization.
const page = readFileSync('car.html', 'utf8');
const read = (name: string) => readFileSync(`public/${name}`, 'utf8');

it('embeds both car scripts before the module in the Android build only', () => {
    const html = inlineCarStartup(page, '/car.html', 'capacitor', read);
    const config = html.indexOf(read('runtime-config.js'));
    const polyfills = html.indexOf(read('carLegacyWebViewPolyfills.js'));
    expect(config).toBeGreaterThan(0);
    expect(polyfills).toBeGreaterThan(config);
    expect(html.indexOf('<script type="module"')).toBeGreaterThan(polyfills);
    expect(html).not.toContain('src="/runtime-config.js"');
    expect(html).not.toContain('src="/carLegacyWebViewPolyfills.js"');
    expect(inlineCarStartup(page, '/car.html', 'web', read)).toBe(page);
    for (const entry of ['/tv.html', '/index.html']) {
        expect(inlineCarStartup(page, entry, 'capacitor', read)).toBe(page);
    }
});

it('rejects missing, reordered, duplicate and unsafe startup scripts', () => {
    const tag = '<script src="/runtime-config.js"></script>';
    const build = (html: string) => inlineCarStartup(html, '/car.html', 'capacitor', read);
    expect(() => build(page.replace(tag, ''))).toThrow();
    expect(() => build(page.replace(tag, '') + tag)).toThrow();
    expect(() => build(tag + page)).toThrow();
    expect(() => inlineCarStartup(page, '/car.html', 'capacitor', () => '</script>')).toThrow();
});
