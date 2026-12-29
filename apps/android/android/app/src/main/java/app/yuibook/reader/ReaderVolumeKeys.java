package app.yuibook.reader;

/** Decide on the first down. Repeats and release belong to the same action. */
final class ReaderVolumeKeys {
    static final int SYSTEM = 2;
    private final boolean[] held = new boolean[2];

    private int direction;
    private long started;
    private long due;
    private long ticket;

    // One outstanding turn at most. A release invalidates any late acknowledgement.
    long start(int delta, long now) {
        direction = delta;
        started = now;
        due = now + 350;
        return ++ticket;
    }

    void stop() {
        direction = 0;
        ticket++;
    }

    int direction() { return direction; }

    long acknowledge(long id, long now) {
        if (direction == 0 || id != ticket) return -1;
        ticket++;
        return Math.max(0, due - now);
    }

    long advance(long now) {
        long elapsed = now - started;
        due = now + (elapsed < 1000 ? 200 : elapsed < 2000 ? 100 : 67);
        return ++ticket;
    }

    int down(boolean minus, boolean repeat, boolean enabled) {
        int i = minus ? 1 : 0;
        if (repeat) return held[i] ? 0 : SYSTEM;
        held[i] = enabled;
        return enabled ? (minus ? 1 : -1) : SYSTEM;
    }

    boolean up(boolean minus) {
        int i = minus ? 1 : 0;
        boolean consumed = held[i];
        if (direction == (minus ? 1 : -1)) stop();
        held[i] = false;
        return consumed;
    }
}
