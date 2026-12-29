import type { CarUpdateSnapshot } from './carAppUpdater';

// Maps native car-updater error codes (or legacy raw error strings) to localized UI text.
export const formatCarUpdateError = (
    update: Pick<CarUpdateSnapshot, 'error'> & Partial<Pick<CarUpdateSnapshot, 'errorCode'>>,
    t: (key: string) => string,
): string => {
    const code = update.errorCode || '';
    switch (code) {
        case 'timeout':
            return t('tv.car.updateErrTimeout');
        case 'download_timeout':
            return t('tv.car.updateErrDownloadTimeout');
        case 'dns':
            return t('tv.car.updateErrDns');
        case 'network':
            return t('tv.car.updateErrNetwork');
        case 'http':
            return t('tv.car.updateErrHttp');
        case 'checksum_mismatch':
            return t('tv.car.updateErrChecksum');
        case 'signature_mismatch':
            return t('tv.car.updateErrSignature');
        case 'package_mismatch':
            return t('tv.car.updateErrPackage');
        case 'version_too_low':
            return t('tv.car.updateErrVersion');
        case 'installer_unavailable':
            return t('tv.car.updateErrInstaller');
        case 'share_failed':
            return t('tv.car.updateErrShare');
        case 'generic':
            return t('tv.car.updateErrGeneric');
        case 'download_generic':
            return t('tv.car.updateErrDownloadGeneric');
        default:
            if (/read timed out|connect timed out|timeout/i.test(update.error)) {
                return t('tv.car.updateErrTimeout');
            }
            return t('tv.car.updateErrGeneric');
    }
};
