import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, FolderSearch, Music2, Plus, SkipForward, Sparkles, UserRound, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAudioSettingsStore } from '../stores/useAudioSettingsStore';
import { normalizeCarLocalDirPath, useCarLibrarySettingsStore } from '../stores/useCarLibrarySettingsStore';
import type { TvAccountModel } from '../tv/hooks/useTvAccount';
import { openDefaultMusicPlayerSettings } from './androidCarSettings';
import { CarOnlineUpdate } from './CarOnlineUpdate';
import {
    listNativeLocalMusicDirectories,
    type CarLocalDirectoryOption,
} from './carLocalScanDirs';

// Only expose preferences and system actions available on the head unit.
export const CarSettings = ({ account, onOpenAccount, onOpenEffects }: {
    account: TvAccountModel;
    onOpenAccount: () => void;
    onOpenEffects: () => void;
}) => {
    const { t } = useTranslation();
    const skip = useAudioSettingsStore(state => state.autoSkipUnplayable);
    const setSkip = useAudioSettingsStore(state => state.handleToggleAutoSkipUnplayable);
    const [notice, setNotice] = useState('');
    const [dirsOpen, setDirsOpen] = useState(false);
    const selectedDirs = useCarLibrarySettingsStore(state => state.directories);
    const setSelectedDirs = useCarLibrarySettingsStore(state => state.setDirectories);
    const [availableDirs, setAvailableDirs] = useState<CarLocalDirectoryOption[]>([]);
    const [customDir, setCustomDir] = useState('');

    useEffect(() => {
        if (!dirsOpen) return undefined;
        let cancelled = false;
        void listNativeLocalMusicDirectories().then(list => {
            if (!cancelled) setAvailableDirs(list);
        });
        return () => { cancelled = true; };
    }, [dirsOpen]);

    const openDefaults = async () => {
        setNotice('tv.car.openingSettings');
        const result = await openDefaultMusicPlayerSettings();
        setNotice(result.opened ? 'tv.car.settingsOpened' : 'tv.car.unavailable');
    };

    const updateDirs = (next: string[]) => {
        setSelectedDirs(next);
        setNotice('tv.car.localScanDirsSaved');
    };

    const toggleDir = (path: string) => {
        const normalized = normalizeCarLocalDirPath(path);
        if (!normalized) return;
        if (selectedDirs.includes(normalized)) {
            updateDirs(selectedDirs.filter(item => item !== normalized));
        } else {
            updateDirs([...selectedDirs, normalized]);
        }
    };

    const addCustomDir = () => {
        const normalized = normalizeCarLocalDirPath(customDir);
        if (!normalized) return;
        updateDirs([...selectedDirs, normalized]);
        setCustomDir('');
    };

    const dirSummary = selectedDirs.length === 0
        ? t('tv.car.localScanDirsAll')
        : selectedDirs.length === 1
            ? selectedDirs[0].split('/').filter(Boolean).pop() || selectedDirs[0]
            : t('tv.car.localScanDirsCount', { count: selectedDirs.length });

    const customSelectedDirs = selectedDirs.filter(
        dir => !availableDirs.some(option => normalizeCarLocalDirPath(option.path) === dir),
    );

    return (
        <section className="car-settings">
            <div className="car-settings-group">
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-account" onClick={onOpenAccount}>
                    <span className="car-settings-icon is-blue"><UserRound size={17} /></span>
                    <span className="car-settings-label">{t('tv.home.loginTitle')}</span>
                    <small>{account.providerLabel} · {account.activeAccount.user?.nickname || t('tv.home.login')}</small>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-effects" onClick={onOpenEffects}>
                    <span className="car-settings-icon is-pink"><Sparkles size={17} /></span>
                    <span className="car-settings-label">{t('tv.carThemes.presets')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-local-dirs"
                    aria-expanded={dirsOpen}
                    onClick={() => setDirsOpen(open => !open)}
                >
                    <span className="car-settings-icon is-amber"><FolderSearch size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.localScanDirs')}</span>
                    <small>{dirSummary}</small>
                    {dirsOpen
                        ? <ChevronDown className="car-settings-chevron" size={18} />
                        : <ChevronRight className="car-settings-chevron" size={18} />}
                </button>
                {dirsOpen && (
                    <div className="car-settings-dirs">
                        <div className="car-settings-dir-chips">
                            <button
                                type="button"
                                className={`car-dir-chip${selectedDirs.length === 0 ? ' is-selected' : ''}`}
                                data-tv-focusable="true"
                                data-tv-focus-key="settings-dir-all"
                                onClick={() => updateDirs([])}
                            >
                                {selectedDirs.length === 0 && <Check size={15} />}
                                <span>{t('tv.car.localScanDirsAll')}</span>
                            </button>
                            {availableDirs.map(option => {
                                const normalized = normalizeCarLocalDirPath(option.path);
                                const selected = selectedDirs.includes(normalized);
                                return (
                                    <button
                                        key={option.path}
                                        type="button"
                                        className={`car-dir-chip${selected ? ' is-selected' : ''}`}
                                        data-tv-focusable="true"
                                        onClick={() => toggleDir(option.path)}
                                        title={option.path}
                                    >
                                        {selected && <Check size={15} />}
                                        <span>{option.label}</span>
                                    </button>
                                );
                            })}
                            {customSelectedDirs.map(dir => (
                                <button
                                    key={dir}
                                    type="button"
                                    className="car-dir-chip is-selected"
                                    data-tv-focusable="true"
                                    onClick={() => toggleDir(dir)}
                                    title={dir}
                                >
                                    <span>{dir}</span>
                                    <X size={14} />
                                </button>
                            ))}
                        </div>
                        <div className="car-dir-input-row">
                            <input
                                type="text"
                                value={customDir}
                                onChange={event => setCustomDir(event.target.value)}
                                onKeyDown={event => {
                                    if (event.key === 'Enter') {
                                        event.preventDefault();
                                        addCustomDir();
                                    }
                                }}
                                placeholder={t('tv.car.localScanDirsPlaceholder')}
                                aria-label={t('tv.car.localScanDirsPlaceholder')}
                                data-tv-focusable="true"
                                data-tv-remote-input="true"
                            />
                            <button
                                type="button"
                                className="car-dir-add-btn"
                                data-tv-focusable="true"
                                disabled={!customDir.trim()}
                                onClick={addCustomDir}
                            >
                                <Plus size={16} />
                                <span>{t('tv.car.localScanDirsAdd')}</span>
                            </button>
                        </div>
                    </div>
                )}
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-default"
                    disabled={notice === 'tv.car.openingSettings'} onClick={() => void openDefaults()}>
                    <span className="car-settings-icon is-green"><Music2 size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.defaultPlayer')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-skip-unplayable"
                    role="switch" aria-checked={skip} onClick={() => setSkip(!skip)}>
                    <span className="car-settings-icon is-green"><SkipForward size={17} /></span>
                    <span className="car-settings-label">{t('options.autoSkipUnplayable')}</span>
                    <span className={`car-update-switch${skip ? ' is-on' : ''}`} aria-hidden="true"><span /></span>
                </button>
                <CarOnlineUpdate />
            </div>
            {notice && <p className="car-settings-footnote" role="status">{t(notice)}</p>}
        </section>
    );
};
