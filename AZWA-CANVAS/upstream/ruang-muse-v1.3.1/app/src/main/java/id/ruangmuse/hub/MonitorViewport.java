package id.ruangmuse.hub;

/** Physical size for a page before it is scaled into a monitor panel. */
final class MonitorViewport {
    final int width;
    final int height;
    final float scale;

    private MonitorViewport(int width, int height, float scale) {
        this.width = width;
        this.height = height;
        this.scale = scale;
    }

    static MonitorViewport fit(int width, int height, float density) {
        if (width <= 0 || height <= 0) return new MonitorViewport(0, 0, 1f);

        // Give narrow panels a phone-sized layout. Limit extra width when the
        // keyboard or a landscape split makes a panel unusually short.
        int phoneWidth = Math.round(360 * density);
        int maxWidth = Math.round(560 * density);
        int targetHeight = Math.round(420 * density);
        double forHeight = (double) width * targetHeight / height;
        int pageWidth = Math.max(width, Math.max(phoneWidth, (int)Math.min(maxWidth, forHeight)));
        float scale = (float)width / pageWidth;
        int pageHeight = (int)Math.ceil((double)height * pageWidth / width);
        return new MonitorViewport(pageWidth, pageHeight, scale);
    }
}
