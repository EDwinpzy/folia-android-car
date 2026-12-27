package top.izuna.foliamajor;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import java.util.ArrayList;
import java.util.Locale;

/** Isolates the launcher's CLEAR_TASK flag from the player and delegates speech to the system. */
public final class CarShortcutActivity extends ComponentActivity {
    private final ActivityResultLauncher<Intent> recognizer = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(),
        result -> {
            Intent data = result.getData();
            if (result.getResultCode() == RESULT_OK && data != null) {
                ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (matches != null && !matches.isEmpty()) {
                    String phrase = VoicePlayIntents.normalize(matches.get(0));
                    if (phrase != null) handleSpeech(phrase);
                }
            }
            finish();
        }
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (RecognizerIntent.ACTION_RECOGNIZE_SPEECH.equals(getIntent().getAction())) {
            // The activity result registry restores a pending prompt after configuration changes.
            if (savedInstanceState != null) return;
            try {
                recognizer.launch(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_PROMPT, getString(R.string.voice_music_prompt))
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1));
                return;
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                Toast.makeText(this, R.string.voice_music_unavailable, Toast.LENGTH_SHORT).show();
            }
        } else {
            VoicePlayIntents.Request request = VoicePlayIntents.readRequest(getIntent());
            if (request != null) openPlayer(request);
        }
        finish();
    }

    /** Only speech from this user-initiated prompt can trigger transport shortcuts. */
    private void handleSpeech(String phrase) {
        String command = phrase.replaceFirst("[。！？.!?]+$", "").trim();
        switch (command.toLowerCase(Locale.ROOT)) {
            case "暂停":
            case "暂停播放":
            case "pause":
                if (FoliaPlaybackService.isRunning()) FoliaNativePlugin.dispatchWidgetMediaAction(this, "pause");
                return;
            case "上一首":
            case "previous":
                FoliaNativePlugin.dispatchWidgetMediaAction(this, "previous");
                return;
            case "下一首":
            case "next":
                FoliaNativePlugin.dispatchWidgetMediaAction(this, "next");
                return;
            default:
                String query = command.replaceFirst("(?i)^(?:请播放|播放|我想听|play\\s+)", "").trim();
                if (!command.isEmpty()) openPlayer(VoicePlayIntents.readSpeech(query));
        }
    }

    private void openPlayer(VoicePlayIntents.Request request) {
        request.offer();
        startActivity(new Intent(this, CarActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }
}
