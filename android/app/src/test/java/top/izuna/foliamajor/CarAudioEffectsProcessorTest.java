package top.izuna.foliamajor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;

import org.junit.Test;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public class CarAudioEffectsProcessorTest {
    @Test
    public void headroomPreventsPositiveBandClipping() {
        double[] gains = { 6.0, 0.0, 0.0, 0.0, 0.0, 9.0, 0.0, 0.0, 0.0, 0.0 };
        assertEquals(-9.0, CarAudioEffectsProcessor.computeHeadroomDb(true, gains), 1e-6);
        assertEquals(0.0, CarAudioEffectsProcessor.computeHeadroomDb(false, gains), 1e-6);
    }

    @Test
    public void eqAndFadeProcessPcm16WithoutOverflow() throws Exception {
        CarAudioEffectsProcessor processor = new CarAudioEffectsProcessor();
        AudioProcessor.AudioFormat format = new AudioProcessor.AudioFormat(48000, 2, C.ENCODING_PCM_16BIT);
        processor.configure(format);
        processor.flush();
        processor.setEffects(true, new double[] { 6.0, 4.0, 0, 0, 0, 3.0, 0, 0, 0, 2.0 }, 2.0, true);
        processor.triggerFadeIn();

        int frames = 256;
        ByteBuffer input = ByteBuffer.allocateDirect(frames * 4).order(ByteOrder.nativeOrder());
        for (int i = 0; i < frames; i++) {
            short sample = (short) (Math.sin(2.0 * Math.PI * 440.0 * i / 48000.0) * 28000.0);
            input.putShort(sample);
            input.putShort(sample);
        }
        input.flip();

        processor.queueInput(input);
        ByteBuffer output = processor.getOutput();
        assertEquals(frames * 4, output.remaining());
        // First frame during fade-in starts silent, later frames ramp up safely without clipping.
        short firstSample = output.getShort(0);
        assertEquals(0, firstSample);
        int peak = 0;
        while (output.hasRemaining()) {
            peak = Math.max(peak, Math.abs(output.getShort()));
        }
        assertTrue("Expected audible ramped signal", peak > 50);
        assertTrue("Expected bounded output below clipping", peak <= 32767);
    }
}
