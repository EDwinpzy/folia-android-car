// Receives bounded car media reports and stores them in the server-only table.
const cloudbase = require('@cloudbase/node-sdk');
const { randomUUID } = require('node:crypto');

const MAX_BYTES = 128 * 1024;
const PACKAGE = /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/;
const COMPONENT = /^[A-Za-z0-9_.$]+$/;
const STATUS = new Set(['ok', 'truncated', 'unavailable']);
const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });

const text = (value, max) => {
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) {
        throw new Error('Invalid text');
    }
    return value;
};

const matching = (value, max, pattern) => {
    const result = text(value, max);
    if (!pattern.test(result)) throw new Error('Invalid value');
    return result;
};

const boolean = value => {
    if (typeof value !== 'boolean') throw new Error('Invalid boolean');
    return value;
};

const list = (value, max, parse) => {
    if (!Array.isArray(value) || value.length > max) throw new Error('Invalid list');
    return value.map(parse);
};

const status = value => {
    if (!STATUS.has(value)) throw new Error('Invalid status');
    return value;
};

const appEntry = value => ({
    packageName: matching(value.packageName, 200, PACKAGE),
    component: matching(value.component, 300, COMPONENT),
    label: text(value.label, 100),
    system: boolean(value.system),
});

const interfaceNames = items => list(items, 6, item =>
    matching(item, 16, /^(music|player|search|viewAudio|browser|mediaButton)$/));

const parseMediaDetails = value => {
    const center = value.center;
    if (!center || !['ok', 'unavailable'].includes(center.status)) throw new Error('Invalid center');
    return {
        center: center.status === 'unavailable' ? { status: 'unavailable' } : {
            status: 'ok',
            version: text(center.version, 80),
            code: matching(center.code, 20, /^-?[0-9]+$/),
            interfaces: interfaceNames(center.interfaces),
            failed: interfaceNames(center.failed ?? []),
        },
        events: list(value.events, 32, event => {
            if (!Array.isArray(event) || event.length !== 3 || !Number.isInteger(event[0])
                || event[0] < 0 || event[0] > 900) throw new Error('Invalid event');
            return [
                event[0],
                matching(event[1], 20, /^(browse|seek|queue|search|mediaId|(?:activity|button):(?:play|pause|next|previous|stop|toggle)|play|pause|next|previous|stop|focusLoss|suppressed|unsuppressed)$/),
                matching(event[2], 8, /^(byd|systemUI|unknown|other)$/),
            ];
        }),
    };
};

const parseReport = value => {
    if (!value || ![1, 2].includes(value.schemaVersion) || !value.device) throw new Error('Invalid report');
    const device = value.device;
    if (!Number.isInteger(device.sdk) || device.sdk < 24 || device.sdk > 100) throw new Error('Invalid SDK');
    const defaultMusic = text(value.defaultMusic, 500);
    if (defaultMusic !== 'unavailable' && defaultMusic !== 'chooser' && !/^[A-Za-z0-9_.]+\/[A-Za-z0-9_.$]+$/.test(defaultMusic)) {
        throw new Error('Invalid default music component');
    }
    const foliaSession = matching(value.foliaSession, 100,
        /^(?:foregroundPlayback=false|session=(?:true|false) playing=(?:true|false) native=(?:true|false)(?: suppression=\d+)?)$/);
    return {
        schemaVersion: value.schemaVersion,
        ...(value.schemaVersion === 2 ? parseMediaDetails(value) : {}),
        appVersion: text(value.appVersion, 80),
        device: {
            manufacturer: text(device.manufacturer, 80),
            model: text(device.model, 100),
            androidRelease: text(device.androidRelease, 80),
            sdk: device.sdk,
            build: text(device.build, 120),
        },
        musicQuery: status(value.musicQuery),
        musicApps: list(value.musicApps, 80, appEntry),
        defaultMusic,
        browserQuery: status(value.browserQuery),
        browserServices: list(value.browserServices, 80, item => ({
            ...appEntry(item),
            exported: boolean(item.exported),
            permission: text(item.permission, 200),
        })),
        browserClients: list(value.browserClients, 12, item => matching(item, 200, PACKAGE)),
        foliaSession,
    };
};

const response = (statusCode, body) => ({
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
});

exports.main = async event => {
    if (event?.httpMethod !== 'POST') return response(405, { ok: false });
    if (typeof event.body !== 'string' || Buffer.byteLength(event.body, 'utf8') > MAX_BYTES * 2) {
        return response(413, { ok: false });
    }
    let report;
    try {
        const body = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
        if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) return response(413, { ok: false });
        report = parseReport(JSON.parse(body));
    } catch {
        return response(400, { ok: false });
    }
    try {
        const reportId = randomUUID();
        const { error } = await app.rdb().from('folia_car_media_diagnostics').insert({ id: reportId, report });
        if (error) {
            console.warn('[CarMediaDiagnostics] storage failed', String(error.code ?? 'unknown').slice(0, 40));
            return response(error.code === 'P0001' ? 429 : 503, { ok: false });
        }
        return response(200, { ok: true, reportId });
    } catch {
        return response(503, { ok: false });
    }
};
