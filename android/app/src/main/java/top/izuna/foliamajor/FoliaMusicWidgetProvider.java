package top.izuna.foliamajor;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.content.SharedPreferences;
import android.os.Bundle;
import java.util.UUID;
import android.widget.RemoteViews;

/**
 * Home-screen music widget for car launchers and phone launchers.
 *
 * Renders the snapshot persisted by FoliaPlaybackService and routes transport buttons through
 * the same media action bridge as the notification and hardware media keys.
 */
public class FoliaMusicWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_PLAY_PAUSE = "top.izuna.foliamajor.widget.PLAY_PAUSE";
    public static final String ACTION_NEXT = "top.izuna.foliamajor.widget.NEXT";
    public static final String ACTION_PREVIOUS = "top.izuna.foliamajor.widget.PREVIOUS";
    public static final String ACTION_OPEN_PLAYER = "top.izuna.foliamajor.action.OPEN_PLAYER_FROM_WIDGET";
    public static final String EXTRA_OPEN_PLAYER = "folia_open_player";
    private static final String EXTRA_WIDGET_TOKEN = "folia_widget_token";
    private static final String TOKEN_PREFS_NAME = "folia_widget_security";
    private static final String KEY_WIDGET_TOKEN = "token";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            renderWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        renderWidget(context, appWidgetManager, appWidgetId);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!ACTION_PLAY_PAUSE.equals(action) && !ACTION_NEXT.equals(action) && !ACTION_PREVIOUS.equals(action)) {
            return;
        }
        // The provider must be exported so launchers can bind it; require our unguessable token on
        // custom transport broadcasts so other apps cannot spoof play/next/previous.
        String expectedToken = widgetToken(context);
        String providedToken = intent.getStringExtra(EXTRA_WIDGET_TOKEN);
        if (!expectedToken.equals(providedToken)) return;
        if (ACTION_PLAY_PAUSE.equals(action)) {
            FoliaWidgetStore.Snapshot snapshot = FoliaWidgetStore.readSnapshot(context);
            String nextAction = snapshot.playing ? "pause" : "play";
            FoliaWidgetStore.setOptimisticPlaying(context, !snapshot.playing);
            FoliaWidgetStore.refreshAllWidgetsIfChanged(context);
            FoliaNativePlugin.dispatchWidgetMediaAction(context, nextAction);
            return;
        }
        FoliaNativePlugin.dispatchWidgetMediaAction(context, ACTION_NEXT.equals(action) ? "next" : "previous");
    }

    static boolean hasPlacedWidgets(Context context) {
        if (context == null) return false;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, FoliaMusicWidgetProvider.class));
        return ids != null && ids.length > 0;
    }

    static void refreshAllWidgets(Context context) {
        if (context == null) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, FoliaMusicWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) {
            renderWidget(context, manager, id);
        }
    }

    private static void renderWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        FoliaWidgetStore.Snapshot snapshot = FoliaWidgetStore.readSnapshot(context);
        Bundle options = manager.getAppWidgetOptions(appWidgetId);
        int minWidth = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 320) : 320;
        int minHeight = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 140) : 140;
        boolean compact = minWidth < 260 || minHeight < 115;

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            compact ? R.layout.widget_music_compact : R.layout.widget_music
        );
        boolean hasSong = !snapshot.title.isEmpty();
        String title = hasSong ? snapshot.title : context.getString(R.string.widget_music_empty_title);
        String artist = hasSong
            ? (snapshot.artist.isEmpty() ? context.getString(R.string.widget_music_default_artist) : snapshot.artist)
            : context.getString(R.string.widget_music_empty_hint);
        String lyric = snapshot.lyricLine.isEmpty()
            ? context.getString(R.string.widget_music_lyric_placeholder)
            : snapshot.lyricLine;

        views.setTextViewText(R.id.widget_title, title);
        views.setTextViewText(R.id.widget_artist, artist);
        if (!compact) {
            views.setTextViewText(R.id.widget_lyric, lyric);
            int progress = snapshot.durationMs > 0L
                ? (int) Math.min(1000L, Math.max(0L, snapshot.positionMs * 1000L / snapshot.durationMs))
                : 0;
            views.setProgressBar(R.id.widget_progress, 1000, progress, false);
        }

        views.setImageViewResource(
            R.id.widget_play_pause,
            snapshot.playing ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play
        );
        views.setContentDescription(
            R.id.widget_play_pause,
            context.getString(snapshot.playing ? R.string.widget_action_pause : R.string.widget_action_play)
        );

        Bitmap cover = snapshot.coverFile != null
            ? BitmapFactory.decodeFile(snapshot.coverFile.getAbsolutePath())
            : null;
        if (cover != null) {
            views.setImageViewBitmap(R.id.widget_cover, cover);
        } else {
            views.setImageViewResource(R.id.widget_cover, R.drawable.ic_widget_cover_placeholder);
        }

        PendingIntent openPlayer = buildOpenPlayerIntent(context, appWidgetId, snapshot.launchTarget);
        views.setOnClickPendingIntent(R.id.widget_root, openPlayer);
        views.setOnClickPendingIntent(R.id.widget_cover, openPlayer);
        views.setOnClickPendingIntent(R.id.widget_play_pause, buildActionIntent(context, ACTION_PLAY_PAUSE, 11));
        views.setOnClickPendingIntent(R.id.widget_previous, buildActionIntent(context, ACTION_PREVIOUS, 12));
        views.setOnClickPendingIntent(R.id.widget_next, buildActionIntent(context, ACTION_NEXT, 13));

        manager.updateAppWidget(appWidgetId, views);
    }

    private static PendingIntent buildActionIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, FoliaMusicWidgetProvider.class)
            .setAction(action)
            .setPackage(context.getPackageName())
            .putExtra(EXTRA_WIDGET_TOKEN, widgetToken(context));
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static String widgetToken(Context context) {
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(TOKEN_PREFS_NAME, Context.MODE_PRIVATE);
        String token = prefs.getString(KEY_WIDGET_TOKEN, "");
        if (token == null || token.isEmpty()) {
            token = UUID.randomUUID().toString();
            prefs.edit().putString(KEY_WIDGET_TOKEN, token).apply();
        }
        return token;
    }

    private static PendingIntent buildOpenPlayerIntent(Context context, int appWidgetId, String launchTarget) {
        String resolvedTarget = FoliaWidgetStore.resolveConcreteLaunchTarget(context, launchTarget);
        Class<?> targetClass = "car".equals(resolvedTarget)
            ? CarActivity.class
            : "tv".equals(resolvedTarget) ? TvActivity.class : MainActivity.class;
        Intent intent = new Intent(context, targetClass)
            .setAction(ACTION_OPEN_PLAYER)
            .putExtra(EXTRA_OPEN_PLAYER, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            200 + appWidgetId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
