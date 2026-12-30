import { Download, RefreshCw } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { carAppUpdater, isNonRetryableCarUpdateError, type CarUpdateSnapshot } from '../services/carAppUpdater';
import { formatCarUpdateError } from '../services/carUpdateErrorText';
import { TvOverlayCloseButton } from '../tv/components/TvOverlayCloseButton';
import { useCarModalPresentation } from './carMotion';

// Strip HTML tags returned by GitHub Releases Atom feeds into readable plain text.
const formatReleaseNotes = (notes: string): string => (
    notes
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
);

// Popup dialog shown when an automatic or manual check finds a newer car release.
export const CarUpdateOverlay = ({
    update,
    onClose,
}: {
    update: CarUpdateSnapshot;
    onClose: () => void;
}) => {
    const { t } = useTranslation();
    const panelRef = useRef<HTMLDivElement>(null);
    useCarModalPresentation(true, panelRef);

    const version = update.versionName || update.tag;
    const notes = formatReleaseNotes(update.notes);
    const isDownloading = update.state === 'downloading';
    const isInstalling = update.state === 'installing';
    const isReady = update.state === 'ready' || update.state === 'permission-required';
    const isBlockedError = update.state === 'error' && isNonRetryableCarUpdateError(update.errorCode);

    const headline = update.state === 'downloading'
        ? t('tv.car.updateDownloading', { percent: update.percent })
        : update.state === 'ready'
            ? t('tv.car.updateReady', { version })
            : update.state === 'installing'
                ? t('tv.car.updateInstalling')
                : update.state === 'permission-required'
                    ? t('tv.car.updatePermission')
                    : update.state === 'error'
                        ? formatCarUpdateError(update, t)
                        : t('tv.car.updateAvailable', { version });

    const primaryLabel = isDownloading
        ? t('tv.car.updateDownloading', { percent: update.percent })
        : isInstalling
            ? t('tv.car.updateInstalling')
            : isReady
                ? t('tv.car.installUpdate')
                : t('tv.car.downloadUpdate');

    const handlePrimary = () => {
        if (isDownloading || isInstalling) return;
        if (isReady) {
            void carAppUpdater.openInstaller();
            return;
        }
        void carAppUpdater.downloadAndInstall();
    };

    return (
        <section
            id="tv-layer-update"
            data-tv-layer="update"
            data-testid="car-update-dialog"
            className="tv-overlay car-update-overlay"
            onClick={onClose}
        >
            <div
                ref={panelRef}
                className="tv-overlay-panel is-car-sheet car-update-panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="car-update-title"
                onClick={event => event.stopPropagation()}
            >
                <header className="tv-overlay-header">
                    <div>
                        <span className="tv-overlay-icon"><RefreshCw size={22} /></span>
                        <span><h2 id="car-update-title">{t('tv.car.onlineUpdate')}</h2></span>
                    </div>
                    <TvOverlayCloseButton onClose={onClose} />
                </header>
                <div className="car-update-body">
                    <div className="car-update-hero">
                        <p className="car-update-headline">{headline}</p>
                        {update.currentVersion && (
                            <p className="car-update-meta">
                                {t('tv.car.currentVersion', { version: update.currentVersion })}
                            </p>
                        )}
                    </div>
                    {isDownloading && (
                        <div className="car-update-progress-wrap">
                            <div className="car-update-progress-label">
                                <span>{version}</span>
                                <strong>{update.percent}%</strong>
                            </div>
                            <div className="car-update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={update.percent}>
                                <span style={{ width: `${update.percent}%` }} />
                            </div>
                        </div>
                    )}
                    {notes && <pre className="car-update-notes">{notes}</pre>}
                    <div
                        className="car-update-actions"
                        data-tv-focus-group="car-update-actions"
                        data-tv-focus-axis="horizontal"
                    >
                        {!isBlockedError && (
                            <button
                                type="button"
                                className="car-update-btn is-primary"
                                data-tv-focusable="true"
                                data-tv-focus-key="car-update-action"
                                disabled={isDownloading || isInstalling}
                                onClick={handlePrimary}
                            >
                                <Download size={18} />
                                <span>{primaryLabel}</span>
                            </button>
                        )}
                        <button
                            type="button"
                            className="car-update-btn"
                            data-tv-focusable="true"
                            data-tv-focus-key="car-update-later"
                            onClick={onClose}
                        >
                            <span>{t('tv.common.close')}</span>
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
};
