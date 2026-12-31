import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PLAYER_STYLES_DIR = resolve(process.cwd(), 'src/car/playerStyles');

const stripSupportsCqwBlocks = (css: string): string => {
    const marker = /@supports\s*\([^)]*cqw[^)]*\)\s*\{/g;
    let result = '';
    let cursor = 0;
    let match = marker.exec(css);
    while (match) {
        result += css.slice(cursor, match.index);
        let depth = 1;
        let index = match.index + match[0].length;
        while (index < css.length && depth > 0) {
            if (css[index] === '{') depth += 1;
            else if (css[index] === '}') depth -= 1;
            index += 1;
        }
        cursor = index;
        marker.lastIndex = index;
        match = marker.exec(css);
    }
    return result + css.slice(cursor);
};

describe('car playerStyles legacy WebView cqw compatibility', () => {
    it('guards every var()+cqw declaration and cqw custom property behind @supports (width: 1cqw)', () => {
        const files = readdirSync(PLAYER_STYLES_DIR).filter(name => name.endsWith('.css'));
        const violations: string[] = [];

        for (const file of files) {
            const content = readFileSync(resolve(PLAYER_STYLES_DIR, file), 'utf8');
            const unguarded = stripSupportsCqwBlocks(content);
            const lines = unguarded.split(/\r?\n/);
            for (let index = 0; index < lines.length; index += 1) {
                const line = lines[index];
                if (!/\bcqw\b/.test(line)) continue;
                const mixesVarAndCqw = /var\s*\(/.test(line);
                const definesCustomPropWithCqw = /^\s*--[a-z0-9-]+\s*:/i.test(line);
                if (mixesVarAndCqw || definesCustomPropWithCqw) {
                    violations.push(`${file}:${index + 1}: ${line.trim()}`);
                }
                const propMatch = line.match(/^\s*([a-z-]+)\s*:/i);
                if (propMatch) {
                    const propName = propMatch[1].toLowerCase();
                    const prevLine = lines[index - 1] ?? '';
                    const hasSamePropFallback = new RegExp(`^\\s*${propName}\\s*:`, 'i').test(prevLine)
                        || new RegExp(`${propName}\\s*:[^;]*;\\s*${propName}\\s*:[^;]*\\bcqw\\b`, 'i').test(line);
                    if (!hasSamePropFallback) {
                        violations.push(`${file}:${index + 1} (missing fallback): ${line.trim()}`);
                    }
                }
            }
        }

        expect(violations).toEqual([]);
    });

    it('keeps square fallback and @supports cqw sizing for dock buttons', () => {
        const dockCss = readFileSync(resolve(PLAYER_STYLES_DIR, 'dock.css'), 'utf8');
        expect(dockCss).toContain('@supports (width: 1cqw)');
        expect(dockCss).toContain('height: min(var(--car-player-action-size), var(--car-control-width));');
        expect(dockCss).toContain('flex: 0 0 auto;');
    });
});
