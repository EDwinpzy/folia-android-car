package top.izuna.foliamajor;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class PlaybackActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent != null && intent.getAction() != null) {
            String action = intent.getAction();
            if (!FoliaPlaybackService.dispatchCarAudioAction(action)) {
                FoliaNativePlugin.emitMediaAction(action);
            }
        }
    }
}
