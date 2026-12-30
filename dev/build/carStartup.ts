// Inline only the two known synchronous car scripts, preserving their original execution order.
export const inlineCarStartup = (
    html: string,
    entry: string,
    target: string | undefined,
    read: (source: string) => string,
) => {
    if (entry !== '/car.html' || target !== 'capacitor') return html;
    let previous = -1;
    let output = html;
    const moduleStart = html.indexOf('<script type="module"');
    for (const source of ['runtime-config.js', 'carLegacyWebViewPolyfills.js']) {
        const tag = `<script src="/${source}"></script>`;
        const index = html.indexOf(tag);
        if (index <= previous || index >= moduleStart || html.lastIndexOf(tag) !== index) {
            throw new Error(`Expected one synchronous ${source} before the car module`);
        }
        previous = index;
        const code = read(source);
        if (/<\/script/i.test(code)) throw new Error(`Unsafe inline car script: ${source}`);
        output = output.replace(tag, () => `<script>\n${code}\n</script>`);
    }
    return output;
};
