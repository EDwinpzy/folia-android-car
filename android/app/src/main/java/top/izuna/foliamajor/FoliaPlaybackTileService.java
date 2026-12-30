package top.izuna.foliamajor;

import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** Quick Settings transport control, backed by the playback service's existing widget state. */
public final class FoliaPlaybackTileService extends TileService {
    private final SharedPreferences.OnSharedPreferenceChangeListener playbackListener = (prefs, key) -> {
        if (key == null || FoliaWidgetStore.KEY_PLAYING.equals(key)) refreshTile();
    };

    @Override
    public void onStartListening() {
        super.onStartListening();
        FoliaWidgetStore.prefs(this).registerOnSharedPreferenceChangeListener(playbackListener);
        refreshTile();
    }

    @Override
    public void onStopListening() {
        FoliaWidgetStore.prefs(this).unregisterOnSharedPreferenceChangeListener(playbackListener);
        super.onStopListening();
    }

    private boolean isPlaying() {
        return FoliaPlaybackService.isRunning()
            && FoliaWidgetStore.prefs(this).getBoolean(FoliaWidgetStore.KEY_PLAYING, false);
    }

    private void refreshTile() {
        Tile tile = getQsTile();
        if (tile == null) return;
        boolean playing = isPlaying();
        String action = getString(playing ? R.string.widget_action_pause : R.string.widget_action_play);
        tile.setState(playing ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        tile.setIcon(Icon.createWithResource(this, playing ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play));
        tile.setLabel(getString(R.string.widget_music_name));
        tile.setContentDescription(getString(R.string.tile_music_action, action));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) tile.setSubtitle(action);
        tile.updateTile();
    }

    @Override
    public void onClick() {
        super.onClick();
        if (FoliaPlaybackService.hasCurrentTrack()) {
            if (!FoliaPlaybackService.dispatchCarAudioAction("toggle")) {
                FoliaNativePlugin.dispatchWidgetMediaAction(this, isPlaying() ? "pause" : "play");
            }
        } else if (isLocked()) {
            unlockAndRun(this::launchPlayback);
        } else {
            launchPlayback();
        }
    }

    /** Use the system tile launch path on cold start instead of starting a background activity. */
    @SuppressWarnings("deprecation")
    private void launchPlayback() {
        Intent launch = new Intent(this, CarActivity.class)
            .setAction(VoicePlayIntents.ACTION_VOICE_COMMAND_V1)
            .putExtra(VoicePlayIntents.EXTRA_OPERATION, VoicePlayIntents.OPERATION_PLAY_ENTRY)
            .putExtra(VoicePlayIntents.EXTRA_ENTRY, "music.resume")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(PendingIntent.getActivity(
                this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            ));
        } else {
            startActivityAndCollapse(launch);
        }
    }
}
