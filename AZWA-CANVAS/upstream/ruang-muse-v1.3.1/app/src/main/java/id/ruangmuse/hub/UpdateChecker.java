package id.ruangmuse.hub;

import android.os.SystemClock;
import java.io.IOException;
import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Native HTTPS update checker against GitHub Releases latest endpoint.
 * Enforces native cooldown, absolute total deadline against slow-drip servers,
 * bounded response size, and strict redirect allowlist.
 * Dashboard WebView remains completely network-isolated; no silent install or
 * REQUEST_INSTALL_PACKAGES is ever used.
 */
final class UpdateChecker {
    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 10_000;
    private static final int MAX_RESPONSE_BYTES = 256 * 1024;
    private static final int MAX_REDIRECTS = 2;

    private final MainActivity activity;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final AtomicBoolean inFlight = new AtomicBoolean(false);
    private final VersionCompare.UpdateCooldown cooldown =
        new VersionCompare.UpdateCooldown(VersionCompare.UPDATE_COOLDOWN_MS);
    private volatile boolean closed;

    UpdateChecker(MainActivity activity) {
        this.activity = activity;
    }

    void check(String currentVersion) {
        if (closed) return;
        final String current = (currentVersion == null || currentVersion.trim().isEmpty())
            ? "1.3.1" : currentVersion.trim();
        if (!inFlight.compareAndSet(false, true)) return;

        long waitMs = cooldown.tryBegin(SystemClock.uptimeMillis());
        if (waitMs > 0L) {
            inFlight.set(false);
            long waitSec = Math.max(1L, (waitMs + 999L) / 1000L);
            emitError(current, "Tunggu " + waitSec + " detik sebelum memeriksa update lagi.");
            return;
        }

        io.execute(() -> {
            try {
                long deadlineNanos = System.nanoTime() + VersionCompare.UPDATE_TOTAL_DEADLINE_MS * 1_000_000L;
                JSONObject release = fetchLatestRelease(current, deadlineNanos);
                String tag = release.optString("tag_name", "").trim();
                String normalized = VersionCompare.normalize(tag);
                if (normalized == null) {
                    emitError(current, "Tag versi dari GitHub tidak dapat dikenali.");
                    return;
                }
                boolean newer = VersionCompare.isNewer(tag, current);
                String releaseUrl = VersionCompare.safeReleaseUrlOrFallback(release.optString("html_url", ""));
                String releaseName = sanitizeShort(release.optString("name", ""), 80);
                String publishedAt = sanitizeShort(release.optString("published_at", ""), 32);
                JSONObject event = Muse.json(
                    "kind", "updateResult",
                    "status", newer ? "available" : "upToDate",
                    "current", current,
                    "latest", normalized,
                    "tag", sanitizeShort(tag, 40),
                    "url", releaseUrl,
                    "name", releaseName,
                    "publishedAt", publishedAt
                );
                activity.runOnUiThread(() -> {
                    if (!closed && !activity.isDestroyed()) activity.event(event);
                });
            } catch (SocketTimeoutException ex) {
                emitError(current, "Waktu koneksi ke GitHub habis. Periksa koneksi lalu coba lagi.");
            } catch (UnknownHostException | ConnectException | NoRouteToHostException ex) {
                emitError(current, "Tidak dapat terhubung ke GitHub. Periksa koneksi internet.");
            } catch (SSLException ex) {
                emitError(current, "Koneksi aman (HTTPS) ke GitHub gagal diverifikasi.");
            } catch (HttpStatusException ex) {
                emitError(current, ex.userMessage);
            } catch (JSONException ex) {
                emitError(current, "Respons informasi rilis dari GitHub tidak dapat dibaca.");
            } catch (Exception ex) {
                emitError(current, "Gagal memeriksa update. Coba lagi nanti.");
            } finally {
                inFlight.set(false);
            }
        });
    }

    private JSONObject fetchLatestRelease(String currentVersion, long deadlineNanos)
            throws IOException, JSONException, HttpStatusException {
        String target = VersionCompare.API_LATEST_URL;
        for (int hops = 0; hops <= MAX_REDIRECTS; hops++) {
            long remMs = VersionCompare.remainingMillis(deadlineNanos, System::nanoTime);
            if (remMs <= 0L) {
                throw new SocketTimeoutException("Total update deadline exceeded");
            }
            URL url = new URL(target);
            if (!"https".equalsIgnoreCase(url.getProtocol())
                || !"api.github.com".equalsIgnoreCase(url.getHost())) {
                throw new HttpStatusException("Alamat pengecekan update tidak valid.");
            }
            HttpsURLConnection conn = (HttpsURLConnection) url.openConnection();
            try {
                conn.setRequestMethod("GET");
                conn.setConnectTimeout((int) Math.min(CONNECT_TIMEOUT_MS, remMs));
                conn.setReadTimeout((int) Math.min(READ_TIMEOUT_MS, remMs));
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                conn.setRequestProperty("User-Agent", "Ruang-Muse/" + currentVersion);

                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || !loc.startsWith("https://api.github.com/")) {
                        throw new HttpStatusException("Pengalihan tidak aman dari server update ditolak.");
                    }
                    target = loc;
                    continue;
                }
                if (code == 403) {
                    throw new HttpStatusException("Permintaan ke GitHub dibatasi sementara (HTTP 403). Coba lagi nanti.");
                }
                if (code == 404) {
                    throw new HttpStatusException("Rilis belum ditemukan di GitHub (HTTP 404).");
                }
                if (code < 200 || code >= 300) {
                    throw new HttpStatusException("Server GitHub mengembalikan kesalahan (HTTP " + code + ").");
                }
                String body = VersionCompare.readStreamBoundedWithDeadline(
                    conn.getInputStream(), MAX_RESPONSE_BYTES, deadlineNanos, System::nanoTime
                );
                return new JSONObject(body);
            } finally {
                conn.disconnect();
            }
        }
        throw new HttpStatusException("Terlalu banyak pengalihan saat memeriksa update.");
    }

    private static String sanitizeShort(String s, int maxLen) {
        if (s == null) return "";
        String clean = s.replaceAll("[\\p{Cntrl}]+", " ").trim();
        return clean.length() > maxLen ? clean.substring(0, maxLen) : clean;
    }

    private void emitError(String current, String message) {
        JSONObject event = Muse.json(
            "kind", "updateResult",
            "status", "error",
            "current", current,
            "message", message
        );
        activity.runOnUiThread(() -> {
            if (!closed && !activity.isDestroyed()) activity.event(event);
        });
    }

    void close() {
        closed = true;
        io.shutdownNow();
    }

    private static final class HttpStatusException extends Exception {
        final String userMessage;

        HttpStatusException(String userMessage) {
            super(userMessage);
            this.userMessage = userMessage;
        }
    }
}
