package id.ruangmuse.hub;

import java.util.Locale;

/**
 * Pure navigation and intercept decision logic for SessionClient.
 *
 * Explicit main-frame and subframe/subresource policy:
 * - Main-frame navigations are allowed for trusted HTTPS origins (exact
 *   authority "muse.ai" or "www.muse.ai", no userinfo) and for about:blank
 *   (no network load; bridge injection remains gated off because trusted()
 *   is false). Other valid HTTPS destinations are blocked and routed to the
 *   external-navigation dialog/record flow; data:, blob:, other non-HTTPS
 *   schemes, missing-host, or userinfo destinations are hard-blocked
 *   without a 'Buka' option.
 * - Non-main-frame requests (subframe/iframe navigations and page
 *   subresources such as images, scripts, CSS, fetch/XHR) are allowed for
 *   HTTPS without userinfo and for data:, blob:, and about:blank so inline
 *   assets, previews, blank iframes, auth/captcha iframes, and Muse assets
 *   work normally. Other non-HTTPS schemes (http, file, javascript, intent,
 *   other about:*, etc.) and userinfo requests are silently blocked without
 *   dialogs to avoid spam.
 */
final class NavigationPolicy {
    enum Decision {
        ALLOW,
        BLOCK_EXTERNAL,
        BLOCK_INSECURE,
        BLOCK_SILENT
    }

    enum RequestMethodKind {
        GET,
        NON_GET,
        UNKNOWN
    }

    enum NewWindowAction {
        IGNORE,
        BLOCK_INSECURE,
        BLOCK_RECORD,
        CONFIRM_TRUSTED_GET,
        CONFIRM_TRUSTED_GET_ONLY,
        CONFIRM_EXTERNAL_GET,
        CONFIRM_EXTERNAL_GET_ONLY
    }

    private NavigationPolicy() {}

    private static boolean hasUserInfo(String authority, String userInfo) {
        return userInfo != null || (authority != null && authority.contains("@"));
    }

    static boolean isTrustedOrigin(String scheme, String authority, String userInfo) {
        return "https".equals(scheme)
            && userInfo == null
            && ("muse.ai".equals(authority) || "www.muse.ai".equals(authority));
    }

    /**
     * Exact Meta auth host that completes Muse login (OTP form POST and the
     * /hatch/session/bootstrap/ handoff). Main-frame navigation there must
     * pass through untouched, including POST bodies WebView cannot replay;
     * blocking it and re-loading with GET makes the server reject the
     * bootstrap (ERR_HTTP_RESPONSE_CODE_FAILURE) and strands the user on an
     * error page until the session is slept and woken. This is navigation
     * only: bridge injection stays gated to muse.ai via trusted().
     */
    static boolean isAuthFlowOrigin(String scheme, String authority, String userInfo) {
        return "https".equals(scheme)
            && userInfo == null
            && "auth.meta.com".equals(authority);
    }

    static boolean isSafeHttps(String scheme, String authority, String host, String userInfo) {
        return "https".equals(scheme)
            && authority != null
            && !authority.isEmpty()
            && !hasUserInfo(authority, userInfo)
            && host != null
            && !host.trim().isEmpty();
    }

    static boolean isAboutBlank(String scheme, String schemeSpecificPart,
                                String authority, String host, String userInfo) {
        return "about".equals(scheme)
            && "blank".equals(schemeSpecificPart)
            && authority == null
            && host == null
            && userInfo == null;
    }

    private static boolean isAllowedNonMainLocalScheme(String scheme, String authority,
                                                       String userInfo) {
        return !hasUserInfo(authority, userInfo)
            && ("data".equals(scheme) || "blob".equals(scheme));
    }

    static Decision decide(boolean isMainFrame, String scheme, String authority,
                           String host, String userInfo) {
        return decide(isMainFrame, scheme, authority, host, userInfo, null);
    }

    static Decision decide(boolean isMainFrame, String scheme, String authority,
                           String host, String userInfo, String schemeSpecificPart) {
        if (isAboutBlank(scheme, schemeSpecificPart, authority, host, userInfo)) {
            return Decision.ALLOW;
        }
        if (!isMainFrame && isAllowedNonMainLocalScheme(scheme, authority, userInfo)) {
            return Decision.ALLOW;
        }
        if (!isSafeHttps(scheme, authority, host, userInfo)) {
            return isMainFrame ? Decision.BLOCK_INSECURE : Decision.BLOCK_SILENT;
        }
        if (!isMainFrame) {
            return Decision.ALLOW;
        }
        return isTrustedOrigin(scheme, authority, userInfo)
                || isAuthFlowOrigin(scheme, authority, userInfo)
            ? Decision.ALLOW
            : Decision.BLOCK_EXTERNAL;
    }

    static RequestMethodKind classifyMethod(String method) {
        if (method == null || method.trim().isEmpty()) {
            return RequestMethodKind.UNKNOWN;
        }
        return "GET".equalsIgnoreCase(method.trim())
            ? RequestMethodKind.GET
            : RequestMethodKind.NON_GET;
    }

    static String safeMethodLabel(String method) {
        if (method == null) return "tidak diketahui";
        String trimmed = method.trim().toUpperCase(Locale.ROOT);
        StringBuilder out = new StringBuilder(Math.min(trimmed.length(), 16));
        for (int i = 0; i < trimmed.length() && out.length() < 16; i++) {
            char c = trimmed.charAt(i);
            if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-') {
                out.append(c);
            }
        }
        return out.length() == 0 ? "tidak diketahui" : out.toString();
    }

    /**
     * Pure decision policy for new-window (target=_blank / window.open) URLs captured by
     * the isolated transport WebView.
     *
     * Security invariants:
     * - Zero dialog-less load paths: every action that can load a URL requires an explicit
     *   confirmation dialog (CONFIRM_*).
     * - Unknown/missing HTTP methods are treated identically to NON_GET (safest handling:
     *   GET-only confirmation warning without forwarding any form body).
     * - Insecure schemes, userinfo, and missing-host destinations are always hard-blocked.
     */
    static NewWindowAction decideNewWindow(boolean isUserGesture,
                                           boolean isSessionActiveAndVisible,
                                           boolean canShowModalDialog,
                                           String scheme, String authority,
                                           String host, String userInfo,
                                           String schemeSpecificPart,
                                           String method) {
        if (!isUserGesture) return NewWindowAction.IGNORE;
        if (isAboutBlank(scheme, schemeSpecificPart, authority, host, userInfo)) {
            return NewWindowAction.IGNORE;
        }
        Decision decision = decide(true, scheme, authority, host, userInfo, schemeSpecificPart);
        if (decision == Decision.BLOCK_INSECURE || decision == Decision.BLOCK_SILENT) {
            return NewWindowAction.BLOCK_INSECURE;
        }
        if (!isSessionActiveAndVisible || !canShowModalDialog) {
            return decision == Decision.BLOCK_EXTERNAL
                ? NewWindowAction.BLOCK_RECORD
                : NewWindowAction.IGNORE;
        }
        boolean explicitGet = classifyMethod(method) == RequestMethodKind.GET;
        if (decision == Decision.ALLOW) {
            return explicitGet
                ? NewWindowAction.CONFIRM_TRUSTED_GET
                : NewWindowAction.CONFIRM_TRUSTED_GET_ONLY;
        }
        return explicitGet
            ? NewWindowAction.CONFIRM_EXTERNAL_GET
            : NewWindowAction.CONFIRM_EXTERNAL_GET_ONLY;
    }

    static boolean isNewWindowDialogAction(NewWindowAction action) {
        return action == NewWindowAction.CONFIRM_TRUSTED_GET
            || action == NewWindowAction.CONFIRM_TRUSTED_GET_ONLY
            || action == NewWindowAction.CONFIRM_EXTERNAL_GET
            || action == NewWindowAction.CONFIRM_EXTERNAL_GET_ONLY;
    }

    static boolean shouldToastTransportTimeout(boolean sawAboutBlank,
                                               boolean sessionActiveAndVisible) {
        return !sawAboutBlank && sessionActiveAndVisible;
    }

    static boolean shouldToastBlockedNewWindow(boolean resumed) {
        return resumed;
    }

    static String externalNavigationMessage(String accountName, String destination, String method) {
        String name = (accountName == null || accountName.trim().isEmpty()) ? "Akun" : accountName;
        RequestMethodKind methodKind = classifyMethod(method);
        if (methodKind == RequestMethodKind.NON_GET) {
            return name + " ingin mengirim formulir (" + safeMethodLabel(method) + ") ke " + destination
                + " dalam sesi akun ini. Jika dibuka, hanya alamat tujuan yang dimuat dengan GET tanpa mengirim data formulir.";
        }
        if (methodKind == RequestMethodKind.UNKNOWN) {
            return name + " ingin membuka " + destination
                + " dalam sesi akun ini (metode permintaan tidak diketahui; mungkin formulir POST). "
                + "Jika dibuka, hanya alamat tujuan yang dimuat dengan GET tanpa mengirim data formulir.";
        }
        return name + " ingin membuka " + destination + " dalam sesi akun ini.";
    }

    static String trustedNewWindowMessage(String accountName, String destination, String method) {
        String name = (accountName == null || accountName.trim().isEmpty()) ? "Akun" : accountName;
        RequestMethodKind methodKind = classifyMethod(method);
        if (methodKind == RequestMethodKind.NON_GET) {
            return name + " ingin mengirim formulir (" + safeMethodLabel(method) + ") ke " + destination
                + " di jendela baru. Jika dibuka, hanya alamat tujuan yang dimuat dengan GET tanpa mengirim data formulir.";
        }
        if (methodKind == RequestMethodKind.UNKNOWN) {
            return name + " ingin membuka " + destination
                + " di jendela baru (metode permintaan tidak diketahui; mungkin formulir POST). "
                + "Jika dibuka, hanya alamat tujuan yang dimuat dengan GET tanpa mengirim data formulir.";
        }
        return name + " ingin membuka " + destination
            + " di jendela baru dalam sesi ini (dimuat dengan GET tanpa mengirim data formulir).";
    }

    static String canonicalUrl(String scheme, String authority,
                               String encodedPath, String encodedQuery) {
        if (scheme == null || authority == null || authority.isEmpty()) return null;
        String path = (encodedPath == null || encodedPath.isEmpty()) ? "/" : encodedPath;
        String base = scheme.toLowerCase(Locale.ROOT) + "://"
            + authority.toLowerCase(Locale.ROOT) + path;
        return encodedQuery == null ? base : base + "?" + encodedQuery;
    }

    static boolean isApprovedMatch(String approvedCanonical, String candidateCanonical,
                                   String method, boolean expired) {
        return !expired
            && approvedCanonical != null
            && candidateCanonical != null
            && "GET".equalsIgnoreCase(method)
            && approvedCanonical.equals(candidateCanonical);
    }

    static String hostLabel(String scheme, String host, int port, String userInfo) {
        if (host != null && !host.trim().isEmpty()) {
            String lowerHost = host.toLowerCase(Locale.ROOT);
            if ("https".equals(scheme) && userInfo == null) {
                return port == -1 ? lowerHost : lowerHost + ":" + port;
            }
            return scheme != null && !scheme.isEmpty()
                ? scheme.toLowerCase(Locale.ROOT) + "://" + lowerHost
                : lowerHost;
        }
        return scheme != null && !scheme.isEmpty()
            ? scheme.toLowerCase(Locale.ROOT) + ":"
            : "tautan tidak valid";
    }

    static String destinationLabel(String scheme, String host, int port,
                                   String userInfo, String encodedPath) {
        return destinationLabel(scheme, host, port, userInfo, encodedPath, null);
    }

    static String destinationLabel(String scheme, String host, int port,
                                   String userInfo, String encodedPath, String encodedQuery) {
        String base = hostLabel(scheme, host, port, userInfo);
        if (host == null || host.trim().isEmpty()) return base;
        String path = sanitizePath(encodedPath);
        if (path.isEmpty()) path = "/";
        boolean hasQuery = encodedQuery != null && !encodedQuery.isEmpty();
        String hostAndPath = base + path;
        String suffix = hasQuery ? "?\u2026" : "";
        String full = hostAndPath + suffix;
        if (full.length() > 120) {
            if (hasQuery) {
                return hostAndPath.substring(0, 117) + "\u2026?\u2026";
            }
            return hostAndPath.substring(0, 119) + "\u2026";
        }
        return full;
    }

    private static String sanitizePath(String encodedPath) {
        if (encodedPath == null || encodedPath.isEmpty()) return "";
        StringBuilder out = new StringBuilder(encodedPath.length());
        for (int i = 0; i < encodedPath.length(); i++) {
            char c = encodedPath.charAt(i);
            if (c < 0x20 || c == 0x7f) continue;
            if (c == '\u200e' || c == '\u200f'
                || (c >= '\u202a' && c <= '\u202e')
                || (c >= '\u2066' && c <= '\u2069')) continue;
            out.append(c);
        }
        String clean = out.toString();
        if (clean.isEmpty()) return "";
        return clean.startsWith("/") ? clean : "/" + clean;
    }
}
