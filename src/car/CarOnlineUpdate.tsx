import { ChevronRight, RefreshCw } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { carAppUpdater, type CarUpdateSnapshot } from '../services/carAppUpdater';
import { formatCarUpdateError } from '../services/carUpdateErrorText';

const formatUpdateStatus = (
    update: CarUpdateSnapshot,
    checkedOnce: boolean,
    t: (key: string, options?: Record<string, unknown>) => string,
): string => {
    const version = update.versionName || update.tag;
    switch (update.state) {
        case 'checking':
            return t('tv.car.updateChecking');
        case 'downloading':
            return t('tv.car.updateDownloading', { percent: update.percent });
        case 'available':
            return t('tv.car.updateAvailable', { version });
        case 'ready':
            return t('tv.car.updateReady', { version });
        case 'installing':
            return t('tv.car.updateInstalling');
        case 'permission-required':
            return t('tv.car.updatePermission');
        case 'up-to-date':
            return t('tv.car.updateUpToDate');
        case 'error':
            return formatCarUpdateError(update, t);
        case 'unsupported':
            return checkedOnce ? t('tv.car.unavailable') : '';
        default:
            return update.currentVersion
                ? t('tv.car.currentVersion', { version: update.currentVersion })
                : '';
    }
};

// Manual check-for-updates text button row in the car settings list.
export const CarOnlineUpdate = () => {
    const { t } = useTranslation();
    const update = useSyncExternalStore(carAppUpdater.subscribe, carAppUpdater.getSnapshot);
    const [checkedOnce, setCheckedOnce] = useState(false);
    const statusText = formatUpdateStatus(update, checkedOnce, t);

    const handleClick = () => {
        if (update.state === 'downloading' || update.state === 'installing') {
            carAppUpdater.openPrompt();
            return;
        }
        setCheckedOnce(true);
        void carAppUpdater.manualCheck();
    };

    return (
        <button
            type="button"
            data-testid="car-online-update"
            data-tv-focusable="true"
            data-tv-focus-key="settings-check-update"
            disabled={update.state === 'checking'}
            onClick={handleClick}
        >
            <span className="car-settings-icon is-purple"><RefreshCw size={17} /></span>
            <span className="car-settings-label">{t('tv.car.checkUpdate')}</span>
            {statusText && <small>{statusText}</small>}
            <ChevronRight className="car-settings-chevron" size={18} />
        </button>
    );
};
