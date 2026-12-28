import { useSyncExternalStore } from 'react';
import { Download, RefreshCw, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCarUpdateSettingsStore } from '../stores/useCarUpdateSettingsStore';
import { carAppUpdater } from '../services/carAppUpdater';

// Car GitHub self-update settings panel.
export const CarOnlineUpdate = () => {
    const { t } = useTranslation();
    const autoUpdate = useCarUpdateSettingsStore(state => state.autoUpdate);
    const setAutoUpdate = useCarUpdateSettingsStore(state => state.setAutoUpdate);
    const snapshot = useSyncExternalStore(carAppUpdater.subscribe, carAppUpdater.getSnapshot);

    const statusLabel = (() => {
        switch (snapshot.state) {
            case 'checking': return t('tv.car.updateChecking');
            case 'up-to-date': return t('tv.car.updateUpToDate');
            case 'available': return t('tv.car.updateAvailable', { version: snapshot.versionName });
            case 'downloading': return t('tv.car.updateDownloading', { percent: snapshot.percent });
            case 'ready': return t('tv.car.updateReady', { version: snapshot.versionName });
            case 'installing': return t('tv.car.updateInstalling');
            case 'permission-required': return t('tv.car.updatePermission');
            case 'error': return t('tv.car.updateFailed');
            case 'unsupported': return t('tv.car.unavailable');
            case 'idle': return t('tv.car.updateAutoDesc');
        }
    })();

    return (
        <div className="car-settings-update" data-testid="car-online-update">
            <div className="car-settings-update-head">
                <div className="car-settings-update-copy">
                    <strong>{t('tv.car.onlineUpdate')}</strong>
                    <small>{t('tv.car.currentVersion', { version: snapshot.currentVersion || '—' })}</small>
                </div>
                <button
                    type="button"
                    className={`car-update-switch${autoUpdate ? ' is-on' : ''}`}
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-auto-update"
                    role="switch"
                    aria-checked={autoUpdate}
                    aria-label={t('tv.car.autoUpdate')}
                    onClick={() => {
                        const next = !autoUpdate;
                        setAutoUpdate(next);
                        carAppUpdater.setAutoEnabled(next);
                    }}
                >
                    <span />
                </button>
            </div>
            <p className="car-settings-update-status" role="status" aria-live="polite">
                {statusLabel}
            </p>
            {snapshot.state === 'downloading' && (
                <div className="car-update-progress" aria-hidden="true">
                    <span style={{ width: `${snapshot.percent}%` }} />
                </div>
            )}
            {snapshot.state === 'error' && snapshot.error && (
                <small className="car-settings-update-error">{snapshot.error}</small>
            )}
            <div className="car-settings-update-actions">
                <button
                    type="button"
                    className="car-update-action"
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-check-update"
                    disabled={snapshot.busy || !snapshot.supported}
                    onClick={() => void carAppUpdater.manualCheck()}
                >
                    <RefreshCw size={17} />
                    <span>{t('tv.car.checkUpdate')}</span>
                </button>
                {snapshot.state === 'ready' && (
                    <button
                        type="button"
                        className="car-update-action is-primary"
                        data-tv-focusable="true"
                        data-tv-focus-key="settings-install-update"
                        onClick={() => void carAppUpdater.openInstaller()}
                    >
                        <RotateCcw size={17} />
                        <span>{t('tv.car.installUpdate')}</span>
                    </button>
                )}
                {(snapshot.state === 'available' || (snapshot.state === 'error' && snapshot.tag)) && (
                    <button
                        type="button"
                        className="car-update-action is-primary"
                        data-tv-focusable="true"
                        data-tv-focus-key="settings-download-update"
                        disabled={snapshot.busy}
                        onClick={() => void carAppUpdater.downloadAndInstall()}
                    >
                        <Download size={17} />
                        <span>{t('tv.car.downloadUpdate')}</span>
                    </button>
                )}
                {snapshot.state === 'permission-required' && (
                    <button
                        type="button"
                        className="car-update-action is-primary"
                        data-tv-focusable="true"
                        data-tv-focus-key="settings-install-update"
                        onClick={() => void carAppUpdater.openInstaller()}
                    >
                        <RotateCcw size={17} />
                        <span>{t('tv.car.installUpdate')}</span>
                    </button>
                )}
            </div>
        </div>
    );
};
