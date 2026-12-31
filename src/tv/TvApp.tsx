// src/tv/TvApp.tsx

import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { applyKeepScreenOn, readStoredKeepScreenOn } from '../services/androidKeepScreenOn';
import { carAppUpdater } from '../services/carAppUpdater';
import { omni } from '../services/onlineMusic/omni';
import { useNativeBackButton } from '../hooks/useNativeBackButton';
import { canRetryLogin } from '../library/core/account/accountRules';
import { useCarInitialFocus } from '../car/useCarInitialFocus';
import { useCarInputModality } from '../car/useCarInputModality';
import { useCarMediaCatalog } from '../car/useCarMediaCatalog';
import { CarHome, initialCarView } from '../car/CarHome';
import { CarRecommendQueue } from '../car/CarRecommendQueue';
import { playCarRecommendTarget } from '../car/carDiscoverCards';
import { CarUpdateOverlay } from '../car/CarUpdateOverlay';
import { useCarPlaybackSettingsStore } from '../stores/useCarPlaybackSettingsStore';
import type { CarRecommendTarget } from '../stores/useCarPlaybackSettingsStore';
import { useCarPlayerSettingsStore } from '../stores/useCarPlayerSettingsStore';
import {
    DAILY_RECOMMENDATIONS_CARD_ID,
    PERSONAL_FM_CARD_ID,
} from '../library/core/home/homeCards';
import type { SongResult } from '../types';
import type { OnlineProviderId, ProviderCollection } from '../types/onlineMusic';
import type { PersonalFmLaunch } from '../types/personalFm';
import { TvChunkFailureOverlay } from './components/TvChunkFailureOverlay';
import { TvChunkLoadBoundary } from './components/TvChunkLoadBoundary';
import { TvCarRecentPlaysRecorder } from './components/TvCarRecentPlaysRecorder';
import { TvQueueOverlay } from './components/TvQueueOverlay';
import { useTvAccount } from './hooks/useTvAccount';
import { useTvControlsAutoHide } from './hooks/useTvControlsAutoHide';
import { useTvFocus } from './hooks/useTvFocus';
import { useTvLibrary } from './hooks/useTvLibrary';
import { useTvNativePlayback } from './hooks/useTvNativePlayback';
import { useTvOnlineHome } from './hooks/useTvOnlineHome';
import { useTvPerformanceProfile } from './hooks/useTvPerformanceProfile';
import { useTvPlayer } from './hooks/useTvPlayer';
import { useTvRemote } from './hooks/useTvRemote';
import { useTvSongLike } from './hooks/useTvSongLike';
import { useTvVoicePlay } from './hooks/useTvVoicePlay';
import { useTvWidgetOpenPlayer } from './hooks/useTvWidgetBridge';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { clickFocusedTvElement } from './input/focusDom';
import { isTvDirection, type TvRemoteAction } from './input/tvKeys';
import { createTvPlaybackHorizontalGesture } from './input/tvPlaybackHorizontalGesture';
import {
    createTvTrackSkipGesture,
    handleTvPlayerHorizontalAction,
    TV_TRACK_SKIP_INTERVAL_MS,
} from './input/tvTrackSkipGesture';
import { shouldRevealTvPlayerChrome } from './model/tvPlayerChrome';
import { selectTvVoiceNamedItem } from './model/tvVoiceEntry';
import { selectTvVoicePlayQueue } from './model/tvVoicePlay';
import {
    isTvPlayerControlsVisible,
    resolveTvBackRoute,
    resolveTvEffectsRoute,
    resolveTvLayer,
    resolveTvQueueRoute,
    TV_HOME_ROUTE,
    type TvRoute,
} from './model/tvRoute';

const IS_CAR_ONLY_BUILD = typeof __FOLIA_CAR_ONLY__ !== 'undefined' && __FOLIA_CAR_ONLY__;

let playerImportPromise: Promise<typeof import('./pages/TvPlayer')> | null = null;
let effectsImportPromise: Promise<typeof import('./components/TvEffectsOverlay')> | null = null;

// Reuse the in-flight import so a user action cannot start a second Vite preload that skips
// the CSS dependency still being loaded by the idle prefetch.
const loadTvPlayer = () => {
    if (IS_CAR_ONLY_BUILD) return Promise.reject(new Error('TV player disabled in car-only build'));
    playerImportPromise ??= import('./pages/TvPlayer');
    return playerImportPromise;
};
const loadTvEffectsOverlay = () => {
    if (IS_CAR_ONLY_BUILD) return Promise.reject(new Error('TV effects overlay disabled in car-only build'));
    effectsImportPromise ??= import('./components/TvEffectsOverlay');
    return effectsImportPromise;
};

const TvPlayer = lazy(() => loadTvPlayer().then(module => ({ default: module.TvPlayer })));
const TvEffectsOverlay = lazy(() => (
    loadTvEffectsOverlay().then(module => ({ default: module.TvEffectsOverlay }))
));
const TvHome = lazy(() => (
    IS_CAR_ONLY_BUILD
        ? Promise.reject(new Error('TV home disabled in car-only build'))
        : import('./pages/TvHome').then(module => ({ default: module.TvHome }))
));
const TvExitOverlay = lazy(() => (
    IS_CAR_ONLY_BUILD
        ? Promise.reject(new Error('TV exit overlay disabled in car-only build'))
        : import('./components/TvExitOverlay').then(module => ({ default: module.TvExitOverlay }))
));
const CarPlayer = lazy(() => import('../car/CarPlayer').then(module => ({ default: module.CarPlayer })));
const CarPlayerThemeOverlay = lazy(() => import('../car/CarPlayerThemeOverlay').then(module => ({ default: module.CarPlayerThemeOverlay })));
const TvCollectionOverlay = lazy(() => import('./components/TvCollectionOverlay').then(module => ({ default: module.TvCollectionOverlay })));
const TvSearchOverlay = lazy(() => import('./components/TvSearchOverlay').then(module => ({ default: module.TvSearchOverlay })));
const TvLoginOverlay = lazy(() => import('./components/TvLoginOverlay').then(module => ({ default: module.TvLoginOverlay })));

const RESET_FOCUS_MEMORY_LAYERS = [
    'exit',
    'login',
    'collection',
    'search',
    'queue',
    'effects',
    'update',
    'failure',
] as const;

export const TvApp = ({ variant = 'tv' }: { variant?: 'tv' | 'car' } = {}) => {
    const isCar = variant === 'car';
    const player = useTvPlayer(isCar);
    const carUpdate = useSyncExternalStore(carAppUpdater.subscribe, carAppUpdater.getSnapshot);
    const carUpdateOpen = isCar && carUpdate.promptOpen;
    const carLook = useCarPlayerSettingsStore(state => state.carPlayerLook);
    const carDock = carLook.dock;
    const performanceProfile = useTvPerformanceProfile();
    const constrained = isCar || performanceProfile.tier === 'constrained';
    useCarInitialFocus(isCar);
    const touchInput = useCarInputModality(isCar);
    const account = useTvAccount({ onProviderSwitch: player.pause });
    const library = useTvLibrary(account);
    const songLike = useTvSongLike(player.currentSong, library.applyLikedSongChange);
    const nativePlayback = useTvNativePlayback(player, isCar ? 'car' : 'tv', songLike);
    const online = useTvOnlineHome(account);
    const { cancelRadioPlayback } = online;
    const currentSongKey = player.currentSong ? getPlaybackSongKey(player.currentSong) : null;
    const playbackHorizontalGesture = useMemo(createTvPlaybackHorizontalGesture, []);
    const trackSkipGestureRef = useRef(createTvTrackSkipGesture());
    const pendingChromeRevealTimerRef = useRef<number | null>(null);
    const [carSeeking, setCarSeeking] = useState(false);
    const [carView, setCarView] = useState(initialCarView);
    const [carRecommendTarget, setCarRecommendTarget] = useState<CarRecommendTarget>(
        () => useCarPlaybackSettingsStore.getState().recommendTarget,
    );
    const [carRecommendLoading, setCarRecommendLoading] = useState(false);
    const [carRecommendQueueReady, setCarRecommendQueueReady] = useState(false);
    const carRecommendRequestIdRef = useRef(0);
    const recommendFocusFrameRef = useRef<number | null>(null);
    const [route, setRoute] = useState<TvRoute>(TV_HOME_ROUTE);
    const [collection, setCollection] = useState<ProviderCollection | null>(null);
    const [loginError, setLoginError] = useState<string | null>(null);
    const [loginTargetProviderId, setLoginTargetProviderId] = useState<OnlineProviderId | null>(null);
    const [chunkFailure, setChunkFailure] = useState(false);
    const [carBoundaryRevision, setCarBoundaryRevision] = useState(0);
    const loginCompletionBaselineRef = useRef<number | null>(null);
    const playerChunkPrefetchFailedRef = useRef(false);
    const effectsChunkPrefetchFailedRef = useRef(false);
    const routeRef = useRef(route);
    routeRef.current = route;
    const carHomeReturn = useRef<TvRoute>(TV_HOME_ROUTE);
    const homeOverlay = isCar && route.page === 'player' ? carHomeReturn.current.overlay : route.overlay;
    const inlineCollection = isCar && homeOverlay === 'collection' ? collection : null;
    const carSearch = isCar && homeOverlay === 'search';
    const carRecommendQueueOpen = isCar && homeOverlay === 'recommend-queue';
    const carDetailOpen = carSearch || Boolean(inlineCollection) || carRecommendQueueOpen;
    const carQueueOpen = isCar && route.overlay === 'queue';
    const activeLayer = chunkFailure ? 'failure' : carUpdateOpen ? 'update' : carQueueOpen ? 'car-player'
        : route.page === 'home' && carDetailOpen ? 'home'
            : isCar && route.page === 'player' && !route.overlay ? 'controls' : resolveTvLayer(route);

    const reportChunkFailure = useCallback((error: unknown) => {
        console.warn('[TV App] Chunk load failed', error);
        if (routeRef.current.page === 'player' || routeRef.current.overlay === 'effects') setChunkFailure(true);
    }, []);

    const dismissChunkFailure = useCallback(() => {
        setChunkFailure(false);
        if (isCar) setCarBoundaryRevision(revision => revision + 1);
        setRoute(TV_HOME_ROUTE);
    }, [isCar]);

    useNativeBackButton();

    useEffect(() => omni.watchProviders(() => undefined), []);

    useEffect(() => {
        const idleWindow = window as Window & {
            requestIdleCallback?: (
                callback: () => void,
                options?: { timeout: number },
            ) => number;
            cancelIdleCallback?: (handle: number) => void;
        };
        let idleHandle: number | null = null;
        let timeoutHandle: number | null = null;
        const preload = () => {
            if (isCar) return;
            void loadTvPlayer().catch(error => {
                console.warn('[TV App] Player chunk preload failed', error);
                playerChunkPrefetchFailedRef.current = true;
            });
            void loadTvEffectsOverlay().catch(error => {
                console.warn('[TV App] Effects chunk preload failed', error);
                effectsChunkPrefetchFailedRef.current = true;
            });
        };
        if (typeof idleWindow.requestIdleCallback === 'function') {
            idleHandle = idleWindow.requestIdleCallback(preload, { timeout: 3500 });
        } else {
            timeoutHandle = window.setTimeout(preload, 1200);
        }
        return () => {
            if (idleHandle !== null) idleWindow.cancelIdleCallback?.(idleHandle);
            if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
        };
    }, [isCar]);

    const closeAccount = useCallback(() => {
        if (account.pendingSwitch) account.cancelSwitch(account.pendingSwitch.request.id);
        account.closeLogin();
        setRoute(current => ({ ...current, overlay: null }));
        setLoginError(null);
        setLoginTargetProviderId(null);
        loginCompletionBaselineRef.current = null;
    }, [account.cancelSwitch, account.closeLogin, account.pendingSwitch]);

    const cancelPendingChromeReveal = useCallback(() => {
        if (pendingChromeRevealTimerRef.current === null) return;
        window.clearTimeout(pendingChromeRevealTimerRef.current);
        pendingChromeRevealTimerRef.current = null;
    }, []);

    const revealPlayerChrome = useCallback(() => {
        cancelPendingChromeReveal();
        setRoute(current => (
            current.page === 'player' && !current.overlay
                ? { ...current, overlay: 'controls' }
                : current
        ));
    }, [cancelPendingChromeReveal]);

    const schedulePlayerChromeReveal = useCallback(() => {
        cancelPendingChromeReveal();
        // A hidden-player horizontal press may start a double-tap skip. Delay chrome
        // activation until the second press can no longer complete that gesture.
        pendingChromeRevealTimerRef.current = window.setTimeout(() => {
            pendingChromeRevealTimerRef.current = null;
            trackSkipGestureRef.current.clear();
            revealPlayerChrome();
        }, TV_TRACK_SKIP_INTERVAL_MS);
    }, [cancelPendingChromeReveal, revealPlayerChrome]);

    const closeControls = useCallback(() => {
        cancelPendingChromeReveal();
        trackSkipGestureRef.current.clear();
        setRoute(current => (
            current.overlay === 'controls' ? { ...current, overlay: null } : current
        ));
    }, [cancelPendingChromeReveal]);

    const hideControls = useCallback(() => closeControls(), [closeControls]);
    const touchControls = useTvControlsAutoHide({
        active: !isCar && !chunkFailure && !carSeeking && route.page === 'player' && route.overlay === 'controls',
        onHide: hideControls,
    });
    const revealPlayerChromeFromTouch = useCallback(() => {
        revealPlayerChrome();
        touchControls();
    }, [revealPlayerChrome, touchControls]);
    const defaultFocus = useMemo(() => ({
        home: carSearch
            ? 'home-search'
            : inlineCollection
                ? 'overlay-close'
                : carRecommendQueueOpen
                    ? 'car-section-radio'
                    : isCar ? 'car-play' : 'home-hero',
        controls: 'controls-play',
        'car-player': player.currentIndex >= 0 ? 'queue-current' : 'overlay-close',
        effects: isCar ? `car-dock-${carDock}` : `effects-lyrics-${player.visualizerMode}`,
        queue: player.currentIndex >= 0
            ? 'queue-current'
            : player.queue[0]
                ? `queue-${player.queue[0].id}-0`
                : undefined,
        collection: 'collection-play-all',
        search: 'search-input',
        exit: 'exit-background',
        update: 'car-update-action',
        failure: 'failure-home',
        login: account.pendingSwitch
            ? 'login-switch-confirm'
            : account.login?.methods[0]
                ? `login-method-${account.login.methods[0].id}`
                : account.login
                    ? account.login.localService.failed
                        ? 'login-restart'
                        : canRetryLogin(account.login, Date.now())
                            ? 'login-retry'
                            : `login-provider-${account.activeProviderId}`
                    : `login-provider-${account.activeProviderId}`,
    }), [
        account.activeProviderId,
        account.login,
        account.pendingSwitch,
        carDock,
        isCar,
        inlineCollection,
        carSearch,
        carRecommendQueueOpen,
        player.currentIndex,
        player.queue[0]?.id,
        player.visualizerMode,
    ]);
    const { moveFocus, focusKey } = useTvFocus(
        activeLayer,
        `${route.page}:${route.overlay}:${carUpdateOpen}:${collection?.id ?? ''}:${player.currentIndex}:${
            account.login?.phase ?? ''
        }:${account.pendingSwitch?.request.id ?? ''}`,
        defaultFocus,
        RESET_FOCUS_MEMORY_LAYERS,
    );

    const goBack = useCallback((): boolean => {
        if (carUpdateOpen) {
            carAppUpdater.dismissPrompt();
            return true;
        }
        cancelRadioPlayback();
        if (route.overlay === 'login') {
            closeAccount();
            return true;
        }
        const next = isCar && route.page === 'player' && route.overlay === 'controls'
            ? carHomeReturn.current
            : resolveTvBackRoute(route, { offerExit: !isCar });
        if (!next) return false;
        if (route.overlay === 'collection') setCollection(null);
        setRoute(next);
        return true;
    }, [cancelRadioPlayback, carUpdateOpen, closeAccount, isCar, route]);

    const handleAction = useCallback((
        action: TvRemoteAction,
        { repeat }: { repeat: boolean },
    ): boolean => {
        if (
            !isCar && !chunkFailure && route.page === 'player' && route.overlay === null
            && (action === 'left' || action === 'right')
        ) {
            if (!repeat) playbackHorizontalGesture.press(action, player);
            return true;
        }
        if (action === 'back' || chunkFailure || route.page !== 'player' || route.overlay !== null) {
            playbackHorizontalGesture.clear();
        } else {
            playbackHorizontalGesture.finish(player);
        }

        if (action === 'back') {
            cancelPendingChromeReveal();
            trackSkipGestureRef.current.clear();
            if (chunkFailure) {
                dismissChunkFailure();
                return true;
            }
            return goBack();
        }

        if (chunkFailure) {
            if (action === 'ok') return clickFocusedTvElement();
            if (isTvDirection(action)) return moveFocus(action);
            return true;
        }

        if (route.page === 'player' && action === 'menu') {
            cancelPendingChromeReveal();
            trackSkipGestureRef.current.clear();
            if (route.overlay !== 'queue') console.info('[TV Player] Menu opened queue');
            setRoute(resolveTvQueueRoute);
            return true;
        }

        if (handleTvPlayerHorizontalAction({
            route,
            action,
            repeat,
            now: performance.now(),
            gesture: trackSkipGestureRef.current,
            cancelPendingChromeReveal,
            scheduleChromeReveal: schedulePlayerChromeReveal,
            skipPrevious: player.skipPrevious,
            next: player.next,
            moveFocus,
        })) return true;

        if (route.page === 'player' && !route.overlay && shouldRevealTvPlayerChrome(action)) {
            trackSkipGestureRef.current.clear();
            revealPlayerChrome();
            return true;
        }

        cancelPendingChromeReveal();
        // Any other action abandons an in-flight hidden-player skip gesture.
        trackSkipGestureRef.current.clear();

        if (action === 'ok') return clickFocusedTvElement();
        if (isTvDirection(action)) return moveFocus(action);
        if (action === 'menu') return false;
        return false;
    }, [
        cancelPendingChromeReveal,
        chunkFailure,
        dismissChunkFailure,
        goBack,
        isCar,
        playbackHorizontalGesture,
        player,
        revealPlayerChrome,
        route,
        moveFocus,
        schedulePlayerChromeReveal,
    ]);

    useLayoutEffect(() => () => playbackHorizontalGesture.clear(), [
        playbackHorizontalGesture,
        route.page,
        route.overlay,
        chunkFailure,
        currentSongKey,
        player.currentIndex,
    ]);

    useTvRemote({
        onAction: handleAction,
        onRelease: action => {
            if (action === 'left' || action === 'right') playbackHorizontalGesture.release(action, player);
        },
        onReset: playbackHorizontalGesture.clear,
        onHandledKey: () => {
            if (!chunkFailure && route.overlay === 'controls') touchControls();
        },
    });

    useEffect(() => {
        if (route.overlay !== 'login' || account.pendingSwitch) return;
        const completion = account.lastLoginCompletion;
        if (
            !completion
            || completion.outcome !== 'completed'
            || completion.sessionId === loginCompletionBaselineRef.current
        ) return;
        loginCompletionBaselineRef.current = completion.sessionId;
        setRoute(current => ({ ...current, overlay: null }));
        setLoginError(null);
        setLoginTargetProviderId(null);
    }, [account.lastLoginCompletion, account.pendingSwitch, route.overlay]);

    useEffect(() => {
        applyKeepScreenOn(route.page === 'player' || readStoredKeepScreenOn());
    }, [route.page]);

    useEffect(() => () => cancelPendingChromeReveal(), [cancelPendingChromeReveal]);
    useEffect(() => () => {
        if (recommendFocusFrameRef.current !== null) {
            window.cancelAnimationFrame(recommendFocusFrameRef.current);
            recommendFocusFrameRef.current = null;
        }
    }, []);

    const openAccount = useCallback(() => {
        cancelRadioPlayback();
        setLoginError(null);
        setLoginTargetProviderId(null);
        loginCompletionBaselineRef.current = account.lastLoginCompletion?.sessionId ?? null;
        setRoute(current => ({ ...current, overlay: 'login' }));
    }, [account.lastLoginCompletion, cancelRadioPlayback]);

    // 播放失败「去登录」：打开账号面板并直接发起对应平台的登录（与面板里点该平台一行一致）。
    const openLoginFor = useCallback((providerId?: OnlineProviderId) => {
        openAccount();
        if (!providerId) return;
        setLoginTargetProviderId(providerId);
        void account.startLoginFor(providerId).catch((error: unknown) => {
            setLoginError(error instanceof Error ? error.message : String(error));
        });
    }, [account, openAccount]);

    const openSearch = useCallback(() => {
        cancelRadioPlayback();
        setRoute(current => (
            current.page === 'home' ? { ...current, overlay: 'search' } : current
        ));
    }, [cancelRadioPlayback]);

    const openPlayer = useCallback(() => {
        if (playerChunkPrefetchFailedRef.current) {
            setChunkFailure(true);
            return;
        }
        if (isCar && routeRef.current.page === 'home') {
            const { overlay } = routeRef.current;
            carHomeReturn.current = overlay === 'search'
                || overlay === 'collection'
                || overlay === 'recommend-queue'
                ? routeRef.current : TV_HOME_ROUTE;
        }
        setRoute(current => ({ ...current, page: 'player', overlay: isCar ? 'controls' : null }));
    }, [isCar]);

    useTvWidgetOpenPlayer(openPlayer);

    const openEffects = useCallback(() => {
        if (isCar) {
            setRoute(current => current.page === 'player' && (!current.overlay || current.overlay === 'queue')
                ? { ...current, overlay: 'effects' }
                : resolveTvEffectsRoute(current));
            return;
        }
        if (effectsChunkPrefetchFailedRef.current) {
            setChunkFailure(true);
            return;
        }
        void loadTvEffectsOverlay()
            .then(() => {
                setRoute(current => isCar && current.overlay === 'queue'
                    ? { ...current, overlay: 'effects' } : resolveTvEffectsRoute(current));
            })
            .catch(reportChunkFailure);
    }, [isCar, reportChunkFailure]);

    const leaveInBackground = useCallback(() => {
        setRoute(current => (
            current.overlay === 'exit' ? { ...current, overlay: null } : current
        ));
        void nativePlayback.moveToBackground().then(moved => {
            if (moved) return;
            setRoute(current => (
                current.overlay ? current : { ...current, overlay: 'exit' }
            ));
        });
    }, [nativePlayback.moveToBackground]);

    const exitTvApp = useCallback(() => {
        void nativePlayback.exitApp();
    }, [nativePlayback.exitApp]);

    const activateHero = useCallback(() => {
        cancelRadioPlayback();
        if (player.currentSong) {
            player.resumeCurrent();
            openPlayer();
            return;
        }
        if (library.localSongs.length > 0) {
            player.playQueue(library.localSongs, 0);
            openPlayer();
            return;
        }
        if (library.likedSongs.length > 0) {
            player.playQueue(library.likedSongs, 0);
            openPlayer();
            return;
        }
        if (!account.isAuthenticated) openAccount();
    }, [account.isAuthenticated, cancelRadioPlayback, library.likedSongs, library.localSongs, openAccount, openPlayer, player]);

    const playTracks = useCallback((songs: SongResult[], startIndex: number, stayOnHome = false) => {
        if (songs.length === 0) return;
        cancelRadioPlayback();
        player.playQueue(songs, startIndex);
        if (!stayOnHome) {
            if (!isCar) setCollection(null);
            openPlayer();
        }
    }, [cancelRadioPlayback, isCar, openPlayer, player]);

    const playPersonalFm = useCallback((
        songs: SongResult[],
        launch: PersonalFmLaunch,
    ) => {
        if (songs.length === 0) return;
        player.playPersonalFm(songs, launch);
        player.prefetchPersonalFmBatch();
        if (!isCar) setCollection(null);
        openPlayer();
    }, [isCar, openPlayer, player]);

    const playCollection = useCallback(async (
        collection: ProviderCollection | null | undefined,
        canPlay: () => boolean,
    ): Promise<boolean> => {
        if (!collection) return false;
        try {
            const limit = Math.min(200, Math.max(1, collection.trackCount ?? 100));
            const page = await omni.getCollectionTracks(collection, { limit, offset: 0 });
            const playable = selectTvVoicePlayQueue(page.items, '');
            if (!playable || !canPlay()) return false;
            playTracks(playable.songs, playable.startIndex);
            return true;
        } catch (error) {
            console.warn('[TV Voice] Collection playback failed', error);
            return false;
        }
    }, [playTracks]);

    useCarMediaCatalog(isCar, library, playTracks, player.readPlaybackRevision);

    const playVoiceEntry = useCallback(async (
        entry: string,
        query: string | null,
        canPlay: () => boolean,
    ): Promise<boolean> => {
        if (!canPlay()) return false;
        switch (entry) {
            case 'music.resume':
                if (player.currentSong || library.localSongs.length || library.likedSongs.length) {
                    activateHero();
                    return true;
                }
                return false;
            case 'music.liked':
                if (library.likedSongs.length === 0) return false;
                playTracks(library.likedSongs, 0);
                return true;
            case 'music.local':
                if (library.localSongs.length === 0) return false;
                playTracks(library.localSongs, 0);
                return true;
            case 'music.recent':
                if (library.recentLocalSongs.length === 0) return false;
                playTracks(library.recentLocalSongs, 0);
                return true;
            case 'music.personal_fm': {
                const playback = await online.playPersonalFm();
                if (!playback || !canPlay()) return false;
                playPersonalFm(playback.songs, playback.launch);
                return true;
            }
            case 'music.daily_recommendations': {
                const songs = await online.playDailyRecommendations();
                if (!songs || !canPlay()) return false;
                playTracks(songs, 0);
                return true;
            }
            case 'music.cloud':
                return playCollection(library.playlists.find(item => item.type === 'cloud'), canPlay);
            case 'music.playlist':
                return playCollection(selectTvVoiceNamedItem(library.playlists, query), canPlay);
            case 'music.album': {
                const card = selectTvVoiceNamedItem(online.albumCards, query);
                if (await playCollection(card?.raw as ProviderCollection | undefined, canPlay)) return true;
                if (!query || !canPlay()) return false;
                try {
                    const albums = await omni.searchProviderCollections(
                        account.activeProviderId, 'album', query, { limit: 12, offset: 0 },
                    );
                    if (await playCollection(selectTvVoiceNamedItem(albums.items, query), canPlay)) return true;
                    if (!canPlay()) return false;
                    const page = await omni.searchSongs(query, { limit: 40, offset: 0 });
                    const playable = selectTvVoicePlayQueue(page.items, query);
                    if (!playable || !canPlay()) return false;
                    playTracks(playable.songs, playable.startIndex);
                    return true;
                } catch (error) {
                    console.warn('[TV Voice] Album search failed', error);
                    return false;
                }
            }
            case 'music.radio': {
                const card = selectTvVoiceNamedItem(
                    online.radioCards.filter(item => (
                        item.id !== PERSONAL_FM_CARD_ID
                        && item.id !== DAILY_RECOMMENDATIONS_CARD_ID
                    )),
                    query,
                );
                if (!card) return false;
                const selection =
                    (card.raw as { personalFm?: PersonalFmLaunch } | undefined)?.personalFm;
                if (selection) {
                    const playback = await online.playPersonalFm(selection);
                    if (!playback || !canPlay()) return false;
                    playPersonalFm(playback.songs, playback.launch);
                    return true;
                }
                return playCollection(card?.raw as ProviderCollection | undefined, canPlay);
            }
            default:
                return false;
        }
    }, [
        account.activeProviderId,
        activateHero,
        library.likedSongs,
        library.localSongs,
        library.playlists,
        library.recentLocalSongs,
        online.albumCards,
        online.playDailyRecommendations,
        online.playPersonalFm,
        online.radioCards,
        playCollection,
        playPersonalFm,
        playTracks,
        player.currentSong,
    ]);

    useTvVoicePlay({
        ready: !isCar || player.queueRestored,
        readRevision: player.readPlaybackRevision,
        currentSongKey,
        onPlayTracks: playTracks,
        onResume: activateHero,
        onPlayEntry: playVoiceEntry,
    });

    const openCollection = useCallback((nextCollection: ProviderCollection) => {
        cancelRadioPlayback();
        setCollection(nextCollection);
        setRoute(current => ({ ...current, overlay: 'collection' }));
    }, [cancelRadioPlayback]);

    const activateCarRecommend = useCallback(() => {
        const focusRecommendMenu = () => {
            focusKey('home', 'car-section-radio');
            if (recommendFocusFrameRef.current !== null) {
                window.cancelAnimationFrame(recommendFocusFrameRef.current);
            }
            recommendFocusFrameRef.current = window.requestAnimationFrame(() => {
                recommendFocusFrameRef.current = null;
                focusKey('home', 'car-section-radio');
            });
        };

        if (!account.isAuthenticated) {
            cancelRadioPlayback();
            if (routeRef.current.overlay !== null) setRoute(TV_HOME_ROUTE);
            setCarView({ section: 'radio', limit: initialCarView.limit });
            focusRecommendMenu();
            return;
        }

        const target = useCarPlaybackSettingsStore.getState().recommendTarget;
        const requestId = ++carRecommendRequestIdRef.current;
        setCarRecommendTarget(target);
        setCarRecommendQueueReady(false);
        setCarRecommendLoading(true);
        setRoute({ page: 'home', overlay: 'recommend-queue' });
        focusRecommendMenu();

        void playCarRecommendTarget({
            target,
            online,
            onPlayPersonalFm: (songs, launch) => {
                if (requestId !== carRecommendRequestIdRef.current) return;
                cancelRadioPlayback();
                player.playPersonalFm(songs, launch);
                player.prefetchPersonalFmBatch();
                setCarRecommendQueueReady(true);
            },
            onPlayTracks: (songs, startIndex) => {
                if (requestId !== carRecommendRequestIdRef.current) return;
                cancelRadioPlayback();
                player.playQueue(songs, startIndex);
                setCarRecommendQueueReady(true);
            },
        }).finally(() => {
            if (requestId === carRecommendRequestIdRef.current) {
                setCarRecommendLoading(false);
            }
        });
    }, [account.isAuthenticated, cancelRadioPlayback, focusKey, online, player]);

    return (
        <div
            className={`tv-app${route.page === 'player' ? ' is-player' : ''}${
                constrained ? ' is-constrained' : ''
            }${isCar ? ' is-car' : ''}${carQueueOpen ? ' is-queue-open' : ''}${touchInput ? ' is-touch-input' : ''}`}
            id={carQueueOpen ? 'tv-layer-car-player' : undefined}
            data-tv-performance-tier={performanceProfile.tier}
            data-tv-variant={variant}
            data-car-preset={isCar ? carDock : undefined}
            data-liquid-palette={isCar ? carLook.liquidMeshPalette : undefined}
        >
            <audio
                ref={player.audioRef}
                className="tv-audio"
                preload="metadata"
                playsInline
                crossOrigin="anonymous"
            />
            {isCar && (
                <TvCarRecentPlaysRecorder
                    nativeMedia={player.nativeMedia}
                    audioRef={player.audioRef}
                    currentSong={player.currentSong}
                />
            )}
            <TvChunkLoadBoundary
                key={isCar ? carBoundaryRevision : route.page}
                onChunkError={reportChunkFailure}
            >
                {isCar && (
                    <CarHome
                        account={account}
                        library={library}
                        player={player}
                        online={online}
                        onOpenCollection={openCollection}
                        onPlayPersonalFm={playPersonalFm}
                        onOpenEffects={() => setRoute({ page: 'home', overlay: 'effects' })}
                        view={carView}
                        onViewChange={view => {
                            cancelRadioPlayback();
                            if (carDetailOpen) goBack();
                            setCarView(view);
                        }}
                        onActivateRecommend={activateCarRecommend}
                        recommendQueueActive={carRecommendQueueOpen}
                        onActivateHero={() => {
                            const songs = library.recentPlayedSongs.length ? library.recentPlayedSongs : library.likedSongs;
                            if (songs.length) playTracks(songs, 0, true);
                            else openSearch();
                        }}
                        onOpenPlayer={openPlayer}
                        hidden={route.page !== 'home'}
                        searchActive={carSearch}
                        detail={carSearch ? (
                            <Suspense fallback={null}>
                                <TvSearchOverlay car onClose={goBack}
                                    onPlayTracks={(songs, index) => playTracks(songs, index, true)} />
                            </Suspense>
                        ) : inlineCollection ? (
                            <Suspense fallback={null}>
                                <TvCollectionOverlay collection={inlineCollection} car paginate onClose={goBack}
                                    onPlayTracks={(songs, index) => playTracks(songs, index, true)} />
                            </Suspense>
                        ) : carRecommendQueueOpen ? (
                            <CarRecommendQueue
                                target={carRecommendTarget}
                                queue={carRecommendQueueReady ? player.queue : []}
                                currentIndex={carRecommendQueueReady ? player.currentIndex : -1}
                                loading={carRecommendLoading}
                                error={Boolean(online.radioActionError)}
                                onPlayIndex={index => player.playQueueItem(index)}
                            />
                        ) : null}
                        onOpenAccount={openAccount}
                        onOpenSearch={openSearch}
                        onPlayTracks={(songs, index) => playTracks(songs, index, true)}
                        onPlayRecommendedTracks={(songs, index) => playTracks(songs, index, false)}
                        inert={carUpdateOpen || (route.overlay !== null && !carDetailOpen)}
                    />
                )}
                {route.page === 'home' && !isCar && (
                    <Suspense fallback={<div className="tv-page tv-home-page" aria-busy="true" />}>
                        <TvHome
                            account={account}
                            library={library}
                            online={online}
                            player={player}
                            onActivateHero={activateHero}
                            onOpenAccount={openAccount}
                            onOpenSearch={openSearch}
                            onPlayTracks={playTracks}
                            onPlayPersonalFm={playPersonalFm}
                            onOpenCollection={openCollection}
                            inert={route.overlay !== null}
                        />
                    </Suspense>
                )}
                {route.page === 'player' && (isCar ? (
                    <Suspense fallback={<div className="tv-page tv-player-page" aria-busy="true" />}>
                        <CarPlayer
                            player={player}
                            like={songLike}
                            inert={carUpdateOpen || (!carQueueOpen && route.overlay !== null && route.overlay !== 'controls')}
                            queueOpen={carQueueOpen}
                            onBack={() => setRoute(carHomeReturn.current)}
                            onSeekingChange={setCarSeeking}
                            onOpenQueue={() => setRoute(current => ({ ...current, overlay: carQueueOpen ? 'controls' : 'queue' }))}
                            onSongLikeChanged={library.applyLikedSongChange}
                            onOpenAccount={openLoginFor}
                        />
                    </Suspense>
                ) : (
                    <Suspense fallback={<div className="tv-page tv-player-page" aria-busy="true" />}>
                        <TvPlayer
                            player={player}
                            controlsOpen={isTvPlayerControlsVisible(route)}
                            constrained={constrained}
                            onOpenQueue={() => setRoute(current => ({ ...current, overlay: 'queue' }))}
                            onOpenEffects={openEffects}
                            onRevealControls={revealPlayerChromeFromTouch}
                            onSongLikeChanged={library.applyLikedSongChange}
                            inert={route.overlay !== null && route.overlay !== 'controls'}
                        />
                    </Suspense>
                ))}
                {(isCar ? route.page === 'player' : route.overlay === 'queue') && (
                    <TvQueueOverlay
                        open={route.overlay === 'queue'}
                        isPlaying={player.status === 'playing'}
                        queue={player.queue}
                        currentIndex={player.currentIndex}
                        car={isCar}
                        onClose={isCar ? goBack : undefined}
                        onPlay={index => {
                            cancelRadioPlayback();
                            player.playQueueItem(index);
                            if (!isCar) setRoute({ page: 'player', overlay: 'controls' });
                        }}
                    />
                )}
                {route.overlay === 'effects' && (isCar ? (
                    <Suspense fallback={null}>
                        <CarPlayerThemeOverlay onClose={goBack} abovePlayer={route.page === 'player'} />
                    </Suspense>
                ) : (
                    <TvChunkLoadBoundary onChunkError={reportChunkFailure}>
                        <Suspense fallback={null}>
                            <TvEffectsOverlay
                                visualizerMode={player.visualizerMode}
                                backgroundMode={player.backgroundMode}
                                onVisualizerModeChange={player.setVisualizerMode}
                                onBackgroundModeChange={player.setBackgroundMode}
                            />
                        </Suspense>
                    </TvChunkLoadBoundary>
                ))}
                {!isCar && route.overlay === 'collection' && collection && (
                    <Suspense fallback={null}>
                        <TvCollectionOverlay collection={collection} onPlayTracks={playTracks} />
                    </Suspense>
                )}
                {!isCar && route.overlay === 'search' && (
                    <Suspense fallback={null}>
                        <TvSearchOverlay onPlayTracks={playTracks} />
                    </Suspense>
                )}
                {route.overlay === 'login' && (
                    <Suspense fallback={null}>
                        <TvLoginOverlay
                            car={isCar}
                            account={account}
                            loginProviderId={account.login?.providerId ?? loginTargetProviderId}
                            startError={loginError}
                            onSwitchConfirmed={closeAccount}
                            onClose={isCar ? goBack : undefined}
                        />
                    </Suspense>
                )}
                {route.overlay === 'exit' && !isCar && (
                    <Suspense fallback={null}>
                        <TvExitOverlay
                            isPlaying={player.status === 'playing'}
                            canBackground={nativePlayback.canBackground}
                            canExit={nativePlayback.canExit}
                            onBackground={leaveInBackground}
                            onExit={exitTvApp}
                            onClose={isCar ? goBack : undefined}
                        />
                    </Suspense>
                )}
            </TvChunkLoadBoundary>
            {carUpdateOpen && (
                <CarUpdateOverlay
                    update={carUpdate}
                    onClose={carAppUpdater.dismissPrompt}
                />
            )}
            {chunkFailure && <TvChunkFailureOverlay onBackHome={dismissChunkFailure} />}
        </div>
    );
};
