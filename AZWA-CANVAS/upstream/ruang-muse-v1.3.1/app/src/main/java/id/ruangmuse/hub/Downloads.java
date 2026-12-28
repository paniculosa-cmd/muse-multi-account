package id.ruangmuse.hub;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.SSLException;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * Handles in-app downloads for session WebViews:
 * - Per-session cancel cooldown and dialog rate limiting
 * - Confirmation dialog showing UTF-8-safe sanitized filename, origin host, and executable warning
 * - http/https via manual HttpURLConnection with strict redirect/cookie policy
 *   (Cookie only on exact same-origin HTTPS; never over HTTP; cross-host strips Cookie;
 *    HTTPS->HTTP downgrade rejected; bounded redirects, timeouts, and 100 MB cap)
 * - data: preflighted O(1) on UI thread and decoded on background executor before dialog
 * - blob: chunked pull over evaluateJavascript (no exposed JavascriptInterface),
 *   race-free finalization and synchronous IS_PENDING cleanup on close
 * - API >= 29 writes to MediaStore.Downloads; API 28 uses SAF ACTION_CREATE_DOCUMENT
 *   without requiring WRITE_EXTERNAL_STORAGE
 */
final class Downloads {
    static final int REQ_SAVE_DOC = 717;

    private static final int BLOB_CHUNK_BYTES = 256 * 1024;
    private static final int BLOB_STAGE_TIMEOUT_MS = 15_000;
    private static final int BLOB_CHUNK_TIMEOUT_MS = 15_000;
    private static final int MAX_ACTIVE_BLOBS = 4;
    private static final int HTTP_CONNECT_TIMEOUT_MS = 15_000;
    private static final int HTTP_READ_TIMEOUT_MS = 20_000;
    private static final long HTTP_TOTAL_TIMEOUT_MS = 5L * 60_000L;
    private static final long PROGRESS_NOTIFY_INTERVAL_MS = 400L;
    private static final long LIMIT_TOAST_INTERVAL_MS = 4_000L;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final MainActivity activity;
    private final Alerts alerts;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ExecutorService httpIo = Executors.newFixedThreadPool(2);
    private final Map<String, BlobTransfer> activeBlobs = new LinkedHashMap<>();
    private final Set<HttpDownloadTask> activeHttp = Collections.synchronizedSet(new LinkedHashSet<>());
    private final DownloadPolicy.DialogRateLimiter rateLimiter = new DownloadPolicy.DialogRateLimiter();
    private final AtomicBoolean decodingData = new AtomicBoolean(false);
    private PendingSafDownload pendingSaf;
    private long lastLimitToastMs;
    private volatile boolean closed;

    private static final class PendingSafDownload {
        final String kind; // "http", "data", "blob"
        final String sessionKey;
        final String url;
        final String cookie;
        final String userAgent;
        final String filename;
        final String mimeType;
        final byte[] dataBytes;
        final BlobTransfer blobTransfer;

        PendingSafDownload(String kind, String sessionKey, String url, String cookie, String userAgent,
                           String filename, String mimeType, byte[] dataBytes, BlobTransfer blobTransfer) {
            this.kind = kind;
            this.sessionKey = sessionKey;
            this.url = url;
            this.cookie = cookie;
            this.userAgent = userAgent;
            this.filename = filename;
            this.mimeType = mimeType;
            this.dataBytes = dataBytes;
            this.blobTransfer = blobTransfer;
        }
    }

    Downloads(MainActivity activity, Alerts alerts) {
        this.activity = activity;
        this.alerts = alerts;
    }

    void start(String key, WebView view, String url, String userAgent,
               String contentDisposition, String mimeType, long contentLength) {
        if (closed || activity.isDestroyed() || activity.isFinishing()) return;
        if (!activity.isSessionActiveAndVisible(key, view)) return;

        DownloadPolicy.SchemeKind kind = DownloadPolicy.classifyScheme(url);
        if (kind == DownloadPolicy.SchemeKind.UNSUPPORTED) {
            String scheme = DownloadPolicy.schemeLabel(url);
            activity.toast("Unduhan tidak didukung untuk skema " + scheme + ".");
            return;
        }
        if (!activity.canShowModalDialog()) {
            activity.toast("Selesaikan dialog yang terbuka sebelum mengunduh.");
            return;
        }

        long now = SystemClock.uptimeMillis();
        DownloadPolicy.DialogRateLimiter.Result gate = rateLimiter.tryAcquire(key, now);
        if (gate.status != DownloadPolicy.DialogRateLimiter.Status.ALLOWED) {
            if (now - lastLimitToastMs >= LIMIT_TOAST_INTERVAL_MS) {
                lastLimitToastMs = now;
                if (gate.status == DownloadPolicy.DialogRateLimiter.Status.COOLDOWN) {
                    activity.toast("Unduhan dibatasi sementara (" + gate.retryAfterSeconds
                        + " dtk) setelah pembatalan.");
                } else {
                    activity.toast("Terlalu banyak permintaan unduhan. Tunggu "
                        + gate.retryAfterSeconds + " detik.");
                }
            }
            return;
        }

        if (kind == DownloadPolicy.SchemeKind.HTTPS || kind == DownloadPolicy.SchemeKind.HTTP) {
            confirmHttpDownload(key, view, url, userAgent, contentDisposition, mimeType, contentLength,
                kind == DownloadPolicy.SchemeKind.HTTP);
        } else if (kind == DownloadPolicy.SchemeKind.DATA) {
            prepareDataDownload(key, view, url, contentDisposition, mimeType);
        } else if (kind == DownloadPolicy.SchemeKind.BLOB) {
            confirmBlobDownload(key, view, url, contentDisposition, mimeType);
        }
    }

    boolean result(int code, int status, Intent data) {
        if (code != REQ_SAVE_DOC) return false;
        PendingSafDownload req = pendingSaf;
        pendingSaf = null;
        if (req == null) return true;
        if (closed || status != Activity.RESULT_OK || data == null || data.getData() == null) {
            if (req.blobTransfer != null) req.blobTransfer.cancel(null);
            activity.toast("Penyimpanan unduhan dibatalkan.");
            return true;
        }
        Uri safUri = data.getData();
        if (!"content".equals(safUri.getScheme())) {
            if (req.blobTransfer != null) req.blobTransfer.cancel(null);
            activity.toast("Lokasi tujuan berkas tidak valid.");
            return true;
        }
        if ("http".equals(req.kind)) {
            startHttpDownload(req.sessionKey, req.url, req.cookie, req.userAgent,
                req.filename, req.mimeType, safUri);
        } else if ("data".equals(req.kind)) {
            activity.toast("Menyimpan " + req.filename + "\u2026");
            io.execute(() -> writeBytesToDestination(req.filename, req.mimeType, req.dataBytes, safUri));
        } else if ("blob".equals(req.kind) && req.blobTransfer != null) {
            activity.toast("Menyiapkan unduhan " + req.filename + "\u2026");
            req.blobTransfer.beginTransfer(safUri);
        }
        return true;
    }

    private void launchSaveDocument(PendingSafDownload req) {
        if (pendingSaf != null) {
            if (req.blobTransfer != null) req.blobTransfer.cancel(null);
            activity.toast("Selesaikan pemilihan lokasi unduhan sebelumnya terlebih dahulu.");
            return;
        }
        String mime = (req.mimeType == null || req.mimeType.isEmpty())
            ? "application/octet-stream" : req.mimeType;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, req.filename);
        pendingSaf = req;
        try {
            activity.startActivityForResult(intent, REQ_SAVE_DOC);
        } catch (ActivityNotFoundException | SecurityException ex) {
            pendingSaf = null;
            if (req.blobTransfer != null) req.blobTransfer.cancel(null);
            activity.toast(
                "Android 9 memerlukan Pemilih Berkas Android untuk menyimpan tanpa izin penyimpanan publik. "
                    + "Buka tautan di browser eksternal sebagai alternatif."
            );
        }
    }

    private String resolveFilenameWithSystemFallback(String url, String contentDisposition, String mimeType) {
        String candidate = DownloadPolicy.parseContentDispositionFilename(contentDisposition);
        if (candidate == null) {
            candidate = DownloadPolicy.extractUrlFilename(url);
        }
        String cleanMime = DownloadPolicy.cleanMimeType(mimeType);
        String sysExt = cleanMime.isEmpty() ? null : MimeTypeMap.getSingleton().getExtensionFromMimeType(cleanMime);
        return DownloadPolicy.sanitizeFilename(candidate, cleanMime, sysExt);
    }

    private String pageHostLabel(WebView view) {
        String pageUrl = view.getUrl();
        if (pageUrl == null) return "halaman saat ini";
        Uri uri = Uri.parse(pageUrl);
        return NavigationPolicy.hostLabel(uri.getScheme(), uri.getHost(), uri.getPort(), uri.getUserInfo());
    }

    private static String formatBytes(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return String.format(Locale.US, "%.1f KB", bytes / 1024.0);
        return String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0));
    }

    private static String destinationLine() {
        if (Build.VERSION.SDK_INT >= 29) {
            return "folder Download perangkat";
        }
        return "pilih lokasi simpan lewat Pemilih Berkas Android (Android 9 tanpa izin penyimpanan publik)";
    }

    private static String positiveButtonLabel() {
        return Build.VERSION.SDK_INT >= 29 ? "Unduh" : "Pilih lokasi & Unduh";
    }

    private static void appendExecutableWarning(StringBuilder msg, String filename) {
        if (DownloadPolicy.isDangerousExecutableExtension(filename)) {
            String ext = DownloadPolicy.extractValidExtension(filename);
            msg.append("\n\nPeringatan keamanan: berkas ini bertipe eksekutabel/paket aplikasi (.")
                .append(ext == null ? "bin" : ext.toLowerCase(Locale.ROOT))
                .append("). Hanya unduh jika kamu benar-benar mempercayai sumbernya.");
        }
    }

    private void confirmHttpDownload(String key, WebView view, String url, String userAgent,
                                     String contentDisposition, String mimeType,
                                     long contentLength, boolean isHttp) {
        if (contentLength > DownloadPolicy.MAX_HTTP_DOWNLOAD_BYTES) {
            activity.toast("Unduhan dibatalkan: ukuran berkas melebihi batas 100 MB.");
            return;
        }
        Uri uri = Uri.parse(url);
        String host = NavigationPolicy.hostLabel(uri.getScheme(), uri.getHost(), uri.getPort(), uri.getUserInfo());
        String filename = resolveFilenameWithSystemFallback(url, contentDisposition, mimeType);
        String cleanMime = DownloadPolicy.cleanMimeType(mimeType);

        StringBuilder msg = new StringBuilder();
        msg.append("Nama berkas: ").append(filename).append('\n');
        msg.append("Asal: ").append(host);
        if (contentLength > 0) {
            msg.append("\nUkuran: ").append(formatBytes(contentLength));
        }
        msg.append("\nTujuan: ").append(destinationLine());
        msg.append("\nBatas ukuran: 100 MB");
        if (isHttp) {
            msg.append("\n\nPeringatan: tautan memakai HTTP tanpa enkripsi. Cookie sesi tidak akan dikirim.");
        }
        appendExecutableWarning(msg, filename);

        final boolean[] confirmed = {false};
        AlertDialog prompt = new AlertDialog.Builder(activity)
            .setTitle("Unduh berkas?")
            .setMessage(msg.toString())
            .setNegativeButton("Batal", null)
            .setPositiveButton(positiveButtonLabel(), (d, w) -> {
                confirmed[0] = true;
                if (!activity.isSessionActiveAndVisible(key, view)) return;
                // Only retrieve session cookie for HTTPS URLs; never send Cookie over plaintext HTTP.
                String cookie = null;
                if (DownloadPolicy.shouldSendCookie(url, url, true)) {
                    try {
                        cookie = WebViewCompat.getProfile(view).getCookieManager().getCookie(url);
                    } catch (RuntimeException ignored) {}
                }
                String ua = (userAgent != null && !userAgent.trim().isEmpty())
                    ? userAgent
                    : view.getSettings().getUserAgentString();
                if (Build.VERSION.SDK_INT >= 29) {
                    startHttpDownload(key, url, cookie, ua, filename, cleanMime, null);
                } else {
                    launchSaveDocument(new PendingSafDownload(
                        "http", key, url, cookie, ua, filename, cleanMime, null, null
                    ));
                }
            })
            .create();
        activity.showModalDialog(prompt, () -> {
            if (!confirmed[0]) {
                rateLimiter.recordCancel(key, SystemClock.uptimeMillis());
            }
        });
    }

    private void startHttpDownload(String sessionKey, String initialUrl, String initialCookie,
                                   String userAgent, String filename, String cleanMime, Uri safUri) {
        if (closed || activity.isDestroyed() || activity.isFinishing()) return;
        HttpDownloadTask task = new HttpDownloadTask(
            sessionKey, initialUrl, initialCookie, userAgent, filename, cleanMime, safUri
        );
        activeHttp.add(task);
        activity.toast("Mengunduh " + filename + "\u2026");
        httpIo.execute(task);
    }

    private void prepareDataDownload(String key, WebView view, String url,
                                     String contentDisposition, String mimeType) {
        try {
            // Fast O(1) length/header preflight on UI thread; never decode full payload on UI thread.
            DownloadPolicy.preflightDataUrl(url, DownloadPolicy.MAX_LOCAL_DOWNLOAD_BYTES);
        } catch (IllegalArgumentException ex) {
            activity.toast("Unduhan data: gagal: " + ex.getMessage());
            return;
        }
        if (!decodingData.compareAndSet(false, true)) {
            activity.toast("Sedang menyiapkan unduhan data: sebelumnya\u2026");
            return;
        }
        final String host = pageHostLabel(view) + " (data:)";
        io.execute(() -> {
            try {
                final DownloadPolicy.DataUrl parsed = DownloadPolicy.parseDataUrl(
                    url, DownloadPolicy.MAX_LOCAL_DOWNLOAD_BYTES
                );
                String effectiveMime = !DownloadPolicy.cleanMimeType(mimeType).isEmpty()
                    ? DownloadPolicy.cleanMimeType(mimeType)
                    : parsed.mimeType;
                String filename = resolveFilenameWithSystemFallback(url, contentDisposition, effectiveMime);
                main.post(() -> {
                    decodingData.set(false);
                    if (closed || !activity.isSessionActiveAndVisible(key, view) || !activity.canShowModalDialog()) {
                        return;
                    }
                    showDataConfirmDialog(key, view, host, filename, effectiveMime, parsed.bytes);
                });
            } catch (IllegalArgumentException ex) {
                final String err = ex.getMessage();
                main.post(() -> {
                    decodingData.set(false);
                    if (!closed && !activity.isDestroyed()) {
                        activity.toast("Unduhan data: gagal: " + err);
                    }
                });
            } catch (Exception ex) {
                main.post(() -> {
                    decodingData.set(false);
                    if (!closed && !activity.isDestroyed()) {
                        activity.toast("Unduhan data: gagal dibaca.");
                    }
                });
            }
        });
    }

    private void showDataConfirmDialog(String key, WebView view, String host, String filename,
                                       String effectiveMime, byte[] bytes) {
        StringBuilder msg = new StringBuilder();
        msg.append("Nama berkas: ").append(filename).append('\n');
        msg.append("Asal: ").append(host).append('\n');
        msg.append("Ukuran: ").append(formatBytes(bytes.length)).append('\n');
        msg.append("Tujuan: ").append(destinationLine());
        appendExecutableWarning(msg, filename);

        final boolean[] confirmed = {false};
        AlertDialog prompt = new AlertDialog.Builder(activity)
            .setTitle("Unduh berkas?")
            .setMessage(msg.toString())
            .setNegativeButton("Batal", null)
            .setPositiveButton(positiveButtonLabel(), (d, w) -> {
                confirmed[0] = true;
                if (!activity.isSessionActiveAndVisible(key, view)) return;
                if (Build.VERSION.SDK_INT >= 29) {
                    activity.toast("Menyimpan " + filename + "\u2026");
                    io.execute(() -> writeBytesToDestination(filename, effectiveMime, bytes, null));
                } else {
                    launchSaveDocument(new PendingSafDownload(
                        "data", key, null, null, null, filename, effectiveMime, bytes, null
                    ));
                }
            })
            .create();
        activity.showModalDialog(prompt, () -> {
            if (!confirmed[0]) {
                rateLimiter.recordCancel(key, SystemClock.uptimeMillis());
            }
        });
    }

    private void confirmBlobDownload(String key, WebView view, String blobUrl,
                                     String contentDisposition, String mimeType) {
        if (activeBlobs.size() >= MAX_ACTIVE_BLOBS) {
            activity.toast("Terlalu banyak unduhan blob aktif bersamaan.");
            return;
        }
        String pageUrl = view.getUrl();
        if (!DownloadPolicy.isSafeBlobForPage(blobUrl, pageUrl)) {
            activity.toast("Tautan blob: tidak cocok dengan asal halaman saat ini.");
            return;
        }
        String host = pageHostLabel(view) + " (blob:)";
        String initialName = resolveFilenameWithSystemFallback(blobUrl, contentDisposition, mimeType);
        String cleanMime = DownloadPolicy.cleanMimeType(mimeType);

        // Stage lightweight blob reference asynchronously in page renderer without blocking UI.
        BlobTransfer transfer = new BlobTransfer(key, view, blobUrl, contentDisposition, initialName, cleanMime);
        activeBlobs.put(transfer.id, transfer);
        transfer.stageInPage();

        StringBuilder msg = new StringBuilder();
        msg.append("Nama berkas: ").append(initialName).append('\n');
        msg.append("Asal: ").append(host).append('\n');
        msg.append("Tujuan: ").append(destinationLine()).append(" (batas 20 MB)");
        appendExecutableWarning(msg, initialName);

        final boolean[] confirmed = {false};
        AlertDialog prompt = new AlertDialog.Builder(activity)
            .setTitle("Unduh berkas?")
            .setMessage(msg.toString())
            .setNegativeButton("Batal", (d, w) -> transfer.cancel(null))
            .setPositiveButton(positiveButtonLabel(), (d, w) -> {
                confirmed[0] = true;
                if (!activity.isSessionActiveAndVisible(key, view)) {
                    transfer.cancel(null);
                    return;
                }
                if (Build.VERSION.SDK_INT >= 29) {
                    activity.toast("Menyiapkan unduhan " + initialName + "\u2026");
                    transfer.beginTransfer(null);
                } else {
                    launchSaveDocument(new PendingSafDownload(
                        "blob", key, blobUrl, null, null, initialName, cleanMime, null, transfer
                    ));
                }
            })
            .create();
        activity.showModalDialog(prompt, () -> {
            if (!confirmed[0]) {
                rateLimiter.recordCancel(key, SystemClock.uptimeMillis());
                transfer.cancel(null);
            }
        });
    }

    private void writeBytesToDestination(String filename, String mimeType, byte[] data, Uri safUri) {
        ContentResolver resolver = activity.getContentResolver();
        Uri item = null;
        boolean isMediaStore = safUri == null;
        try {
            if (isMediaStore) {
                item = insertPendingDownload(resolver, filename, mimeType);
                try (OutputStream out = resolver.openOutputStream(item)) {
                    if (out == null) throw new IOException("Tidak dapat membuka berkas tujuan.");
                    out.write(data);
                    out.flush();
                }
                if (closed) {
                    deleteQuietly(item);
                    return;
                }
                markDownloadComplete(resolver, item);
            } else {
                try (OutputStream out = resolver.openOutputStream(safUri, "wt")) {
                    if (out == null) throw new IOException("Tidak dapat membuka lokasi terpilih.");
                    out.write(data);
                    out.flush();
                }
            }
            main.post(() -> {
                if (!closed && !activity.isDestroyed()) {
                    activity.toast("Unduhan selesai: " + filename);
                    alerts.downloaded(filename);
                }
            });
        } catch (Exception ex) {
            if (isMediaStore && item != null) {
                deleteQuietly(item);
            }
            final String detail = safeErrorDetail(ex);
            main.post(() -> {
                if (!closed && !activity.isDestroyed()) {
                    activity.toast("Gagal menyimpan berkas: " + detail);
                }
            });
        }
    }

    private static Uri insertPendingDownload(ContentResolver resolver, String filename, String mimeType)
            throws IOException {
        if (Build.VERSION.SDK_INT < 29) throw new IOException("Memerlukan Android 10 ke atas.");
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
        values.put(MediaStore.Downloads.MIME_TYPE,
            (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("MediaStore menolak pembuatan berkas.");
        return uri;
    }

    private static void markDownloadComplete(ContentResolver resolver, Uri item) {
        if (Build.VERSION.SDK_INT < 29 || item == null) return;
        ContentValues done = new ContentValues();
        done.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(item, done, null, null);
    }

    private void deleteQuietly(Uri uri) {
        if (uri != null) {
            try { activity.getContentResolver().delete(uri, null, null); } catch (RuntimeException ignored) {}
        }
    }

    private static void closeQuietly(OutputStream out) {
        if (out != null) {
            try { out.close(); } catch (IOException ignored) {}
        }
    }

    private static String safeErrorDetail(Exception ex) {
        String msg = ex.getMessage();
        if (msg == null || msg.trim().isEmpty()) return ex.getClass().getSimpleName();
        msg = msg.replaceAll("[\\p{Cntrl}]+", " ").trim();
        return msg.length() > 80 ? msg.substring(0, 80) : msg;
    }

    private static String randomHex(int bytes) {
        byte[] raw = new byte[bytes];
        RANDOM.nextBytes(raw);
        StringBuilder hex = new StringBuilder(bytes * 2);
        for (byte b : raw) {
            hex.append(Character.forDigit((b >>> 4) & 0xf, 16));
            hex.append(Character.forDigit(b & 0xf, 16));
        }
        return hex.toString();
    }

    void cancelForWebView(WebView view) {
        for (Iterator<BlobTransfer> it = activeBlobs.values().iterator(); it.hasNext(); ) {
            BlobTransfer t = it.next();
            if (t.view == view) {
                it.remove();
                t.abortQuietly();
            }
        }
    }

    void onSessionClosed(String sessionKey) {
        rateLimiter.clearSession(sessionKey);
        for (Iterator<BlobTransfer> it = activeBlobs.values().iterator(); it.hasNext(); ) {
            BlobTransfer t = it.next();
            if (sessionKey != null && sessionKey.equals(t.key)) {
                it.remove();
                t.abortQuietly();
            }
        }
    }

    void close() {
        closed = true;
        main.removeCallbacksAndMessages(null);
        if (pendingSaf != null) {
            if (pendingSaf.blobTransfer != null) pendingSaf.blobTransfer.abortSync();
            pendingSaf = null;
        }
        // Synchronously close streams and delete pending MediaStore rows before shutting down executors.
        for (BlobTransfer t : new ArrayList<>(activeBlobs.values())) {
            t.abortSync();
        }
        activeBlobs.clear();
        for (HttpDownloadTask h : new ArrayList<>(activeHttp)) {
            h.abortSync();
        }
        activeHttp.clear();
        rateLimiter.clearAll();
        io.shutdownNow();
        httpIo.shutdownNow();
    }

    /**
     * Manual HTTP/HTTPS downloader with strict redirect & Cookie isolation:
     * - Cookie is attached ONLY to HTTPS requests on the exact initial origin
     * - Cross-host HTTPS redirects strip Cookie and notify the user
     * - HTTPS -> HTTP downgrades and unsafe redirect schemes are rejected
     * - Enforces max redirects (5), connect/read/total timeouts, and 100 MB size cap
     */
    private final class HttpDownloadTask implements Runnable {
        final String sessionKey;
        final String initialUrl;
        final String initialCookie;
        final String userAgent;
        final String filename;
        final String mimeType;
        final Uri safUri;
        final int notifId;
        volatile boolean cancelled;
        private HttpURLConnection activeConn;
        private Uri mediaUri;
        private OutputStream stream;

        HttpDownloadTask(String sessionKey, String initialUrl, String initialCookie,
                         String userAgent, String filename, String mimeType, Uri safUri) {
            this.sessionKey = sessionKey;
            this.initialUrl = initialUrl;
            this.initialCookie = initialCookie;
            this.userAgent = userAgent;
            this.filename = filename;
            this.mimeType = mimeType;
            this.safUri = safUri;
            this.notifId = alerts.nextDownloadId();
        }

        @Override public void run() {
            final long deadlineNanos = System.nanoTime() + HTTP_TOTAL_TIMEOUT_MS * 1_000_000L;
            boolean cookieAllowed = DownloadPolicy.shouldSendCookie(initialUrl, initialUrl, true)
                && initialCookie != null && !initialCookie.isEmpty();
            boolean cookieStrippedCrossHost = false;
            String currentUrl = initialUrl;

            try {
                for (int hop = 0; hop <= DownloadPolicy.MAX_HTTP_REDIRECTS; hop++) {
                    if (cancelled || closed) return;
                    long remMs = VersionCompare.remainingMillis(deadlineNanos, System::nanoTime);
                    if (remMs <= 0L) {
                        throw new SocketTimeoutException("Batas waktu total unduhan habis.");
                    }
                    DownloadPolicy.SchemeKind kind = DownloadPolicy.classifyScheme(currentUrl);
                    if (kind != DownloadPolicy.SchemeKind.HTTPS && kind != DownloadPolicy.SchemeKind.HTTP) {
                        fail("Alamat unduhan tidak aman ditolak.");
                        return;
                    }
                    HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                    synchronized (this) {
                        if (cancelled || closed) {
                            conn.disconnect();
                            return;
                        }
                        activeConn = conn;
                    }
                    try {
                        conn.setRequestMethod("GET");
                        conn.setInstanceFollowRedirects(false);
                        conn.setUseCaches(false);
                        conn.setConnectTimeout((int) Math.min(HTTP_CONNECT_TIMEOUT_MS, remMs));
                        conn.setReadTimeout((int) Math.min(HTTP_READ_TIMEOUT_MS, remMs));
                        if (userAgent != null && !userAgent.isEmpty()) {
                            conn.setRequestProperty("User-Agent", userAgent);
                        }
                        if (DownloadPolicy.shouldSendCookie(initialUrl, currentUrl, cookieAllowed)) {
                            conn.setRequestProperty("Cookie", initialCookie);
                        }

                        int code = conn.getResponseCode();
                        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                            String loc = conn.getHeaderField("Location");
                            DownloadPolicy.RedirectDecision dec = DownloadPolicy.evaluateRedirect(
                                initialUrl, currentUrl, loc, cookieAllowed
                            );
                            if (dec.action == DownloadPolicy.RedirectAction.REJECT_DOWNGRADE
                                || dec.action == DownloadPolicy.RedirectAction.REJECT_UNSAFE) {
                                fail(dec.reason);
                                return;
                            }
                            if (dec.action == DownloadPolicy.RedirectAction.FOLLOW_STRIP_COOKIE) {
                                if (cookieAllowed) {
                                    cookieAllowed = false;
                                    cookieStrippedCrossHost = true;
                                    main.post(() -> {
                                        if (!closed && !activity.isDestroyed()) {
                                            activity.toast(
                                                "Unduhan dialihkan ke host lain tanpa cookie sesi; jika gagal login, unduh ulang dari halaman."
                                            );
                                        }
                                    });
                                }
                            }
                            currentUrl = dec.resolvedUrl;
                            continue;
                        }
                        if (code == 401 || code == 403) {
                            if (cookieStrippedCrossHost) {
                                fail("Unduhan ditolak server (HTTP " + code
                                    + "): cookie sesi tidak dikirim ke host berbeda.");
                            } else {
                                fail("Unduhan ditolak server (HTTP " + code + "). Periksa status login.");
                            }
                            return;
                        }
                        if (code < 200 || code >= 300) {
                            fail("Server mengembalikan kesalahan (HTTP " + code + ").");
                            return;
                        }

                        long expectedLen = conn.getContentLengthLong();
                        if (expectedLen > DownloadPolicy.MAX_HTTP_DOWNLOAD_BYTES) {
                            fail("Unduhan dibatalkan: ukuran berkas melebihi batas 100 MB.");
                            return;
                        }

                        streamResponse(conn.getInputStream(), expectedLen, deadlineNanos);
                        return;
                    } finally {
                        synchronized (this) {
                            if (activeConn == conn) activeConn = null;
                        }
                        conn.disconnect();
                    }
                }
                fail("Unduhan gagal: terlalu banyak pengalihan (maks. " + DownloadPolicy.MAX_HTTP_REDIRECTS + ").");
            } catch (SocketTimeoutException ex) {
                fail("Waktu unduhan habis. Periksa koneksi lalu coba lagi.");
            } catch (UnknownHostException | ConnectException | NoRouteToHostException ex) {
                fail("Tidak dapat terhubung ke server unduhan.");
            } catch (SSLException ex) {
                fail("Koneksi aman (HTTPS) unduhan gagal diverifikasi.");
            } catch (SizeLimitException ex) {
                fail(ex.getMessage());
            } catch (Exception ex) {
                if (!cancelled && !closed) {
                    fail("Unduhan gagal: " + safeErrorDetail(ex));
                }
            } finally {
                activeHttp.remove(this);
                cleanupRemaining();
            }
        }

        private void streamResponse(InputStream rawIn, long expectedLen, long deadlineNanos)
                throws IOException, SizeLimitException {
            if (rawIn == null) throw new IOException("Respons unduhan kosong.");
            ContentResolver resolver = activity.getContentResolver();
            boolean isMediaStore = safUri == null;
            Uri targetUri = isMediaStore
                ? insertPendingDownload(resolver, filename, mimeType)
                : safUri;
            OutputStream out = isMediaStore
                ? resolver.openOutputStream(targetUri)
                : resolver.openOutputStream(targetUri, "wt");
            if (out == null) {
                if (isMediaStore) deleteQuietly(targetUri);
                throw new IOException("Tidak dapat membuka berkas tujuan.");
            }
            synchronized (this) {
                if (cancelled || closed) {
                    closeQuietly(out);
                    if (isMediaStore) deleteQuietly(targetUri);
                    return;
                }
                if (isMediaStore) mediaUri = targetUri;
                stream = out;
            }

            alerts.downloadProgress(notifId, filename, 0L, expectedLen);
            long totalWritten = 0L;
            long lastNotify = SystemClock.uptimeMillis();
            byte[] buf = new byte[16384];
            try (InputStream in = rawIn) {
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (cancelled || closed) return;
                    if (System.nanoTime() > deadlineNanos) {
                        throw new SocketTimeoutException("Total download deadline exceeded");
                    }
                    totalWritten += n;
                    if (totalWritten > DownloadPolicy.MAX_HTTP_DOWNLOAD_BYTES) {
                        throw new SizeLimitException("Unduhan dibatalkan: ukuran berkas melebihi batas 100 MB.");
                    }
                    out.write(buf, 0, n);
                    long now = SystemClock.uptimeMillis();
                    if (now - lastNotify >= PROGRESS_NOTIFY_INTERVAL_MS) {
                        lastNotify = now;
                        alerts.downloadProgress(notifId, filename, totalWritten, expectedLen);
                    }
                }
            }

            out.flush();
            out.close();

            boolean committed = false;
            synchronized (this) {
                stream = null;
                if (cancelled || closed) {
                    Uri toDelete = mediaUri;
                    mediaUri = null;
                    deleteQuietly(toDelete);
                } else {
                    if (isMediaStore && mediaUri != null) {
                        markDownloadComplete(resolver, mediaUri);
                    }
                    mediaUri = null;
                    committed = true;
                }
            }
            if (committed) {
                main.post(() -> {
                    if (!closed && !activity.isDestroyed()) {
                        activity.toast("Unduhan selesai: " + filename);
                        alerts.downloadDone(notifId, filename);
                    }
                });
            } else {
                alerts.cancelDownloadProgress(notifId);
            }
        }

        private void fail(String message) {
            cleanupRemaining();
            alerts.cancelDownloadProgress(notifId);
            if (!cancelled && !closed) {
                main.post(() -> {
                    if (!closed && !activity.isDestroyed()) {
                        activity.toast(message);
                    }
                });
            }
        }

        private void cleanupRemaining() {
            OutputStream out;
            Uri uri;
            synchronized (this) {
                out = stream;
                uri = mediaUri;
                stream = null;
                mediaUri = null;
            }
            closeQuietly(out);
            deleteQuietly(uri);
        }

        void abortSync() {
            cancelled = true;
            HttpURLConnection conn;
            OutputStream out;
            Uri uri;
            synchronized (this) {
                conn = activeConn;
                out = stream;
                uri = mediaUri;
                activeConn = null;
                stream = null;
                mediaUri = null;
            }
            if (conn != null) {
                try { conn.disconnect(); } catch (RuntimeException ignored) {}
            }
            closeQuietly(out);
            deleteQuietly(uri);
            alerts.cancelDownloadProgress(notifId);
        }
    }

    private static final class SizeLimitException extends Exception {
        SizeLimitException(String message) {
            super(message);
        }
    }

    /**
     * Streams a blob: URL from page context to MediaStore.Downloads (or SAF URI on API 28)
     * in 256 KB base64 chunks using only evaluateJavascript and a per-transfer random slot + token.
     */
    private final class BlobTransfer {
        final String id = randomHex(8);
        final String slot = "__rm_dl_" + randomHex(16);
        final String token = randomHex(32);
        final String key;
        final WebView view;
        final String blobUrl;
        final String contentDisposition;
        String filename;
        String mimeType;
        Uri safUri;
        long totalSize;
        long offset;
        volatile boolean cancelled;
        boolean started;
        Uri mediaUri;
        OutputStream stream;

        BlobTransfer(String key, WebView view, String blobUrl, String contentDisposition,
                     String filename, String mimeType) {
            this.key = key;
            this.view = view;
            this.blobUrl = blobUrl;
            this.contentDisposition = contentDisposition;
            this.filename = filename;
            this.mimeType = mimeType;
        }

        void stageInPage() {
            String qSlot = JSONObject.quote(slot);
            String qTok = JSONObject.quote(token);
            String qUrl = JSONObject.quote(blobUrl);
            int max = DownloadPolicy.MAX_LOCAL_DOWNLOAD_BYTES;
            String code = "(()=>{\"use strict\";"
                + "if(Object.prototype.hasOwnProperty.call(window," + qSlot + "))return 'conflict';"
                + "const tok=" + qTok + ";"
                + "const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;"
                + "let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};"
                + "let st='loading',err='',blob=null,size=0,type='',cOff=-1,cSt='idle',cData='';"
                // Fallback chain: fetch(blob:) can be refused by page CSP
                // (connect-src without blob:) even though the blob is alive.
                // XHR shares that policy, so the last resort for images is
                // <img> + canvas (img-src usually allows blob:), which also
                // covers blobs the page revoked right after the click.
                + "const viaFetch=()=>fetch(" + qUrl + ").then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.blob();});"
                + "const viaXhr=()=>new Promise((res,rej)=>{const x=new XMLHttpRequest();"
                + "x.open('GET'," + qUrl + ");x.responseType='blob';"
                + "x.onload=()=>{if(x.status===0||(x.status>=200&&x.status<300))res(x.response);else rej(new Error('XHR '+x.status));};"
                + "x.onerror=()=>rej(new Error('XHR gagal'));x.send();});"
                + "const viaImage=()=>new Promise((res,rej)=>{const im=new Image();"
                + "im.onload=()=>{try{const cv=document.createElement('canvas');"
                + "cv.width=im.naturalWidth;cv.height=im.naturalHeight;"
                + "if(!cv.width||!cv.height)throw new Error('gambar kosong');"
                + "cv.getContext('2d').drawImage(im,0,0);"
                + "cv.toBlob(b=>{if(b)res(b);else rej(new Error('canvas kosong'));},'image/png');"
                + "}catch(e){rej(e);}};"
                + "im.onerror=()=>rej(new Error('gambar tidak terbaca'));im.src=" + qUrl + ";});"
                + "viaFetch().catch(()=>viaXhr()).catch(()=>viaImage()).then(b=>{"
                + "if(st==='dead')return;"
                + "if(!b||b.size<=0){st='empty';return;}"
                + "if(b.size>" + max + "){size=b.size;st='too_large';return;}"
                + "blob=b;size=b.size;type=String(b.type||'');st='ready';"
                + "}).catch(e=>{if(st!=='dead'){st='error';err=String(e&&e.message||e||'fetch failed').slice(0,120);}});"
                + "const fn=(req)=>{if(!req||typeof req!=='object'||!same(req.t,tok))return 'denied';"
                + "if(req.op==='clear'){st='dead';blob=null;cData='';cSt='dead';return 'ok';}"
                + "if(req.op==='status')return {st,size,type,err};"
                + "if(req.op==='prep'){if(st!=='ready'||!blob)return 'not_ready';"
                + "const off=Number(req.off)||0,len=Number(req.len)||0;"
                + "cOff=off;cSt='reading';cData='';"
                + "blob.slice(off,off+len).arrayBuffer().then(buf=>{"
                + "if(st!=='ready'||cOff!==off)return;"
                + "const u=new Uint8Array(buf);let s='';"
                + "for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));"
                + "cData=btoa(s);cSt='ready';"
                + "}).catch(e=>{if(cOff===off){cSt='error';err=String(e&&e.message||'slice failed').slice(0,120);}});"
                + "return 'ok';}"
                + "if(req.op==='take'){if(cOff!==Number(req.off))return {st:'mismatch'};"
                + "if(cSt==='ready'){const d=cData;cData='';cSt='idle';return {st:'ready',data:d};}"
                + "return {st:cSt,err};}"
                + "return 'invalid';};"
                + "try{Object.defineProperty(window," + qSlot + ",{value:fn,writable:false,configurable:false,enumerable:false});return 'ok';}"
                + "catch(e){return 'conflict';}})()";
            try {
                view.evaluateJavascript(code, raw -> {
                    if (cancelled || closed) return;
                    if (!"\"ok\"".equals(raw)) {
                        if (started) cancel("Gagal menyiapkan pembacaan berkas blob di halaman.");
                    }
                });
            } catch (RuntimeException ex) {
                if (started) cancel("Halaman tidak tersedia untuk membaca berkas blob.");
            }
        }

        void beginTransfer(Uri targetSafUri) {
            if (cancelled || closed) return;
            this.safUri = targetSafUri;
            started = true;
            pollReady(System.currentTimeMillis() + BLOB_STAGE_TIMEOUT_MS);
        }

        private void callPage(JSONObject args, java.util.function.Consumer<Object> cb) {
            if (cancelled || closed || !activity.hasSessionView(key, view)) {
                cb.accept("dead");
                return;
            }
            try {
                args.put("t", token);
            } catch (JSONException ex) {
                cb.accept("invalid");
                return;
            }
            String qSlot = JSONObject.quote(slot);
            String payload = args.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            String code = "(()=>{\"use strict\";"
                + "const d=Object.getOwnPropertyDescriptor(window," + qSlot + ");"
                + "if(!d||typeof d.value!=='function'||d.writable||d.configurable)return 'missing';"
                + "try{return d.value(" + payload + ");}catch(e){return 'invalid';}})()";
            try {
                view.evaluateJavascript(code, raw -> {
                    Object parsed;
                    try { parsed = new JSONTokener(raw == null ? "null" : raw).nextValue(); }
                    catch (JSONException e) { parsed = "invalid"; }
                    if (!cancelled && !closed) cb.accept(parsed);
                });
            } catch (RuntimeException ex) {
                cb.accept("dead");
            }
        }

        private void pollReady(long deadline) {
            if (cancelled || closed) return;
            if (!activity.hasSessionView(key, view)) {
                cancel("Sesi ditutup sebelum unduhan blob selesai.");
                return;
            }
            callPage(Muse.json("op", "status"), reply -> {
                if (cancelled || closed) return;
                if (!(reply instanceof JSONObject obj)) {
                    cancel("Pembacaan berkas blob terputus (halaman berubah).");
                    return;
                }
                String st = obj.optString("st", "error");
                if ("loading".equals(st)) {
                    if (System.currentTimeMillis() > deadline) {
                        cancel("Waktu membaca berkas blob habis.");
                    } else {
                        main.postDelayed(() -> pollReady(deadline), 100);
                    }
                    return;
                }
                if ("too_large".equals(st)) {
                    cancel("Unduhan blob dibatalkan: ukuran melebihi batas 20 MB.");
                    return;
                }
                if ("empty".equals(st)) {
                    cancel("Berkas blob kosong dan tidak dapat diunduh.");
                    return;
                }
                if (!"ready".equals(st)) {
                    String detail = obj.optString("err", "").trim();
                    cancel("Gagal membaca berkas blob dari halaman"
                        + (detail.isEmpty() ? " (tautan mungkin sudah kedaluwarsa)."
                                            : ": " + detail));
                    return;
                }
                totalSize = obj.optLong("size", 0);
                if (totalSize <= 0 || totalSize > DownloadPolicy.MAX_LOCAL_DOWNLOAD_BYTES) {
                    cancel("Ukuran berkas blob di luar batas aman.");
                    return;
                }
                String detectedMime = DownloadPolicy.cleanMimeType(obj.optString("type", ""));
                if (!detectedMime.isEmpty() && !detectedMime.equals(mimeType)) {
                    // Canvas fallback re-encodes images as PNG; keep the
                    // confirmed base name but match extension to real bytes.
                    boolean wasEmpty = mimeType.isEmpty();
                    mimeType = detectedMime;
                    if (safUri == null) {
                        if (wasEmpty) {
                            filename = resolveFilenameWithSystemFallback(blobUrl, contentDisposition, mimeType);
                        } else {
                            String ext = DownloadPolicy.extensionForMime(mimeType);
                            int dot = filename.lastIndexOf('.');
                            if (ext != null && !ext.isEmpty() && dot > 0) {
                                filename = filename.substring(0, dot) + "." + ext;
                            }
                        }
                    }
                }
                openDestinationAndStream();
            });
        }

        private void openDestinationAndStream() {
            io.execute(() -> {
                try {
                    ContentResolver resolver = activity.getContentResolver();
                    boolean isMediaStore = safUri == null;
                    Uri uri = isMediaStore
                        ? insertPendingDownload(resolver, filename, mimeType)
                        : safUri;
                    OutputStream out = isMediaStore
                        ? resolver.openOutputStream(uri)
                        : resolver.openOutputStream(uri, "wt");
                    if (out == null) {
                        if (isMediaStore) deleteQuietly(uri);
                        throw new IOException("Tidak dapat membuka berkas tujuan.");
                    }
                    synchronized (this) {
                        if (cancelled || closed) {
                            closeQuietly(out);
                            if (isMediaStore) deleteQuietly(uri);
                            return;
                        }
                        mediaUri = isMediaStore ? uri : null;
                        stream = out;
                    }
                    main.post(this::requestNextChunk);
                } catch (Exception ex) {
                    String detail = safeErrorDetail(ex);
                    main.post(() -> cancel("Gagal membuat berkas unduhan: " + detail));
                }
            });
        }

        private void requestNextChunk() {
            if (cancelled || closed) return;
            if (offset >= totalSize) {
                finalizeDownload();
                return;
            }
            long currentOffset = offset;
            int len = (int) Math.min(BLOB_CHUNK_BYTES, totalSize - currentOffset);
            callPage(Muse.json("op", "prep", "off", currentOffset, "len", len), reply -> {
                if (cancelled || closed) return;
                if (!"ok".equals(reply)) {
                    cancel("Gagal menyiapkan potongan berkas blob.");
                    return;
                }
                pollChunk(currentOffset, len, System.currentTimeMillis() + BLOB_CHUNK_TIMEOUT_MS);
            });
        }

        private void pollChunk(long currentOffset, int expectedLen, long deadline) {
            if (cancelled || closed) return;
            callPage(Muse.json("op", "take", "off", currentOffset), reply -> {
                if (cancelled || closed) return;
                if (!(reply instanceof JSONObject obj)) {
                    cancel("Transfer potongan blob terputus.");
                    return;
                }
                String st = obj.optString("st", "error");
                if ("reading".equals(st)) {
                    if (System.currentTimeMillis() > deadline) {
                        cancel("Waktu membaca potongan berkas blob habis.");
                    } else {
                        main.postDelayed(() -> pollChunk(currentOffset, expectedLen, deadline), 50);
                    }
                    return;
                }
                if (!"ready".equals(st)) {
                    cancel("Gagal membaca potongan berkas blob.");
                    return;
                }
                String b64 = obj.optString("data", "");
                io.execute(() -> {
                    try {
                        byte[] decoded = Base64.decode(b64, Base64.DEFAULT);
                        synchronized (this) {
                            if (cancelled || closed || stream == null) return;
                            if (offset + decoded.length > DownloadPolicy.MAX_LOCAL_DOWNLOAD_BYTES) {
                                throw new IOException("Ukuran berkas melebihi batas 20 MB.");
                            }
                            stream.write(decoded);
                        }
                        main.post(() -> {
                            if (cancelled || closed) return;
                            offset += decoded.length;
                            if (decoded.length == 0 && offset < totalSize) {
                                cancel("Potongan berkas blob kosong tak terduga.");
                                return;
                            }
                            requestNextChunk();
                        });
                    } catch (Exception ex) {
                        String detail = safeErrorDetail(ex);
                        main.post(() -> cancel("Gagal menulis berkas blob: " + detail));
                    }
                });
            });
        }

        private void finalizeDownload() {
            io.execute(() -> {
                OutputStream out;
                synchronized (this) {
                    if (cancelled || closed) {
                        OutputStream pendingOut = stream;
                        Uri pendingUri = mediaUri;
                        stream = null;
                        mediaUri = null;
                        closeQuietly(pendingOut);
                        deleteQuietly(pendingUri);
                        return;
                    }
                    out = stream;
                    stream = null;
                }
                try {
                    if (out != null) {
                        out.flush();
                        out.close();
                    }
                    // Re-check cancelled/closed under lock right before markDownloadComplete
                    // so a concurrent cancel/close never leaves a committed cancelled file or orphan IS_PENDING.
                    boolean committed = false;
                    synchronized (this) {
                        Uri uri = mediaUri;
                        mediaUri = null;
                        if (cancelled || closed) {
                            deleteQuietly(uri);
                        } else {
                            if (uri != null) {
                                markDownloadComplete(activity.getContentResolver(), uri);
                            }
                            committed = true;
                        }
                    }
                    if (committed) {
                        main.post(() -> {
                            activeBlobs.remove(id);
                            cleanupPageSlot();
                            if (!closed && !activity.isDestroyed()) {
                                activity.toast("Unduhan selesai: " + filename);
                                alerts.downloaded(filename);
                            }
                        });
                    }
                } catch (Exception ex) {
                    Uri uri;
                    synchronized (this) {
                        uri = mediaUri;
                        mediaUri = null;
                    }
                    deleteQuietly(uri);
                    String detail = safeErrorDetail(ex);
                    main.post(() -> cancel("Gagal menyelesaikan unduhan: " + detail));
                }
            });
        }

        void cancel(String userMessage) {
            if (cancelled) return;
            cancelled = true;
            activeBlobs.remove(id);
            cleanupPageSlot();
            cleanupMediaAsync();
            if (userMessage != null && !closed && !activity.isDestroyed()) {
                activity.toast(userMessage);
            }
        }

        void abortQuietly() {
            if (cancelled) return;
            cancelled = true;
            cleanupPageSlot();
            cleanupMediaAsync();
        }

        void abortSync() {
            cancelled = true;
            OutputStream out;
            Uri uri;
            synchronized (this) {
                out = stream;
                uri = mediaUri;
                stream = null;
                mediaUri = null;
            }
            closeQuietly(out);
            deleteQuietly(uri);
        }

        private void cleanupPageSlot() {
            if (closed) return;
            try {
                if (activity.hasSessionView(key, view)) {
                    String qSlot = JSONObject.quote(slot);
                    String qTok = JSONObject.quote(token);
                    String code = "(()=>{\"use strict\";const d=Object.getOwnPropertyDescriptor(window," + qSlot
                        + ");if(d&&typeof d.value==='function'&&!d.writable&&!d.configurable){try{d.value({op:'clear',t:"
                        + qTok + "});}catch(e){}}})()";
                    view.evaluateJavascript(code, null);
                }
            } catch (RuntimeException ignored) {}
        }

        private void cleanupMediaAsync() {
            final Uri uri;
            final OutputStream out;
            synchronized (this) {
                uri = mediaUri;
                out = stream;
                mediaUri = null;
                stream = null;
            }
            if (out != null || uri != null) {
                try {
                    io.execute(() -> {
                        closeQuietly(out);
                        deleteQuietly(uri);
                    });
                } catch (RuntimeException ignored) {
                    closeQuietly(out);
                    deleteQuietly(uri);
                }
            }
        }
    }
}
