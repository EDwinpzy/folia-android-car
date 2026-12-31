import { useEffect, useState } from 'react';
import { Check, ChevronRight, Copy, ListMusic, Mic, Monitor, Music2, Power, RefreshCw, RotateCcw, SkipForward } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { copyText } from '../utils/system/clipboard';
import {
    getCarIntegration, integrationKeys, openDefaultMusicPlayerSettings, setCarIntegration,
    type CarIntegration, type IntegrationKey,
} from './androidCarSettings';

// Native integration preferences belong to the head unit. Never mirror them in web storage.
const rows = {
    recovery: { icon: RotateCcw, color: 'blue' },
    keys: { icon: SkipForward, color: 'purple' },
    metadata: { icon: ListMusic, color: 'pink' },
    voice: { icon: Mic, color: 'blue' },
    boot: { icon: Power, color: 'green' },
    lyrics: { icon: Monitor, color: 'amber' },
};

export const CarIntegrationSettings = ({ autoResumeOnLaunch }: { autoResumeOnLaunch: boolean }) => {
    const { t } = useTranslation();
    const [snapshot, setSnapshot] = useState<CarIntegration | null>();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState('');
    const [defaultsNotice, setDefaultsNotice] = useState('');
    const [copyNotice, setCopyNotice] = useState('');

    useEffect(() => {
        let cancelled = false;
        void getCarIntegration().then(result => {
            if (!cancelled) setSnapshot(result);
        });
        return () => { cancelled = true; };
    }, []);

    const openDefaults = async () => {
        setDefaultsNotice('tv.car.openingSettings');
        const result = await openDefaultMusicPlayerSettings();
        setDefaultsNotice(result.opened ? 'tv.car.settingsOpened' : 'tv.car.unavailable');
    };

    const update = async (key?: IntegrationKey) => {
        if (!snapshot || busy || (key === 'boot' && autoResumeOnLaunch)) return;
        setBusy(true);
        setCopyNotice('');
        const next = key ? await setCarIntegration({ key, enabled: !snapshot[key] }) : await getCarIntegration();
        if (next) setSnapshot(next);
        setFailure(next ? '' : key ? 'tv.car.integration.saveFailed' : 'tv.car.integration.refreshFailed');
        setBusy(false);
    };

    const copy = async (report: string) => {
        try {
            await copyText(report);
            setCopyNotice('tv.car.integration.copied');
        } catch {
            setCopyNotice('tv.car.integration.copyFailed');
        }
    };

    return (
        <section className="car-integration" aria-labelledby="car-integration-title">
            <h2 id="car-integration-title" className="car-settings-section-title">{t('tv.car.integration.title')}</h2>
            <div className="car-settings-group">
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-default"
                    disabled={defaultsNotice === 'tv.car.openingSettings'} onClick={() => void openDefaults()}>
                    <span className="car-settings-icon is-green"><Music2 size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.defaultPlayer')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                {defaultsNotice && <p className="car-settings-footnote" role="status">{t(defaultsNotice)}</p>}
                {snapshot && integrationKeys.map(key => {
                    const { icon: Icon, color } = rows[key];
                    const included = key === 'boot' && autoResumeOnLaunch;
                    const hint = included ? 'included' : key === 'voice' || key === 'boot' || key === 'lyrics' ? key : null;
                    return (
                        <button key={key} type="button" role="switch" aria-checked={snapshot[key]}
                            aria-labelledby={`integration-${key}`} aria-describedby={hint ? `hint-${key}` : undefined}
                            data-tv-focusable="true" data-tv-focus-key={`settings-integration-${key}`}
                            disabled={included || busy} onClick={() => void update(key)}>
                            <span className={`car-settings-icon is-${color}`}><Icon size={17} /></span>
                            <span className="car-settings-label">
                                <span id={`integration-${key}`}>{t(`tv.car.integration.${key}`)}</span>
                                {hint && <span id={`hint-${key}`} className="car-integration-hint">{t(`tv.car.integration.${hint}Hint`)}</span>}
                            </span>
                            <small>{t(snapshot[key] ? 'tv.car.autoResumeOnLaunchOn' : 'tv.car.autoResumeOnLaunchOff')}</small>
                            {snapshot[key] ? <Check className="car-settings-check" size={18} /> : <ChevronRight className="car-settings-chevron" size={18} />}
                        </button>
                    );
                })}
            </div>
            {failure && <p role="alert" className="car-settings-footnote">{t(failure)}</p>}
            {snapshot ? (
                <>
                    <div className="car-integration-heading">
                        <h2 className="car-settings-section-title">{t('tv.car.integration.diagnostics')}</h2>
                        <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-refresh-report"
                            disabled={busy} onClick={() => void update()}>
                            <RefreshCw size={17} />{t('tv.car.integration.refresh')}
                        </button>
                    </div>
                    <pre className="car-integration-report">{snapshot.report || t('tv.car.unavailable')}</pre>
                    <div className="car-settings-group">
                        <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-copy-report"
                            disabled={!snapshot.report || busy} onClick={() => void copy(snapshot.report)}>
                            <span className="car-settings-icon is-blue"><Copy size={17} /></span>
                            <span className="car-settings-label">{t('tv.car.integration.copy')}</span>
                            {copyNotice && <small role="status">{t(copyNotice)}</small>}
                        </button>
                    </div>
                </>
            ) : <p role="status" className="car-integration-hint">{t(snapshot === undefined ? 'tv.home.loading' : 'tv.car.integration.unavailable')}</p>}
        </section>
    );
};
