package app.yuibook.reader;

/** Decide on the first down. Repeats and release belong to the same action. */
final class ReaderVolumeKeys {
    static final int SYSTEM = 2;
    private final boolean[] held = new boolean[2];

    int down(boolean minus, boolean repeat, boolean enabled) {
        int i = minus ? 1 : 0;
        if (repeat) return held[i] ? 0 : SYSTEM;
        held[i] = enabled;
        return enabled ? (minus ? 1 : -1) : SYSTEM;
    }

    boolean up(boolean minus) {
        int i = minus ? 1 : 0;
        boolean consumed = held[i];
        held[i] = false;
        return consumed;
    }
}
