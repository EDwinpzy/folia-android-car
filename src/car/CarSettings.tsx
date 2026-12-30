import { useCallback, useEffect, useState } from 'react';
import {
    ArrowUp,
    Check,
    ChevronDown,
    ChevronRight,
    Folder,
    FolderOpen,
    FolderSearch,
    Gauge,
    HardDrive,
    Music2,
    Play,
    Radio,
    SlidersHorizontal,
    Sparkles,
    UserRound,
    X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { requestAndroidAllFilesAccess } from '../services/nativeLocalMusic';
import { useAudioSettingsStore } from '../stores/useAudioSettingsStore';
import { normalizeCarLocalDirPath, useCarLibrarySettingsStore } from '../stores/useCarLibrarySettingsStore';
import {
    CAR_NAVIGATION_AUDIO_MODES,
    CAR_RECOMMEND_TARGETS,
    useCarPlaybackSettingsStore,
    type CarRecommendTarget,
} from '../stores/useCarPlaybackSettingsStore';
import {
    AUDIO_EQUALIZER_BANDS,
    AUDIO_EQUALIZER_MAX_GAIN_DB,
    AUDIO_EQUALIZER_MIN_GAIN_DB,
    type AudioEqualizerPresetId,
} from '../utils/audioEqualizer';
import type { TvAccountModel } from '../tv/hooks/useTvAccount';
import { openDefaultMusicPlayerSettings } from './androidCarSettings';
import { CarOnlineUpdate } from './CarOnlineUpdate';
import {
    CAR_PERFORMANCE_PREFERENCES,
    readCarPerformancePreference,
    writeCarPerformancePreference,
} from './carPerformance';
import {
    browseNativeLocalDirectories,
    listNativeLocalMusicDirectories,
    type CarLocalDirectoryBrowseResult,
    type CarLocalDirectoryOption,
} from './carLocalScanDirs';

const RECOMMEND_TARGET_LABEL_KEY: Record<CarRecommendTarget, string> = {
    'guess-you-like': 'tv.car.recommendTargetGuessYouLike',
    'personal-fm': 'tv.car.recommendTargetPersonalFm',
    daily: 'tv.car.recommendTargetDaily',
};

const CAR_EQ_PRESETS: readonly AudioEqualizerPresetId[] = [
    'flat',
    'bass',
    'vocal',
    'hall',
    'lofi',
    'radio',
];

// Only expose preferences and system actions available on the head unit.
export const CarSettings = ({ account, onOpenAccount, onOpenEffects }: {
    account: TvAccountModel;
    onOpenAccount: () => void;
    onOpenEffects: () => void;
}) => {
    const { t } = useTranslation();
    const [notice, setNotice] = useState('');
    const [dirsOpen, setDirsOpen] = useState(false);
    const [browserOpen, setBrowserOpen] = useState(false);
    const [browseResult, setBrowseResult] = useState<CarLocalDirectoryBrowseResult | null>(null);
    const [browseLoading, setBrowseLoading] = useState(false);
    const [recommendOpen, setRecommendOpen] = useState(false);
    const [audioFxOpen, setAudioFxOpen] = useState(false);
    const [performancePreference, setPerformancePreference] = useState(readCarPerformancePreference);
    const selectedDirs = useCarLibrarySettingsStore(state => state.directories);
    const setSelectedDirs = useCarLibrarySettingsStore(state => state.setDirectories);
    const autoResumeOnLaunch = useCarPlaybackSettingsStore(state => state.autoResumeOnLaunch);
    const setAutoResumeOnLaunch = useCarPlaybackSettingsStore(state => state.setAutoResumeOnLaunch);
    const recommendTarget = useCarPlaybackSettingsStore(state => state.recommendTarget);
    const setRecommendTarget = useCarPlaybackSettingsStore(state => state.setRecommendTarget);
    const loudnessBalanceEnabled = useCarPlaybackSettingsStore(state => state.loudnessBalanceEnabled);
    const setLoudnessBalanceEnabled = useCarPlaybackSettingsStore(state => state.setLoudnessBalanceEnabled);
    const navigationAudioMode = useCarPlaybackSettingsStore(state => state.navigationAudioMode);
    const setNavigationAudioMode = useCarPlaybackSettingsStore(state => state.setNavigationAudioMode);
    const audioEqualizer = useAudioSettingsStore(state => state.audioEqualizerSettings);
    const setAudioEqualizerSettings = useAudioSettingsStore(state => state.handleSetAudioEqualizerSettings);
    const setAudioEqualizerEnabled = useAudioSettingsStore(state => state.handleSetAudioEqualizerEnabled);
    const applyAudioPreset = useAudioSettingsStore(state => state.handleApplyAudioSoundPreset);
    const playbackFadeEnabled = useAudioSettingsStore(state => state.playbackFadeEnabled);
    const togglePlaybackFade = useAudioSettingsStore(state => state.handleTogglePlaybackFade);
    const [availableDirs, setAvailableDirs] = useState<CarLocalDirectoryOption[]>([]);

    useEffect(() => {
        if (!dirsOpen) return undefined;
        let cancelled = false;
        void listNativeLocalMusicDirectories().then(list => {
            if (!cancelled) setAvailableDirs(list);
        });
        return () => { cancelled = true; };
    }, [dirsOpen]);

    const loadDirectoryLevel = useCallback(async (path?: string) => {
        setBrowseLoading(true);
        try {
            const result = await browseNativeLocalDirectories(path);
            setBrowseResult(result);
        } finally {
            setBrowseLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!dirsOpen || !browserOpen) return;
        if (!browseResult) void loadDirectoryLevel();
    }, [browseResult, browserOpen, dirsOpen, loadDirectoryLevel]);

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

    const grantAllFilesAndReload = async () => {
        const granted = await requestAndroidAllFilesAccess();
        if (granted) {
            await loadDirectoryLevel(browseResult?.currentPath ?? undefined);
        }
    };

    const chooseRecommendTarget = (target: CarRecommendTarget) => {
        setRecommendTarget(target);
        setNotice('tv.car.recommendTargetSaved');
    };

    const dirSummary = selectedDirs.length === 0
        ? t('tv.car.localScanDirsAll')
        : selectedDirs.length === 1
            ? selectedDirs[0].split('/').filter(Boolean).pop() || selectedDirs[0]
            : t('tv.car.localScanDirsCount', { count: selectedDirs.length });

    const customSelectedDirs = selectedDirs.filter(
        dir => !availableDirs.some(option => normalizeCarLocalDirPath(option.path) === dir),
    );
    const currentBrowseNormalized = browseResult?.currentPath
        ? normalizeCarLocalDirPath(browseResult.currentPath)
        : '';
    const currentBrowseSelected = Boolean(
        currentBrowseNormalized && selectedDirs.includes(currentBrowseNormalized),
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
                    role="switch"
                    aria-checked={autoResumeOnLaunch}
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-auto-resume"
                    onClick={() => setAutoResumeOnLaunch(!autoResumeOnLaunch)}
                >
                    <span className="car-settings-icon is-green"><Play size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.autoResumeOnLaunch')}</span>
                    <small>
                        {t(autoResumeOnLaunch ? 'tv.car.autoResumeOnLaunchOn' : 'tv.car.autoResumeOnLaunchOff')}
                    </small>
                    {autoResumeOnLaunch
                        ? <Check className="car-settings-check" size={18} />
                        : <ChevronRight className="car-settings-chevron" size={18} />}
                </button>
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-recommend-target"
                    aria-expanded={recommendOpen}
                    onClick={() => setRecommendOpen(open => !open)}
                >
                    <span className="car-settings-icon is-purple"><Radio size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.recommendTarget')}</span>
                    <small>{t(RECOMMEND_TARGET_LABEL_KEY[recommendTarget])}</small>
                    {recommendOpen
                        ? <ChevronDown className="car-settings-chevron" size={18} />
                        : <ChevronRight className="car-settings-chevron" size={18} />}
                </button>
                {recommendOpen && (
                    <div className="car-settings-dirs">
                        <div className="car-settings-dir-chips">
                            {CAR_RECOMMEND_TARGETS.map(target => {
                                const selected = recommendTarget === target;
                                return (
                                    <button
                                        key={target}
                                        type="button"
                                        className={`car-dir-chip${selected ? ' is-selected' : ''}`}
                                        data-tv-focusable="true"
                                        data-tv-focus-key={`settings-recommend-${target}`}
                                        aria-pressed={selected}
                                        onClick={() => chooseRecommendTarget(target)}
                                    >
                                        {selected && <Check size={15} />}
                                        <span>{t(RECOMMEND_TARGET_LABEL_KEY[target])}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-performance"
                    onClick={() => {
                        const current = CAR_PERFORMANCE_PREFERENCES.indexOf(performancePreference);
                        const next = CAR_PERFORMANCE_PREFERENCES[(current + 1) % CAR_PERFORMANCE_PREFERENCES.length];
                        writeCarPerformancePreference(next);
                        setPerformancePreference(next);
                    }}
                >
                    <span className="car-settings-icon is-purple"><Gauge size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.performancePreference')}</span>
                    <small>{t(`tv.car.performanceMode.${performancePreference}`)}</small>
                </button>
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-nav-audio"
                    onClick={() => {
                        const current = CAR_NAVIGATION_AUDIO_MODES.indexOf(navigationAudioMode);
                        const next = CAR_NAVIGATION_AUDIO_MODES[(current + 1) % CAR_NAVIGATION_AUDIO_MODES.length];
                        setNavigationAudioMode(next);
                    }}
                >
                    <span className="car-settings-icon is-purple"><Radio size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.navigationAudioTitle')}</span>
                    <small>{t(`tv.car.navigationAudioMode.${navigationAudioMode}`)}</small>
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
                                    <span>{dir.split('/').filter(Boolean).pop() || dir}</span>
                                    <X size={14} />
                                </button>
                            ))}
                        </div>
                        <div className="car-dir-browser-bar">
                            <button
                                type="button"
                                className="car-dir-browse-btn"
                                data-tv-focusable="true"
                                data-tv-focus-key="settings-dir-browse"
                                aria-expanded={browserOpen}
                                onClick={() => setBrowserOpen(open => !open)}
                            >
                                <FolderOpen size={16} />
                                <span>
                                    {t(browserOpen ? 'tv.car.localScanDirsHideBrowser' : 'tv.car.localScanDirsBrowse')}
                                </span>
                            </button>
                        </div>
                        {browserOpen && (
                            <div className="car-dir-browser" data-testid="car-dir-browser">
                                <div className="car-dir-browser-header">
                                    {browseResult?.currentPath && (
                                        <button
                                            type="button"
                                            className="car-dir-nav-btn"
                                            data-tv-focusable="true"
                                            data-tv-focus-key="settings-dir-up"
                                            onClick={() => void loadDirectoryLevel(browseResult.parentPath ?? undefined)}
                                        >
                                            <ArrowUp size={15} />
                                            <span>{t('tv.car.localScanDirsUp')}</span>
                                        </button>
                                    )}
                                    <span className="car-dir-browser-path" title={browseResult?.currentPath ?? ''}>
                                        {browseResult?.currentPath || t('tv.car.localScanDirsRoots')}
                                    </span>
                                    {browseResult?.currentPath && (
                                        <button
                                            type="button"
                                            className={`car-dir-select-current${currentBrowseSelected ? ' is-selected' : ''}`}
                                            data-tv-focusable="true"
                                            data-tv-focus-key="settings-dir-select-current"
                                            onClick={() => toggleDir(browseResult.currentPath!)}
                                        >
                                            {currentBrowseSelected && <Check size={15} />}
                                            <span>
                                                {t(currentBrowseSelected
                                                    ? 'tv.car.localScanDirsUnselectCurrent'
                                                    : 'tv.car.localScanDirsSelectCurrent')}
                                            </span>
                                        </button>
                                    )}
                                </div>
                                {browseLoading ? (
                                    <p className="car-dir-browser-empty">{t('tv.home.loading')}</p>
                                ) : browseResult && browseResult.directories.length > 0 ? (
                                    <div className="car-dir-browser-list">
                                        {browseResult.directories.map(option => {
                                            const normalized = normalizeCarLocalDirPath(option.path);
                                            const selected = selectedDirs.includes(normalized);
                                            const displayLabel = option.kind === 'internal'
                                                ? t('tv.car.localScanDirsInternal')
                                                : option.label;
                                            return (
                                                <div key={option.path} className="car-dir-browser-row">
                                                    <button
                                                        type="button"
                                                        className="car-dir-browser-entry"
                                                        data-tv-focusable="true"
                                                        onClick={() => void loadDirectoryLevel(option.path)}
                                                    >
                                                        {option.kind === 'internal' || option.kind === 'usb'
                                                            ? <HardDrive size={16} />
                                                            : <Folder size={16} />}
                                                        <span>{displayLabel}</span>
                                                        <ChevronRight className="car-settings-chevron" size={16} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={`car-dir-browser-pick${selected ? ' is-selected' : ''}`}
                                                        data-tv-focusable="true"
                                                        aria-pressed={selected}
                                                        aria-label={displayLabel}
                                                        onClick={() => toggleDir(option.path)}
                                                    >
                                                        <Check size={15} />
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="car-dir-browser-empty-wrap">
                                        <p className="car-dir-browser-empty">{t('tv.car.localScanDirsEmpty')}</p>
                                        {browseResult?.needsAllFilesAccess && (
                                            <button
                                                type="button"
                                                className="car-dir-browse-btn"
                                                data-tv-focusable="true"
                                                onClick={() => void grantAllFilesAndReload()}
                                            >
                                                <span>{t('tv.car.localScanDirsGrantAccess')}</span>
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-default"
                    disabled={notice === 'tv.car.openingSettings'} onClick={() => void openDefaults()}>
                    <span className="car-settings-icon is-green"><Music2 size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.defaultPlayer')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="settings-audio-fx"
                    aria-expanded={audioFxOpen}
                    onClick={() => setAudioFxOpen(open => !open)}
                >
                    <span className="car-settings-icon is-purple"><SlidersHorizontal size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.audioFxTitle')}</span>
                    <span className="car-settings-value">
                        {audioEqualizer.enabled
                            ? t(`tv.car.audioFxPresets.${audioEqualizer.preset}`, { defaultValue: audioEqualizer.preset })
                            : t('tv.car.audioFxOff')}
                    </span>
                    {audioFxOpen
                        ? <ChevronDown className="car-settings-chevron" size={18} />
                        : <ChevronRight className="car-settings-chevron" size={18} />}
                </button>
                {audioFxOpen && (
                    <div className="car-audio-fx-panel">
                        <div className="car-audio-fx-toggles">
                            <button
                                type="button"
                                className={`car-audio-fx-chip${loudnessBalanceEnabled ? ' is-active' : ''}`}
                                aria-pressed={loudnessBalanceEnabled}
                                onClick={() => setLoudnessBalanceEnabled(!loudnessBalanceEnabled)}
                            >
                                {t('tv.car.audioFxLoudness')}
                            </button>
                            <button
                                type="button"
                                className={`car-audio-fx-chip${playbackFadeEnabled ? ' is-active' : ''}`}
                                aria-pressed={playbackFadeEnabled}
                                onClick={() => togglePlaybackFade(!playbackFadeEnabled)}
                            >
                                {t('tv.car.audioFxFade')}
                            </button>
                            <button
                                type="button"
                                className={`car-audio-fx-chip${audioEqualizer.enabled ? ' is-active' : ''}`}
                                aria-pressed={audioEqualizer.enabled}
                                onClick={() => setAudioEqualizerEnabled(!audioEqualizer.enabled)}
                            >
                                {t('tv.car.audioFxEqToggle')}
                            </button>
                        </div>
                        <div className="car-audio-fx-presets">
                            {CAR_EQ_PRESETS.map(presetId => (
                                <button
                                    key={presetId}
                                    type="button"
                                    className={`car-audio-fx-chip${audioEqualizer.enabled && audioEqualizer.preset === presetId ? ' is-active' : ''}`}
                                    onClick={() => applyAudioPreset(presetId)}
                                >
                                    {t(`tv.car.audioFxPresets.${presetId}`)}
                                </button>
                            ))}
                        </div>
                        <div className="car-audio-fx-bands">
                            {AUDIO_EQUALIZER_BANDS.map((band, index) => {
                                const gain = Math.round((audioEqualizer.gains[index] ?? 0) * 10) / 10;
                                return (
                                    <label key={band.frequency} className="car-audio-fx-band">
                                        <span>{gain > 0 ? `+${gain}` : gain}</span>
                                        <input
                                            type="range"
                                            min={AUDIO_EQUALIZER_MIN_GAIN_DB}
                                            max={AUDIO_EQUALIZER_MAX_GAIN_DB}
                                            step={0.5}
                                            value={gain}
                                            aria-label={`${band.label} Hz`}
                                            onChange={event => {
                                                const nextGains = audioEqualizer.gains.slice();
                                                nextGains[index] = Number(event.target.value);
                                                setAudioEqualizerSettings({
                                                    ...audioEqualizer,
                                                    enabled: true,
                                                    gains: nextGains,
                                                });
                                            }}
                                        />
                                        <small>{band.label}</small>
                                    </label>
                                );
                            })}
                        </div>
                    </div>
                )}
                <CarOnlineUpdate />
            </div>
            {notice && <p className="car-settings-footnote" role="status">{t(notice)}</p>}
        </section>
    );
};
