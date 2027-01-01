package top.izuna.foliamajor;

import com.getcapacitor.JSObject;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.media.AudioManager;
import android.media.MediaDescription;
import android.media.MediaMetadata;
import android.media.Rating;
import android.media.browse.MediaBrowser;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.service.media.MediaBrowserService;
import android.view.KeyEvent;

import androidx.core.app.ServiceCompat;
import androidx.media3.common.Player;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

import org.json.JSONArray;
import org.json.JSONObject;

import top.izuna.foliamajor.coloros.ColorOsLyricBridge;

public class FoliaPlaybackService extends MediaBrowserService {
    private static final String CHANNEL_ID = "folia_playback";
    private static final int NOTIFICATION_ID = 31009;
    private static final int CATALOG_OPEN_NOTIFICATION_ID = 31010;
    private static final String BROWSER_ROOT_ID = "__ROOT__";
    private static final String BROWSER_RESUME_ID = "car-resume";
    private static final String BROWSER_CURRENT_ID = "current";
    private static final String BROWSER_QUEUE_ID = "queue";
    private static final String BROWSER_QUEUE_ITEM_PREFIX = "queue:";
    private static final int MAX_BROWSER_QUEUE_ITEMS = 300;
    public static final String ACTION_REFRESH_METADATA = "top.izuna.foliamajor.action.REFRESH_METADATA";
    private static final String ACTION_TOGGLE_LIKE = "music.toggle_like";
    // Accessed only on the Android main thread by the car playback bridge and media callbacks.
    private static FoliaPlaybackService foregroundInstance;
    private static FoliaPlaybackService pendingRestore;
    private static final String INTERNAL_UPDATE_TOKEN = UUID.randomUUID().toString();
    private static final String INTERNAL_UPDATE_EXTRA = "internalPlaybackUpdate";

    static Intent internalPlaybackUpdate(Intent intent) {
        return intent.putExtra(INTERNAL_UPDATE_EXTRA, INTERNAL_UPDATE_TOKEN);
    }
    private MediaSession mediaSession;
    private final CarControlPolicy recovery = new CarControlPolicy();
    private CarPresentationLyrics presentation;
    private boolean carCheckScheduled;
    private final Runnable carCheck = new Runnable() {
        @Override public void run() {
            carCheckScheduled = false;
            if (!running || !cachedPlaying) return;
            boolean nativeAudio = ownsCarAudio();
            if (nativeAudio && !carAudio.player().isPlaying()) return;
            long now = SystemClock.elapsedRealtime();
            boolean lyrics = CarIntegration.enabled(FoliaPlaybackService.this, "lyrics");
            if (!lyrics && presentation != null) presentation.close();
            if (lyrics) {
                if (presentation == null) presentation = new CarPresentationLyrics(FoliaPlaybackService.this);
                presentation.update(cachedSongKey, nativeAudio ? carAudio.player().getCurrentPosition()
                    : cachedPositionMs, true);
            }
            // Never cycle a healthy session or request focus a second time.
            if (recovery.checkDue(now, true) && nativeAudio && mediaSession != null) {
                boolean repaired = !mediaSession.isActive() && CarIntegration.enabled(FoliaPlaybackService.this, "recovery");
                if (repaired) {
                    mediaSession.setActive(true);
                    CarIntegration.note("session-restored");
                }
                if (repaired || CarIntegration.enabled(FoliaPlaybackService.this, "metadata")) {
                    readCarAudioState();
                    applyCachedMetadata(false);
                }
            }
            carCheckScheduled = mainHandler.postDelayed(this, lyrics ? 1000L : 15_000L);
        }
    };

    void refreshCarOptions() {
        mainHandler.removeCallbacks(carCheck);
        carCheckScheduled = false;
        if (presentation != null) presentation.close();
        scheduleCarCheck();
    }

    private void scheduleCarCheck() {
        if (!cachedPlaying) {
            mainHandler.removeCallbacks(carCheck);
            carCheckScheduled = false;
            recovery.checkDue(0, false);
            if (presentation != null) presentation.close();
        } else if (!carCheckScheduled) {
            carCheckScheduled = mainHandler.post(carCheck);
        }
    }

    String carStatus() {
        return "session=" + (mediaSession != null && mediaSession.isActive())
            + " playing=" + cachedPlaying + " native=" + ownsCarAudio()
            + (ownsCarAudio() ? " suppression=" + carAudio.player().getPlaybackSuppressionReason() : "");
    }
    private CarMediaCatalog carMediaCatalog;
    private final Runnable catalogChanged = () -> {
        notifyChildrenChanged(BROWSER_ROOT_ID);
        carMediaCatalog.notifyFolders(this);
    };
    private CarAudioEngine carAudio;
    private String carAudioRequest = "";
    private CarPlaybackRecovery checkpoint;
    private String recoverySource;
    private CarBackgroundQueue backgroundQueue;
    private boolean playedCurrentSource;
    private final Runnable stopDetachedPlayer = () -> {
        if (ownsCarAudio() && !wantsPlayback() && !FoliaNativePlugin.hasMediaListener()) stopSelf();
    };
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();
    private final OkHttpClient artworkClient = new OkHttpClient();
    private final Map<String, Bitmap> artworkCache = new ConcurrentHashMap<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile String currentArtworkUrl = "";
    private volatile String appliedArtworkUrl = "";
    private volatile Bitmap appliedArtworkBitmap = null;
    private volatile String lastRequestedCoverUrl = "";
    private volatile String cachedTitle = "";
    private volatile String cachedArtist = "";
    private volatile String cachedAlbum = "";
    private volatile String cachedCoverUrl = "";
    private volatile String cachedSongKey = "";
    private volatile String cachedLaunchTarget = "auto";
    private volatile long cachedDurationMs = 0L;
    private volatile long cachedPositionMs = 0L;
    private volatile boolean cachedPlaying = false;
    private volatile boolean cachedLiked = false;
    private volatile boolean cachedCanLike = false;
    private volatile List<QueuedTrack> cachedQueue = Collections.emptyList();
    private static final java.util.concurrent.atomic.AtomicLong QUEUE_IDS =
        new java.util.concurrent.atomic.AtomicLong(android.os.SystemClock.elapsedRealtime() * 1000L + 1);
    private String cachedQueueJson;
    private static volatile boolean running = false;
    private static volatile boolean hasCurrentTrack = false;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private static volatile String powerDiagnostic = "inactive";
    private static final long SERVICE_HEARTBEAT_INTERVAL_MS = 10_000L;
    private static final long WIDGET_REFRESH_INTERVAL_MS = 1_000L;
    /**
     * `service-start` 的重复记录间隔。前台服务每次收到播放状态推送都会走一遍 `onStartCommand`，
     * 崩溃历史只留 20 条，不节流的话这些重复记录会把真正的退出原因挤掉。
     */
    private static final long SERVICE_START_RECORD_INTERVAL_MS = 5_000L;
    private volatile boolean lastPlaying = false;
    private volatile long lastServiceStartRecordAt = 0L;
    private volatile boolean lastServiceStartPlaying = false;
    private volatile String lastServiceStartSongKey = "";
    private final Runnable widgetRefreshRunnable = new Runnable() {
        @Override
        public void run() {
            if (!running || !cachedPlaying) return;
            if (FoliaMusicWidgetProvider.hasPlacedWidgets(FoliaPlaybackService.this)) {
                FoliaWidgetStore.refreshAllWidgetsIfChanged(FoliaPlaybackService.this);
            }
            mainHandler.postDelayed(this, WIDGET_REFRESH_INTERVAL_MS);
        }
    };
    private final Runnable serviceHeartbeatRunnable = new Runnable() {
        @Override
        public void run() {
            recordServiceHeartbeat();
            if (ownsCarAudio()) checkpointCarAudio();
            mainHandler.postDelayed(this, SERVICE_HEARTBEAT_INTERVAL_MS);
        }
    };

    private static final class QueuedTrack {
        final long id = QUEUE_IDS.getAndIncrement();
        final int sourceIndex;
        final String title;
        final String artist;
        final String album;
        final String coverUrl;
        final String songKey;
        final long durationMs;

        QueuedTrack(
            int sourceIndex,
            String title,
            String artist,
            String album,
            String coverUrl,
            String songKey,
            long durationMs
        ) {
            this.sourceIndex = sourceIndex;
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.coverUrl = coverUrl;
            this.songKey = songKey;
            this.durationMs = durationMs;
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        checkpoint = new CarPlaybackRecovery(this);
        carMediaCatalog = CarMediaCatalog.get(this);
        carMediaCatalog.observe(catalogChanged);
        running = true;
        createNotificationChannel();
        mediaSession = new MediaSession(this, "FoliaPlayback");
        mediaSession.setCallback(new MediaSession.Callback() {
            private void trace(String kind) {
                String caller = null;
                if (Build.VERSION.SDK_INT >= 28 && mediaSession != null) {
                    try {
                        caller = mediaSession.getCurrentControllerInfo().getPackageName();
                    } catch (RuntimeException unavailable) {
                        // Some OEM callbacks lack controller information.
                    }
                }
                CarMediaDiagnostics.record(kind, caller);
            }

            @Override public boolean onMediaButtonEvent(Intent intent) {
                if (intent == null || !CarIntegration.enabled(FoliaPlaybackService.this, "keys")) {
                    return super.onMediaButtonEvent(intent);
                }
                KeyEvent key = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                String action = key == null ? null : CarActivity.mediaActionFor(key.getKeyCode());
                if (action == null) return super.onMediaButtonEvent(intent);
                if (CarIntegration.accept(FoliaPlaybackService.this, key, "button:", action)) {
                    trace("button:" + action);
                    emit(action);
                }
                return true;
            }
            @Override public void onPlay() { trace("play"); emit("play"); }
            @Override public void onPause() { trace("pause"); emit("pause"); }
            @Override public void onSkipToNext() { trace("next"); emit("next"); }
            @Override public void onSkipToPrevious() { trace("previous"); emit("previous"); }
            @Override public void onStop() { trace("stop"); emit("stop"); }
            @Override public void onSeekTo(long position) { trace("seek"); emitSeek(position); }
            @Override public void onSkipToQueueItem(long id) { trace("queue"); handleQueueSelection(id); }
            @Override public void onPlayFromSearch(String query, Bundle extras) {
                trace("search");
                CarIntegration.note("session-search");
                if (!CarIntegration.enabled(FoliaPlaybackService.this, "voice")) return;
                VoicePlayIntents.readSearch(query, extras).offer();
                openTargetActivity(cachedLaunchTarget);
            }
            @Override public void onCustomAction(String action, Bundle extras) {
                if (ACTION_TOGGLE_LIKE.equals(action)) {
                    if (cachedCanLike) {
                        CarIntegration.note("session:toggleLike");
                        FoliaNativePlugin.emitMediaAction("toggleLike");
                    }
                } else if ("music.liked".equals(action) || "music.personal_fm".equals(action)) {
                    FoliaNativePlugin.offerVoiceEntryRequest(action, null);
                    openTargetActivity(cachedLaunchTarget);
                } else {
                    super.onCustomAction(action, extras);
                }
            }
            @Override public void onSetRating(Rating rating) {
                if (!cachedCanLike || rating == null || !rating.isRated()
                    || rating.getRatingStyle() != Rating.RATING_HEART) return;
                if (rating.hasHeart() != cachedLiked) {
                    CarIntegration.note("session:rating");
                    FoliaNativePlugin.emitMediaAction("toggleLike");
                }
            }
            @Override public void onPlayFromMediaId(String mediaId, Bundle extras) {
                trace("mediaId");
                handlePlayFromMediaId(mediaId);
            }
        });
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setRatingType(Rating.RATING_HEART);
        mediaSession.setSessionActivity(buildSessionActivityIntent());
        mediaSession.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PLAY_FROM_MEDIA_ID | PlaybackState.ACTION_PLAY_FROM_SEARCH)
            .setState(PlaybackState.STATE_NONE, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f)
            .build());
        setSessionToken(mediaSession.getSessionToken());
        mediaSession.setActive(true);
        PowerManager powerManager = (PowerManager) getSystemService(POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Folia:Playback");
            wakeLock.setReferenceCounted(false);
        }
        WifiManager wifiManager = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        if (wifiManager != null) {
            int lockMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wifiManager.createWifiLock(lockMode, "Folia:Playback");
            wifiLock.setReferenceCounted(false);
        }
        recordServiceLifecycle("service-create", "Foreground playback service created");
        mainHandler.post(serviceHeartbeatRunnable);
    }

    /** ColorOS lyric bridge uses this to decide whether a metadata refresh intent is worth sending. */
    public static boolean isRunning() {
        return running;
    }

    static boolean hasCurrentTrack() {
        return running && hasCurrentTrack;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null && foregroundInstance != this) {
            restoreAfterProcessLoss(startId);
            return START_STICKY;
        }
        if (ownsCarAudio() && (intent == null
            || !INTERNAL_UPDATE_TOKEN.equals(intent.getStringExtra(INTERNAL_UPDATE_EXTRA)))
            && (intent == null || !ACTION_REFRESH_METADATA.equals(intent.getAction()))) {
            return START_STICKY;
        }
        if (intent == null || "clear".equals(intent.getAction())) {
            recordServiceLifecycle("service-stop-command", "Stop command received");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_REFRESH_METADATA.equals(intent.getAction())) {
            applyCachedMetadata();
            return START_STICKY;
        }

        if (pendingRestore == this) pendingRestore = null;
        if (carAudio == null) checkpoint.clear();
        return applyPlaybackUpdate(intent, flags);
    }

    private int applyPlaybackUpdate(Intent intent, int flags) {
        cachedTitle = intent.getStringExtra("title");
        cachedArtist = intent.getStringExtra("artist");
        cachedAlbum = intent.getStringExtra("album");
        cachedCoverUrl = intent.getStringExtra("coverUrl");
        cachedSongKey = intent.getStringExtra("songKey");
        String launchTarget = intent.getStringExtra("launchTarget");
        if (launchTarget != null && !launchTarget.isEmpty()) cachedLaunchTarget = launchTarget;
        if (mediaSession != null) mediaSession.setSessionActivity(buildSessionActivityIntent());
        String queueJson = intent.getStringExtra("queue");
        if (queueJson != null) updateBrowseQueue(queueJson);
        boolean isRedelivery = (flags & START_FLAG_REDELIVERY) != 0;
        cachedPlaying = !isRedelivery && intent.getBooleanExtra("playing", false);
        cachedLiked = intent.getBooleanExtra("liked", false);
        cachedCanLike = intent.getBooleanExtra("canLike", false);
        cachedPositionMs = intent.getLongExtra("position", 0);
        cachedDurationMs = intent.getLongExtra("duration", 0);
        if (cachedTitle == null) cachedTitle = "";
        if (cachedArtist == null) cachedArtist = "";
        if (cachedAlbum == null) cachedAlbum = "";
        if (cachedCoverUrl == null) cachedCoverUrl = "";
        if (cachedSongKey == null) cachedSongKey = "";
        hasCurrentTrack = !cachedSongKey.isEmpty();
        if (carAudio != null) {
            if (ownsCarAudio()) readCarAudioState();
            else releaseCarAudio();
        }
        lastPlaying = cachedPlaying;
        recordServiceStartIfNoteworthy();
        currentArtworkUrl = cachedCoverUrl.trim();
        Bitmap retainedArtwork = appliedArtworkBitmap;
        if (currentArtworkUrl.isEmpty()) {
            appliedArtworkUrl = "";
            appliedArtworkBitmap = null;
            retainedArtwork = null;
        }
        if (isRedelivery) {
            FoliaWidgetStore.setPausedFromService(this, false);
            FoliaWidgetStore.refreshAllWidgetsIfChanged(this);
        } else {
            syncWidgetPlayback(intent.getStringExtra("widgetLyricLines"));
        }
        if (!currentArtworkUrl.equals(lastRequestedCoverUrl)) {
            lastRequestedCoverUrl = currentArtworkUrl;
            FoliaNativePlugin.notePlaybackArtwork(
                currentArtworkUrl,
                currentArtworkUrl.isEmpty() ? "none" : "queued",
                ""
            );
        }

        // The notification goes on right below via startForeground; building it twice here was
        // one of the two writes per start command (the other is the lifecycle record).
        applyCachedMetadata(false);
        FoliaNativePlugin.notePlaybackArtworkApplied(retainedArtwork != null);

        Notification notification = buildNotification(cachedTitle, cachedArtist, wantsPlayback(), retainedArtwork);
        int foregroundType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            : 0;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, foregroundType);
        foregroundInstance = this;
        updatePlaybackLocks(needsPlaybackLocks());
        String requestedCover = currentArtworkUrl;
        loadArtwork(requestedCover, bitmap -> {
            if (!requestedCover.equals(currentArtworkUrl)) return;
            if (bitmap != null) FoliaWidgetStore.saveCoverAsync(this, requestedCover, bitmap);
            mediaSession.setMetadata(buildMetadata(cachedTitle, cachedArtist, cachedAlbum, cachedDurationMs, bitmap, cachedCoverUrl, cachedSongKey));
            FoliaNativePlugin.notePlaybackArtworkApplied(bitmap != null);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.notify(NOTIFICATION_ID, buildNotification(cachedTitle, cachedArtist, wantsPlayback(), bitmap));
            }
        });
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        CrashDiagnostics.recordText(
            getApplicationContext(),
            "activity-lifecycle",
            "service",
            "task-removed",
            "Task removed from recents",
            "FoliaPlaybackService.onTaskRemoved"
        );
        super.onTaskRemoved(rootIntent);
        // Some head units remove the UI task when switching apps. Keep active native playback
        // (including buffering and temporary focus loss), but let a paused task close normally.
        if (ownsCarAudio() && wantsPlayback()) return;
        stopSelf();
    }

    private MediaMetadata buildMetadata(
        String title,
        String artist,
        String album,
        long duration,
        Bitmap artwork,
        String coverUrl,
        String songKey
    ) {
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title == null ? "Folia" : title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist == null ? "" : artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, album == null ? "" : album)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
        if (artwork == null && coverUrl != null && !coverUrl.isEmpty()) {
            metadata.putString(MediaMetadata.METADATA_KEY_ART_URI, coverUrl);
            metadata.putString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI, coverUrl);
        }
        if (artwork != null) {
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ART, artwork);
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
        }
        if (cachedCanLike) {
            metadata.putRating(MediaMetadata.METADATA_KEY_USER_RATING, Rating.newHeartRating(cachedLiked));
        }
        ColorOsLyricBridge.attach(metadata, songKey);
        return metadata.build();
    }

    private void applyCachedMetadata() {
        applyCachedMetadata(true);
    }

    /** `notify=false`：紧接着就要 `startForeground` 的路径，不再重复构建一次通知。 */
    private void applyCachedMetadata(boolean notify) {
        if (mediaSession == null) return;
        Bitmap retained = appliedArtworkBitmap;
        mediaSession.setMetadata(buildMetadata(
            cachedTitle,
            cachedArtist,
            cachedAlbum,
            cachedDurationMs,
            retained,
            cachedCoverUrl,
            cachedSongKey
        ));
        mediaSession.setPlaybackState(buildPlaybackState(cachedPlaying, cachedPositionMs, cachedSongKey));
        if (notify) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null && running) {
                manager.notify(NOTIFICATION_ID, buildNotification(cachedTitle, cachedArtist, wantsPlayback(), retained));
            }
        }
    }

    private PlaybackState buildPlaybackState(boolean playing, long position, String songKey) {
        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_PLAY_FROM_MEDIA_ID
            | PlaybackState.ACTION_PLAY_FROM_SEARCH
            | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            | PlaybackState.ACTION_SKIP_TO_QUEUE_ITEM
            | PlaybackState.ACTION_SEEK_TO
            | PlaybackState.ACTION_STOP;
        if (cachedCanLike) actions |= PlaybackState.ACTION_SET_RATING;
        PlaybackState.Builder builder = new PlaybackState.Builder()
            .setActions(actions)
            .setState(
                playing ? PlaybackState.STATE_PLAYING
                    : wantsPlayback() ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PAUSED,
                position,
                playing ? 1f : 0f,
                SystemClock.elapsedRealtime()
            );
        if (cachedCanLike) {
            builder.addCustomAction(
                ACTION_TOGGLE_LIKE,
                getString(cachedLiked ? R.string.media_action_unlike : R.string.media_action_like),
                cachedLiked ? R.drawable.ic_shortcut_liked : R.drawable.ic_media_like_outline
            );
        }
        if (ColorOsLyricBridge.hasTranslationFor(songKey)) {
            builder.addCustomAction(new PlaybackState.CustomAction.Builder(
                ColorOsLyricBridge.ACTION_TOGGLE_TRANSLATION,
                "翻译",
                translationActionIcon()
            ).build());
        }
        builder.addCustomAction("music.liked", getString(R.string.shortcut_liked), R.drawable.ic_shortcut_liked);
        builder.addCustomAction("music.personal_fm", getString(R.string.shortcut_fm), R.drawable.ic_shortcut_fm);
        return builder.build();
    }

    private int translationActionIcon() {
        int icon = getApplicationInfo().icon;
        return icon != 0 ? icon : android.R.drawable.ic_menu_info_details;
    }

    private Notification buildNotification(
        String title,
        String artist,
        boolean playing,
        Bitmap artwork
    ) {
        Class<?> activityClass = activityClassForTarget(cachedLaunchTarget);
        Intent activityIntent = new Intent(this, activityClass)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            activityIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        int playPauseIcon = playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play;
        PendingIntent playPauseIntent = PendingIntent.getBroadcast(
            this,
            1,
            new Intent(this, PlaybackActionReceiver.class).setAction(playing ? "pause" : "play"),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent previousIntent = PendingIntent.getBroadcast(
            this,
            2,
            new Intent(this, PlaybackActionReceiver.class).setAction("previous"),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent nextIntent = PendingIntent.getBroadcast(
            this,
            3,
            new Intent(this, PlaybackActionReceiver.class).setAction("next"),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title == null ? "Folia" : title)
            .setContentText(artist == null ? "" : artist)
            .setContentIntent(contentIntent)
            .setOnlyAlertOnce(true)
            .setOngoing(playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(android.R.drawable.ic_media_previous, "Previous", previousIntent)
            .addAction(playPauseIcon, playing ? "Pause" : "Play", playPauseIntent)
            .addAction(android.R.drawable.ic_media_next, "Next", nextIntent)
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        if (artwork != null) builder.setLargeIcon(artwork);
        return builder.build();
    }

    private Class<?> activityClassForTarget(String target) {
        return CarActivity.class;
    }

    private PendingIntent buildSessionActivityIntent() {
        Intent activityIntent = new Intent(this, activityClassForTarget(cachedLaunchTarget))
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            this,
            4,
            activityIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    /**
     * The WebView owns audio decoding, but it publishes its queue snapshot through the same
     * foreground-service start command as the current metadata. Keeping that snapshot here lets
     * Android media browser clients enumerate and select queue items without a second queue state.
     */
    private void updateBrowseQueue(String rawQueue) {
        if (rawQueue != null && rawQueue.equals(cachedQueueJson)) return;
        List<QueuedTrack> parsed = new ArrayList<>();
        if (rawQueue != null && !rawQueue.isEmpty()) {
            try {
                JSONArray rows = new JSONArray(rawQueue);
                int limit = Math.min(rows.length(), MAX_BROWSER_QUEUE_ITEMS);
                for (int rowIndex = 0; rowIndex < limit; rowIndex += 1) {
                    JSONObject row = rows.optJSONObject(rowIndex);
                    if (row == null) continue;
                    String title = row.optString("title", "").trim();
                    if (title.isEmpty()) continue;
                    parsed.add(new QueuedTrack(
                        row.optInt("index", rowIndex),
                        title,
                        row.optString("artist", ""),
                        row.optString("album", ""),
                        row.optString("coverUrl", ""),
                        row.optString("songKey", ""),
                        Math.max(0L, row.optLong("duration", 0L))
                    ));
                }
            } catch (Exception error) {
                recordServiceLifecycle(
                    "browser-queue-error",
                    error.getClass().getSimpleName() + ": " + error.getMessage()
                );
            }
        }
        cachedQueue = Collections.unmodifiableList(parsed);
        cachedQueueJson = rawQueue;
        if (mediaSession != null) mediaSession.setQueue(buildSessionQueue());
        notifyChildrenChanged(BROWSER_ROOT_ID);
        notifyChildrenChanged(BROWSER_QUEUE_ID);
    }

    private List<MediaSession.QueueItem> buildSessionQueue() {
        List<MediaSession.QueueItem> items = new ArrayList<>();
        for (QueuedTrack track : cachedQueue) {
            items.add(new MediaSession.QueueItem(
                buildTrackDescription(track, BROWSER_QUEUE_ITEM_PREFIX + track.id),
                track.id
            ));
        }
        return items;
    }

    private MediaDescription buildTrackDescription(QueuedTrack track, String mediaId) {
        Bundle extras = new Bundle();
        extras.putString(MediaMetadata.METADATA_KEY_TITLE, track.title);
        extras.putString(MediaMetadata.METADATA_KEY_ARTIST, track.artist);
        extras.putString(MediaMetadata.METADATA_KEY_ALBUM, track.album);
        extras.putLong(MediaMetadata.METADATA_KEY_DURATION, track.durationMs);
        MediaDescription.Builder builder = new MediaDescription.Builder()
            .setMediaId(mediaId)
            .setTitle(track.title)
            .setSubtitle(track.artist)
            .setExtras(extras);
        if (track.coverUrl.startsWith("http://") || track.coverUrl.startsWith("https://")) {
            builder.setIconUri(Uri.parse(track.coverUrl));
        }
        return builder.build();
    }

    private MediaDescription buildCurrentDescription() {
        Bundle extras = new Bundle();
        extras.putString(MediaMetadata.METADATA_KEY_TITLE, cachedTitle);
        extras.putString(MediaMetadata.METADATA_KEY_ARTIST, cachedArtist);
        extras.putString(MediaMetadata.METADATA_KEY_ALBUM, cachedAlbum);
        extras.putLong(MediaMetadata.METADATA_KEY_DURATION, cachedDurationMs);
        MediaDescription.Builder builder = new MediaDescription.Builder()
            .setMediaId(BROWSER_CURRENT_ID)
            .setTitle(cachedTitle)
            .setSubtitle(cachedArtist)
            .setExtras(extras);
        if (cachedCoverUrl.startsWith("http://") || cachedCoverUrl.startsWith("https://")) {
            builder.setIconUri(Uri.parse(cachedCoverUrl));
        }
        return builder.build();
    }

    @Override
    public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        CarIntegration.note("browser-root");
        CarIntegration.noteBrowserClient(clientPackageName);
        CarMediaDiagnostics.record("browse", clientPackageName);
        return new BrowserRoot(BROWSER_ROOT_ID, null);
    }

    @Override
    public void onLoadChildren(
        String parentId,
        Result<List<MediaBrowser.MediaItem>> result
    ) {
        if (BROWSER_ROOT_ID.equals(parentId)) {
            List<MediaBrowser.MediaItem> children = new ArrayList<>();
            if (!cachedTitle.trim().isEmpty()) {
                children.add(new MediaBrowser.MediaItem(
                    buildCurrentDescription(),
                    MediaBrowser.MediaItem.FLAG_PLAYABLE
                ));
            }
            if (cachedTitle.trim().isEmpty() && Build.VERSION.SDK_INT >= 28
                && CarMediaCatalog.isTrusted(this, getCurrentBrowserInfo())) {
                children.add(new MediaBrowser.MediaItem(new MediaDescription.Builder()
                    .setMediaId(BROWSER_RESUME_ID)
                    .setTitle(getString(R.string.shortcut_resume))
                    .setSubtitle(getString(R.string.app_name))
                    .build(), MediaBrowser.MediaItem.FLAG_PLAYABLE));
            }
            Bundle queueExtras = new Bundle();
            queueExtras.putLong(
                MediaMetadata.METADATA_KEY_DURATION,
                cachedQueue.isEmpty() ? 0L : cachedDurationMs
            );
            children.add(new MediaBrowser.MediaItem(
                new MediaDescription.Builder()
                    .setMediaId(BROWSER_QUEUE_ID)
                    .setTitle("Play queue")
                    .setSubtitle(cachedQueue.size() + " tracks")
                    .setExtras(queueExtras)
                    .build(),
                MediaBrowser.MediaItem.FLAG_BROWSABLE
            ));
            if (Build.VERSION.SDK_INT >= 28 && CarMediaCatalog.isTrusted(this, getCurrentBrowserInfo())) {
                carMediaCatalog.appendFolders(children);
            }
            result.sendResult(children);
            return;
        }

        if (BROWSER_QUEUE_ID.equals(parentId)) {
            List<MediaBrowser.MediaItem> children = new ArrayList<>();
            for (QueuedTrack track : cachedQueue) {
                children.add(new MediaBrowser.MediaItem(
                    buildTrackDescription(track, BROWSER_QUEUE_ITEM_PREFIX + track.id),
                    MediaBrowser.MediaItem.FLAG_PLAYABLE
                ));
            }
            result.sendResult(children);
            return;
        }

        if (parentId.startsWith(CarMediaCatalog.PREFIX)
            && Build.VERSION.SDK_INT >= 28 && CarMediaCatalog.isTrusted(this, getCurrentBrowserInfo())) {
            result.sendResult(carMediaCatalog.children(parentId));
        } else {
            result.sendResult(Collections.emptyList());
        }
    }

    private void handlePlayFromMediaId(String mediaId) {
        if (mediaId == null) return;
        if (mediaId.startsWith(CarMediaCatalog.PREFIX)) {
            if (Build.VERSION.SDK_INT >= 28
                && CarMediaCatalog.isTrusted(this, mediaSession.getCurrentControllerInfo())) {
                long requestId = carMediaCatalog.offerSelection(mediaId);
                if (requestId != 0L) {
                    openTargetActivity("car");
                    Context context = getApplicationContext();
                    PendingIntent openPlayer = buildSessionActivityIntent();
                    mainHandler.postDelayed(() -> showCatalogOpenNotification(context, openPlayer, requestId), 4_000L);
                }
            }
            return;
        }
        if (BROWSER_RESUME_ID.equals(mediaId)) {
            if (Build.VERSION.SDK_INT >= 28
                && CarMediaCatalog.isTrusted(this, mediaSession.getCurrentControllerInfo())) {
                CarIntegration.note("browser-resume");
                if (ownsCarAudio()) emit("play");
                else FoliaNativePlugin.offerVoiceResumeRequest();
                openTargetActivity("car");
            }
            return;
        }
        if (BROWSER_CURRENT_ID.equals(mediaId)) {
            if (!resumeColdController("play")) {
                emit("play");
                openTargetActivity(cachedLaunchTarget);
            }
            return;
        }
        if (mediaId.startsWith(BROWSER_QUEUE_ITEM_PREFIX)) {
            try {
                long id = Long.parseLong(
                    mediaId.substring(BROWSER_QUEUE_ITEM_PREFIX.length())
                );
                handleQueueSelection(id);
            } catch (NumberFormatException ignored) {
                // Media IDs are app-owned; ignore malformed IDs from stale browser sessions.
            }
            return;
        }
        if (BROWSER_QUEUE_ID.equals(mediaId)) openTargetActivity(cachedLaunchTarget);
    }

    private static void showCatalogOpenNotification(Context context, PendingIntent openPlayer, long requestId) {
        if (!FoliaNativePlugin.hasPendingCarCatalogSelection(requestId)) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return;
        manager.notify(CATALOG_OPEN_NOTIFICATION_ID, new Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(context.getString(R.string.car_catalog_open))
            .setContentIntent(openPlayer)
            .setAutoCancel(true)
            .setTimeoutAfter(115_000L)
            .build());
    }

    static void dismissCatalogOpenNotification(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(CATALOG_OPEN_NOTIFICATION_ID);
    }

    private void handleQueueSelection(long id) {
        for (QueuedTrack track : cachedQueue) {
            if (track.id != id) continue;
            FoliaNativePlugin.cancelCarCatalogSelection();
            FoliaNativePlugin.offerQueuePlayRequest(track.sourceIndex, track.songKey);
            openTargetActivity(cachedLaunchTarget);
            return;
        }
    }

    private void emitSeek(long position) {
        if (position < 0L) return;
        if (ownsCarAudio()) {
            carAudio.seekTo(position);
            FoliaNativePlugin.emitCarAudioEvent("mediaAction", new JSObject().put("action", "carTransportIntent"));
        } else FoliaNativePlugin.emitMediaAction("seek", position);
    }

    private void openTargetActivity(String target) {
        Class<?> activityClass = activityClassForTarget(target);
        mainHandler.post(() -> {
            try {
                startActivity(new Intent(this, activityClass)
                    .addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    ));
            } catch (Exception error) {
                recordServiceLifecycle(
                    "browser-open-error",
                    error.getClass().getSimpleName() + ": " + error.getMessage()
                );
            }
        });
    }

    private void loadArtwork(String value, ArtworkCallback callback) {
        if (value == null || value.isEmpty()) return;
        if (value.equals(appliedArtworkUrl)) return;
        Bitmap cached = artworkCache.get(value);
        if (cached != null) {
            mainHandler.post(() -> {
                if (value.equals(currentArtworkUrl)) {
                    appliedArtworkUrl = value;
                    appliedArtworkBitmap = cached;
                    FoliaNativePlugin.notePlaybackArtwork(
                        value,
                        "loaded",
                        "cached " + cached.getWidth() + "x" + cached.getHeight()
                    );
                }
                callback.onLoaded(cached);
            });
            return;
        }
        if (!(value.startsWith("http://") || value.startsWith("https://"))) {
            FoliaNativePlugin.notePlaybackArtwork(value, "error", "unsupported-cover-url");
            return;
        }
        artworkExecutor.execute(() -> {
            Bitmap bitmap = null;
            String failure = "";
            try (Response response = artworkClient.newCall(new Request.Builder()
                .url(value)
                .header("User-Agent", "Mozilla/5.0 (Linux; Android 13; Mobile)")
                .build()).execute()) {
                ResponseBody body = response.body();
                if (response.isSuccessful() && body != null) {
                    try (InputStream input = body.byteStream()) {
                        bitmap = BitmapFactory.decodeStream(input);
                    }
                    if (bitmap == null) failure = "decode-failed";
                } else {
                    failure = "http-" + response.code();
                }
            } catch (Exception error) {
                failure = error.getClass().getSimpleName();
            }
            if (bitmap != null) artworkCache.put(value, bitmap);
            Bitmap resolved = bitmap;
            if (resolved != null) {
                mainHandler.post(() -> {
                    if (value.equals(currentArtworkUrl)) {
                        appliedArtworkUrl = value;
                        appliedArtworkBitmap = resolved;
                        FoliaNativePlugin.notePlaybackArtwork(
                            value,
                            "loaded",
                            resolved.getWidth() + "x" + resolved.getHeight()
                        );
                    }
                    callback.onLoaded(resolved);
                });
            } else {
                FoliaNativePlugin.notePlaybackArtwork(value, "error", failure.isEmpty() ? "unknown" : failure);
            }
        });
    }

    private interface ArtworkCallback {
        void onLoaded(Bitmap bitmap);
    }

    /**
     * Keeps the remote-audio proxy alive in the background.
     *
     * A foreground service keeps the process visible, but it does not stop Doze from throttling
     * the CPU or the Wi-Fi radio. Playback pulls the stream through LocalAudioServer, so losing
     * either one shows up as intermittent audio while the screen is off.
     */
    private void updatePlaybackLocks(boolean playing) {
        try {
            if (playing) {
                if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
                if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
            } else {
                if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
                if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            }
            powerDiagnostic = "wake=" + (wakeLock != null && wakeLock.isHeld() ? "held" : "released")
                + " wifi=" + (wifiLock != null && wifiLock.isHeld() ? "held" : "released")
                + " error=none";
        } catch (Exception error) {
            powerDiagnostic = "wake=" + (wakeLock != null && wakeLock.isHeld() ? "held" : "released")
                + " wifi=" + (wifiLock != null && wifiLock.isHeld() ? "held" : "released")
                + " error=" + error.getClass().getSimpleName();
        }
    }

    static String getPowerDiagnostic() {
        return powerDiagnostic;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Folia playback",
                NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    static FoliaPlaybackService foregroundInstance() {
        return foregroundInstance;
    }

    static boolean isRestoring() {
        return pendingRestore != null;
    }

    // Only the framework's null sticky restart may consume the checkpoint. A newer UI request wins.
    private void restoreAfterProcessLoss(int startId) {
        pendingRestore = this;
        checkpoint.consume(track -> {
            if (pendingRestore != this) return;
            pendingRestore = null;
            AudioManager audio = getSystemService(AudioManager.class);
            if (track == null || audio == null || audio.isMusicActive() || audio.getMode() != AudioManager.MODE_NORMAL) {
                stopSelf(startId);
                return;
            }
            JSONObject saved = track.data;
            playWithoutPage(track.uri, saved, CarBackgroundQueue.decode(saved.optString("queue"), saved.optString("key")));
            CarIntegration.note("playback-restored");
        });
    }

    private void checkpointCarAudio() {
        if (!playedCurrentSource || !ownsCarAudio() || !needsPlaybackLocks() || !wantsPlayback()) {
            checkpoint.clear();
            return;
        }
        checkpoint.save(recoverySource, cachedSongKey, cachedTitle, cachedArtist, cachedAlbum,
            carAudio.player().getCurrentPosition(), cachedDurationMs, backgroundQueue == null ? "" : backgroundQueue.encode());
    }

    void setBackgroundQueue(JSONArray rows, int index, boolean repeat, boolean wrap) {
        CarBackgroundQueue updated = CarBackgroundQueue.fromBridge(LocalAudioServer.forCar(this), rows, index,
            repeat, wrap, cachedSongKey, recoverySource);
        if (updated != null) updated.retainPrepared(backgroundQueue);
        backgroundQueue = updated;
        checkpointCarAudio();
    }

    // A track can end while the closing renderer is still registered but no longer taking events.
    static void carPageClosed() {
        FoliaPlaybackService service = foregroundInstance;
        if (service != null && service.ownsCarAudio()) service.scheduleDetachedAdvance();
    }

    private void scheduleDetachedAdvance() {
        String endedRequest = carAudioRequest;
        mainHandler.post(() -> {
            Player player = carAudioPlayer(endedRequest);
            if (player != null && player.getPlaybackState() == Player.STATE_ENDED
                && player.getPlayWhenReady()) advanceWithoutPage(1, true);
        });
    }

    private void playWithoutPage(Uri uri, JSONObject row, CarBackgroundQueue queue) {
        String key = row.optString("key");
        long position = row.optLong("position");
        Intent metadata = new Intent().putExtra("launchTarget", "car").putExtra("songKey", key)
            .putExtra("title", row.optString("title")).putExtra("artist", row.optString("artist"))
            .putExtra("album", row.optString("album")).putExtra("position", position)
            .putExtra("duration", row.optLong("duration"));
        applyPlaybackUpdate(metadata, 0);
        loadCarAudio(uri, key, UUID.randomUUID().toString(), position, true);
        backgroundQueue = queue;
    }

    private boolean advanceWithoutPage(int direction, boolean ended) {
        if (backgroundQueue == null || FoliaNativePlugin.hasCarPage() || !ownsCarAudio()) return false;
        CarBackgroundQueue next = backgroundQueue.step(direction, ended);
        if (next == null) return false;
        JSONObject row = next.current();
        try {
            Uri uri = LocalAudioServer.forCar(this).reopenSource(row.optString("source"));
            playWithoutPage(uri, row, next);
            return true;
        } catch (java.io.IOException unavailable) {
            return false;
        }
    }

    /** Accepts car playback ownership even when load arrives before the metadata state push. */
    boolean loadCarAudio(Uri uri, String songKey, String request, long position, boolean play) {
        if (songKey == null || songKey.isEmpty()) {
            return false;
        }
        cachedLaunchTarget = "car";
        cachedSongKey = songKey;
        hasCurrentTrack = true;
        if (carAudio == null) {
            carAudio = new CarAudioEngine(this, new Player.Listener() {
                @Override public void onPlaybackStateChanged(int playbackState) {
                    if (playbackState == Player.STATE_ENDED && ownsCarAudio()) {
                        FoliaNativePlugin.emitCarAudioEvent("carAudioEnded", new JSObject().put("request", carAudioRequest));
                        scheduleDetachedAdvance();
                    }
                }

                @Override public void onPlayWhenReadyChanged(boolean ready, int reason) {
                    if (!ready) checkpoint.clear();
                    if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS) {
                        CarIntegration.note("focus-loss");
                        CarMediaDiagnostics.record("focusLoss", null);
                    }
                }

                @Override public void onPlaybackSuppressionReasonChanged(int reason) {
                    CarIntegration.note("suppression:" + reason);
                    CarMediaDiagnostics.record(reason == 0 ? "unsuppressed" : "suppressed", null);
                }

                @Override public void onEvents(Player player, Player.Events events) {
                    if (!ownsCarAudio()) return;
                    readCarAudioState();
                    if (cachedPlaying) playedCurrentSource = true;
                    // Leave time for renderer recreation or the queue's end-of-track callback.
                    mainHandler.removeCallbacks(stopDetachedPlayer);
                    if (!wantsPlayback() && !FoliaNativePlugin.hasMediaListener()) {
                        mainHandler.postDelayed(stopDetachedPlayer, 30_000L);
                    }
                    if (events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED,
                        Player.EVENT_PLAYBACK_SUPPRESSION_REASON_CHANGED,
                        Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_PLAYER_ERROR)) checkpointCarAudio();
                    applyCachedMetadata();
                    updatePlaybackLocks(needsPlaybackLocks());
                    syncWidgetPlayback(null);
                }
            });
        }
        checkpoint.clear();
        backgroundQueue = null;
        playedCurrentSource = false;
        recoverySource = LocalAudioServer.forCar(this).recoverySource(uri);
        carAudioRequest = request;
        carAudio.load(uri, songKey, position, play);
        // onEvents runs on the next main-loop turn. Protect the initial buffer immediately.
        readCarAudioState();
        updatePlaybackLocks(needsPlaybackLocks());
        return true;
    }

    boolean ownsCarAudio() {
        if (carAudio == null || !"car".equals(cachedLaunchTarget)) return false;
        androidx.media3.common.MediaItem item = carAudio.player().getCurrentMediaItem();
        return item != null && item.mediaId.equals(cachedSongKey);
    }

    private boolean wantsPlayback() {
        if (!ownsCarAudio()) return cachedPlaying;
        Player player = carAudio.player();
        int state = player.getPlaybackState();
        return player.getPlayWhenReady() && state != Player.STATE_ENDED && state != Player.STATE_IDLE;
    }

    private void readCarAudioState() {
        Player player = carAudio.player();
        cachedPlaying = player.isPlaying();
        lastPlaying = cachedPlaying;
        cachedPositionMs = player.getCurrentPosition();
        if (player.getDuration() >= 0L) cachedDurationMs = player.getDuration();
    }

    Player carAudioPlayer(String request) {
        return ownsCarAudio() && carAudioRequest.equals(request) ? carAudio.player() : null;
    }

    String readCarSpectrumSamples() {
        return carAudio.readSpectrumSamples();
    }

    private boolean needsPlaybackLocks() {
        // Buffering still needs the loopback server and network. A focus interruption does not.
        return cachedPlaying || (ownsCarAudio() && wantsPlayback()
            && carAudio.player().getPlaybackState() == Player.STATE_BUFFERING
            && carAudio.player().getPlaybackSuppressionReason() == Player.PLAYBACK_SUPPRESSION_REASON_NONE);
    }

    // Expose only the live controller identity and clock. Signed URLs stay in the service.
    JSObject currentCarAudio() {
        if (!ownsCarAudio() || carAudio.player().getPlayerError() != null) {
            return new JSObject().put("accepted", false);
        }
        Player player = carAudio.player();
        return new JSObject().put("accepted", true)
            .put("request", carAudioRequest)
            .put("songKey", cachedSongKey)
            .put("title", cachedTitle)
            .put("artist", cachedArtist)
            .put("album", cachedAlbum)
            .put("duration", Math.max(0L, player.getDuration()) / 1000.0)
            .put("position", player.getCurrentPosition() / 1000.0)
            .put("playWhenReady", player.getPlayWhenReady());
    }

    void stopCarAudio(String request) {
        if (!carAudioRequest.equals(request) || carAudio == null) return;
        readCarAudioState();
        releaseCarAudio();
        cachedPlaying = false;
        lastPlaying = false;
        applyCachedMetadata();
        updatePlaybackLocks(false);
        syncWidgetPlayback(null);
    }

    private void releaseCarAudio() {
        if (carAudio == null) return;
        mainHandler.removeCallbacks(stopDetachedPlayer);
        checkpoint.clear();
        backgroundQueue = null;
        recoverySource = null;
        CarAudioEngine released = carAudio;
        carAudio = null;
        carAudioRequest = "";
        released.release();
    }

    static boolean dispatchCarAudioAction(String action) {
        FoliaPlaybackService service = foregroundInstance;
        CarIntegration.cancelResumeOnStop(service, action);
        FoliaNativePlugin.cancelCarCatalogSelection();
        return service != null && service.handleExternalCarAudioAction(action);
    }

    private boolean handleExternalCarAudioAction(String action) {
        if (!handleCarAudioAction(action)) return false;
        String intent = carAudio.player().getPlayWhenReady() ? "carTransportPlay" : "carTransportPause";
        FoliaNativePlugin.emitCarAudioEvent("mediaAction", new JSObject().put("action", intent));
        return true;
    }

    boolean handleCarAudioAction(String action) {
        if (!ownsCarAudio()) return false;
        switch (action) {
            case "play": carAudio.play(); return true;
            case "next": return advanceWithoutPage(1, false);
            case "previous": return advanceWithoutPage(-1, false);
            case "pause":
            case "stop": carAudio.pause(); return true;
            case "toggle":
                if (carAudio.player().getPlayWhenReady()) carAudio.pause();
                else carAudio.play();
                return true;
            default: return false;
        }
    }

    private boolean resumeColdController(String action) {
        // A browser may bind before the WebView exists. Queue one resume for trusted controllers.
        if (("play".equals(action) || "toggle".equals(action)) && !ownsCarAudio()
            && !FoliaNativePlugin.hasMediaListener() && Build.VERSION.SDK_INT >= 28
            && CarMediaCatalog.isTrusted(this, mediaSession.getCurrentControllerInfo())) {
            FoliaNativePlugin.offerVoiceResumeRequest();
            openTargetActivity("car");
            return true;
        }
        return false;
    }

    private void emit(String action) {
        CarIntegration.note("session:" + action);
        if (pendingRestore == this && ("stop".equals(action) || "pause".equals(action))) {
            pendingRestore = null;
            checkpoint.clear();
            stopSelf();
            return;
        }
        CarIntegration.cancelResumeOnStop(this, action);
        if (resumeColdController(action)) return;
        FoliaNativePlugin.cancelCarCatalogSelection();
        if (!handleExternalCarAudioAction(action)) FoliaNativePlugin.emitMediaAction(action);
    }

    private void recordServiceLifecycle(String type, String message) {
        CrashDiagnostics.recordText(
            getApplicationContext(),
            "service-lifecycle",
            "service",
            type,
            message,
            "FoliaPlaybackService"
        );
    }

    /**
     * 只在播放状态或曲目真的变了、或距上次记录已满 {@link #SERVICE_START_RECORD_INTERVAL_MS}
     * 时记一条 `service-start`。推送本身仍然每次都处理，只是不再每次都写诊断。
     */
    private void recordServiceStartIfNoteworthy() {
        long now = SystemClock.elapsedRealtime();
        boolean stateChanged = cachedPlaying != lastServiceStartPlaying
            || !cachedSongKey.equals(lastServiceStartSongKey);
        if (!stateChanged && now - lastServiceStartRecordAt < SERVICE_START_RECORD_INTERVAL_MS) {
            return;
        }
        lastServiceStartRecordAt = now;
        lastServiceStartPlaying = cachedPlaying;
        lastServiceStartSongKey = cachedSongKey;
        recordServiceLifecycle("service-start", "playing=" + cachedPlaying);
    }

    private void recordServiceHeartbeat() {
        try {
            JSONObject payload = new JSONObject();
            payload.put("at", System.currentTimeMillis());
            payload.put("playing", lastPlaying);
            payload.put("wakeLock", wakeLock != null && wakeLock.isHeld() ? "held" : "released");
            payload.put("wifiLock", wifiLock != null && wifiLock.isHeld() ? "held" : "released");
            payload.put("foreground", true);
            CrashDiagnostics.recordServiceHeartbeat(getApplicationContext(), payload.toString());
        } catch (Exception ignored) {
            // A missed heartbeat is harmless; the next one is 10 seconds away.
        }
    }

    private void syncWidgetPlayback(String widgetLyricLines) {
        if (cachedTitle.trim().isEmpty()) return;
        FoliaWidgetStore.savePlayback(
            this,
            cachedTitle,
            cachedArtist,
            cachedAlbum,
            cachedSongKey,
            currentArtworkUrl,
            cachedPlaying,
            cachedPositionMs,
            cachedDurationMs,
            cachedLaunchTarget
        );
        if (widgetLyricLines != null && !cachedSongKey.isEmpty()) {
            FoliaWidgetStore.saveLyrics(this, cachedSongKey, widgetLyricLines);
        }
        if (retainedArtworkAvailableForWidget()) {
            FoliaWidgetStore.saveCoverAsync(this, currentArtworkUrl, appliedArtworkBitmap);
        }
        scheduleWidgetRefresh();
        if (FoliaMusicWidgetProvider.hasPlacedWidgets(this)) {
            FoliaWidgetStore.refreshAllWidgetsIfChanged(this);
        }
    }

    private boolean retainedArtworkAvailableForWidget() {
        return !currentArtworkUrl.isEmpty()
            && currentArtworkUrl.equals(appliedArtworkUrl)
            && appliedArtworkBitmap != null;
    }

    private void scheduleWidgetRefresh() {
        scheduleCarCheck();
        mainHandler.removeCallbacks(widgetRefreshRunnable);
        if (cachedPlaying) {
            mainHandler.postDelayed(widgetRefreshRunnable, WIDGET_REFRESH_INTERVAL_MS);
        }
    }

    @Override
    public void onDestroy() {
        if (pendingRestore == this) pendingRestore = null;
        checkpoint.clear();
        carMediaCatalog.stopObserving(catalogChanged);
        recordServiceLifecycle("service-destroy", "Foreground playback service destroyed");
        if (foregroundInstance == this) foregroundInstance = null;
        releaseCarAudio();
        running = false;
        mainHandler.removeCallbacks(carCheck);
        if (presentation != null) presentation.close();
        hasCurrentTrack = false;
        cachedLiked = false;
        cachedCanLike = false;
        mainHandler.removeCallbacks(serviceHeartbeatRunnable);
        mainHandler.removeCallbacks(widgetRefreshRunnable);
        FoliaWidgetStore.setPausedFromService(this, true);
        FoliaWidgetStore.refreshAllWidgetsIfChanged(this);
        updatePlaybackLocks(false);
        artworkExecutor.shutdownNow();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }

}
