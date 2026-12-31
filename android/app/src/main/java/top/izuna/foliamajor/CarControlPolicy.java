package top.izuna.foliamajor;

// Keep independent button presses distinct even if the driver taps rapidly.
final class CarControlPolicy {
    private final java.util.ArrayDeque<String> recent = new java.util.ArrayDeque<>();
    private long nextCheck;

    boolean accept(int device, int key, long downTime) {
        String press = device + ":" + key + ":" + downTime;
        if (recent.contains(press)) return false;
        if (recent.size() == 16) recent.removeFirst();
        recent.addLast(press);
        return true;
    }

    boolean checkDue(long now, boolean playing) {
        if (!playing) {
            nextCheck = 0;
            return false;
        }
        if (now < nextCheck) return false;
        nextCheck = now + 15_000L;
        return true;
    }

    static boolean resume(boolean enabled, int previous, int current, boolean ordinaryLaunch) {
        return enabled && previous >= 0 && current > previous && ordinaryLaunch;
    }

    static boolean bootBroadcastAllowed(boolean enabled, int lastBroadcastBoot, int currentBoot) {
        if (!enabled) return false;
        return currentBoot < 0 || lastBroadcastBoot != currentBoot;
    }
}
