import { useState } from 'react';
import { Activity, ChevronRight, Copy, Music2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { copyText } from '../utils/system/clipboard';
import { collectCarMediaDiagnostics, openDefaultMusicPlayerSettings } from './androidCarSettings';

// Opens system settings and collects a media report for automatic cloud upload.
export const CarIntegrationSettings = () => {
    const { t } = useTranslation();
    const [defaultsNotice, setDefaultsNotice] = useState('');
    const [report, setReport] = useState('');
    const [reportId, setReportId] = useState('');
    const [diagnosticNotice, setDiagnosticNotice] = useState('');
    const [collecting, setCollecting] = useState(false);

    const collectDiagnostics = async () => {
        setCollecting(true);
        setDiagnosticNotice('');
        const result = await collectCarMediaDiagnostics();
        if (result) {
            setReport(result.report);
            setReportId(result.reportId);
            setDiagnosticNotice(result.upload === 'uploaded' ? 'tv.car.integration.mediaUploaded'
                : result.upload === 'unconfigured' ? 'tv.car.integration.mediaUnconfigured'
                    : 'tv.car.integration.mediaUploadFailed');
        } else {
            setDiagnosticNotice('tv.car.integration.refreshFailed');
        }
        setCollecting(false);
    };

    const copyReport = async () => {
        try {
            await copyText(reportId ? 'ID: ' + reportId + '\n' + report : report);
            setDiagnosticNotice('tv.car.integration.copied');
        } catch {
            setDiagnosticNotice('tv.car.integration.copyFailed');
        }
    };

    const openDefaults = async () => {
        setDefaultsNotice('tv.car.openingSettings');
        const result = await openDefaultMusicPlayerSettings();
        setDefaultsNotice(result.opened ? 'tv.car.settingsOpened' : 'tv.car.unavailable');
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
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-media-diagnostics"
                    disabled={collecting} onClick={() => void collectDiagnostics()}>
                    <span className="car-settings-icon is-green"><Activity size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.integration.mediaDiagnostics')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <p className="car-settings-footnote">{t('tv.car.integration.mediaDiagnosticsHint')}</p>
                {diagnosticNotice && <p className="car-settings-footnote" role="status">{t(diagnosticNotice)}</p>}
                {reportId && <p className="car-settings-footnote">{t('tv.car.integration.reportId', { id: reportId })}</p>}
                {report && <>
                    <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-copy-media-diagnostics"
                        onClick={() => void copyReport()}>
                        <span className="car-settings-icon is-green"><Copy size={17} /></span>
                        <span className="car-settings-label">{t('tv.car.integration.copy')}</span>
                    </button>
                    <pre className="car-media-diagnostics-report">{report}</pre>
                </>}
            </div>
        </section>
    );
};
