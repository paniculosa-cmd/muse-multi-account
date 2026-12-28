package id.ruangmuse.hub;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Handles SAF export (ACTION_CREATE_DOCUMENT) and import (ACTION_OPEN_DOCUMENT)
 * for versioned JSON profile backups with optional AES-256-GCM + PBKDF2 encryption.
 * Login sessions/cookies are never exported or imported.
 */
final class BackupManager {
    static final int REQ_EXPORT = 715;
    static final int REQ_IMPORT = 716;

    private final MainActivity activity;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final BackupExportStaging exportStaging = new BackupExportStaging();
    private boolean busy;
    private int activeRequest;

    private String pendingImportId;
    private BackupCrypto.EncryptedEnvelope pendingEncrypted;
    private String pendingExportedAt = "";
    private boolean pendingWasEncrypted;
    private BackupPolicy.BackupPayload pendingPayload;

    BackupManager(MainActivity activity) {
        this.activity = activity;
    }

    void startExport(JSONObject rawPayload, String password, JSONObject exportMeta, String appVersion) {
        if (busy || activeRequest != 0) {
            activity.event(Muse.json("kind", "backupExported", "ok", false,
                "message", "Tunggu proses backup sebelumnya selesai."));
            return;
        }
        final String pwd = password == null ? "" : password;
        if (!pwd.isEmpty()) {
            char[] check = pwd.toCharArray();
            try {
                BackupCrypto.validatePasswordForEncrypt(check);
            } catch (IllegalArgumentException ex) {
                activity.event(Muse.json("kind", "backupExported", "ok", false, "message", ex.getMessage()));
                return;
            } finally {
                Arrays.fill(check, '\0');
            }
        }

        final int droppedAccounts = exportMeta != null ? Math.max(0, exportMeta.optInt("droppedAccounts", 0)) : 0;
        final int droppedSkills = exportMeta != null ? Math.max(0, exportMeta.optInt("droppedSkills", 0)) : 0;
        final int droppedWatched = exportMeta != null ? Math.max(0, exportMeta.optInt("droppedWatched", 0)) : 0;
        final int truncatedFields = exportMeta != null ? Math.max(0, exportMeta.optInt("truncatedFields", 0)) : 0;

        busy = true;
        io.execute(() -> {
            char[] pwdChars = pwd.isEmpty() ? null : pwd.toCharArray();
            try {
                BackupJson.ParsedPayload parsed = BackupJson.parsePayload(
                    wrapObj(rawPayload), true, this::readLocalAvatar, b64 -> Base64.decode(b64, Base64.DEFAULT)
                );
                BackupPolicy.BackupPayload valid = BackupPolicy.validateForExport(parsed.payload);
                JSONObject dataJson = serializePayload(valid);

                String exportedAt = isoNowUtc();
                JSONObject envelope = new JSONObject();
                envelope.put("app", "ruang-muse");
                envelope.put("format", BackupPolicy.FORMAT);
                envelope.put("version", BackupPolicy.VERSION);
                envelope.put("exportedAt", exportedAt);
                envelope.put("appVersion", appVersion);

                boolean encrypted = pwdChars != null && pwdChars.length > 0;
                if (encrypted) {
                    byte[] plain = dataJson.toString().getBytes(StandardCharsets.UTF_8);
                    try {
                        BackupCrypto.EncryptedEnvelope enc = BackupCrypto.encrypt(plain, pwdChars);
                        envelope.put("encrypted", true);
                        envelope.put("kdf", new JSONObject()
                            .put("name", enc.kdfName)
                            .put("iterations", enc.iterations)
                            .put("keyLength", enc.keyLength)
                            .put("salt", enc.saltB64));
                        envelope.put("cipher", new JSONObject()
                            .put("name", enc.cipherName)
                            .put("iv", enc.ivB64)
                            .put("tagLength", enc.tagLength));
                        envelope.put("ciphertext", enc.ciphertextB64);
                    } finally {
                        Arrays.fill(plain, (byte) 0);
                    }
                } else {
                    envelope.put("encrypted", false);
                    envelope.put("data", dataJson);
                }

                byte[] outputBytes = envelope.toString().getBytes(StandardCharsets.UTF_8);
                if (outputBytes.length > BackupPolicy.MAX_BACKUP_BYTES) {
                    Arrays.fill(outputBytes, (byte) 0);
                    throw new BackupPolicy.ValidationException(
                        "Ukuran berkas backup melebihi batas 5 MB. Kurangi jumlah Skill besar atau avatar kustom."
                    );
                }

                BackupPolicy.ExportWarnings warnings = new BackupPolicy.ExportWarnings(
                    droppedAccounts, droppedSkills, droppedWatched, truncatedFields, parsed.failedLocalAvatars
                );
                final String warningNote = warnings.summaryNote();

                activity.runOnUiThread(() -> {
                    busy = false;
                    if (activity.isDestroyed() || activity.isFinishing()) {
                        Arrays.fill(outputBytes, (byte) 0);
                        return;
                    }
                    exportStaging.stage(outputBytes, encrypted, warningNote);
                    launchCreateDocument();
                });
            } catch (Exception ex) {
                final String msg = (ex instanceof BackupPolicy.ValidationException
                    || ex instanceof IllegalArgumentException)
                    ? ex.getMessage()
                    : "Gagal menyiapkan berkas backup.";
                activity.runOnUiThread(() -> {
                    busy = false;
                    exportStaging.clear();
                    activity.event(Muse.json("kind", "backupExported", "ok", false, "message", msg));
                });
            } finally {
                if (pwdChars != null) Arrays.fill(pwdChars, '\0');
            }
        });
    }

    private void launchCreateDocument() {
        String date = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        String filename = "ruang-muse-backup-" + date + ".json";
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, filename);
        activeRequest = REQ_EXPORT;
        try {
            activity.startActivityForResult(intent, REQ_EXPORT);
        } catch (ActivityNotFoundException | SecurityException ex) {
            activeRequest = 0;
            exportStaging.clear();
            activity.event(Muse.json("kind", "backupExported", "ok", false,
                "message", "Pemilih berkas Android tidak tersedia."));
        }
    }

    void startImport() {
        if (busy || activeRequest != 0) {
            activity.event(Muse.json("kind", "backupError",
                "message", "Tunggu proses backup sebelumnya selesai."));
            return;
        }
        clearImportStaging();
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                "application/json", "text/plain", "application/octet-stream"
            })
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activeRequest = REQ_IMPORT;
        try {
            activity.startActivityForResult(intent, REQ_IMPORT);
        } catch (ActivityNotFoundException | SecurityException ex) {
            activeRequest = 0;
            activity.event(Muse.json("kind", "backupError",
                "message", "Pemilih berkas Android tidak tersedia."));
        }
    }

    boolean result(int code, int status, Intent data) {
        if (code != REQ_EXPORT && code != REQ_IMPORT) return false;
        if (activeRequest != code) return true;
        activeRequest = 0;

        if (code == REQ_EXPORT) {
            // Transfer ownership without wiping before write (fixes critical NUL-file bug).
            final BackupExportStaging.Staged staged = exportStaging.take();
            if (status != Activity.RESULT_OK || data == null || data.getData() == null || staged == null) {
                if (staged != null) staged.wipe();
                activity.event(Muse.json("kind", "backupExported", "ok", false, "cancelled", true,
                    "message", "Ekspor backup dibatalkan."));
                return true;
            }
            Uri uri = data.getData();
            if (!"content".equals(uri.getScheme())) {
                staged.wipe();
                activity.event(Muse.json("kind", "backupExported", "ok", false,
                    "message", "Lokasi tujuan berkas tidak valid."));
                return true;
            }
            busy = true;
            io.execute(() -> {
                try {
                    BackupExportStaging.writeCloseAndWipe(
                        () -> activity.getContentResolver().openOutputStream(uri, "wt"),
                        staged.bytes
                    );
                    // Report success ONLY after stream has been flushed and closed.
                    final String msg = (staged.encrypted
                        ? "Backup terenkripsi berhasil disimpan. Sesi login tidak ikut disimpan."
                        : "Backup tanpa enkripsi berhasil disimpan. Simpan berkas di tempat aman.")
                        + staged.warningNote;
                    activity.runOnUiThread(() -> {
                        busy = false;
                        activity.event(Muse.json("kind", "backupExported", "ok", true,
                            "encrypted", staged.encrypted,
                            "message", msg));
                    });
                } catch (Exception ex) {
                    activity.runOnUiThread(() -> {
                        busy = false;
                        activity.event(Muse.json("kind", "backupExported", "ok", false,
                            "message", "Gagal menulis berkas backup ke penyimpanan."));
                    });
                }
            });
            return true;
        }

        // REQ_IMPORT
        if (status != Activity.RESULT_OK || data == null || data.getData() == null) {
            return true;
        }
        Uri uri = data.getData();
        if (!"content".equals(uri.getScheme())) {
            activity.event(Muse.json("kind", "backupError",
                "message", "Berkas harus dipilih lewat pemilih berkas Android."));
            return true;
        }
        busy = true;
        io.execute(() -> {
            try {
                byte[] raw = readBounded(uri, BackupPolicy.MAX_BACKUP_BYTES);
                String text = new String(raw, StandardCharsets.UTF_8);
                JSONObject env = new JSONObject(text);
                BackupJson.ParsedEnvelope parsedEnv = BackupJson.parseEnvelope(wrapObj(env));

                if (parsedEnv.encrypted) {
                    String importId = UUID.randomUUID().toString();
                    activity.runOnUiThread(() -> {
                        busy = false;
                        if (activity.isDestroyed()) return;
                        pendingImportId = importId;
                        pendingEncrypted = parsedEnv.encryptedEnvelope;
                        pendingExportedAt = parsedEnv.exportedAt;
                        pendingWasEncrypted = true;
                        pendingPayload = null;
                        activity.event(Muse.json("kind", "backupNeedPassword", "importId", importId));
                    });
                    return;
                }

                BackupJson.ParsedPayload parsed = BackupJson.parsePayload(
                    parsedEnv.dataObj, false, null, b64 -> Base64.decode(b64, Base64.DEFAULT)
                );
                BackupPolicy.BackupPayload payload = BackupPolicy.validate(parsed.payload);
                String importId = UUID.randomUUID().toString();
                JSONObject preview = buildPreviewEvent(
                    importId, payload, parsed.fileActiveRules, false, parsedEnv.exportedAt
                );
                activity.runOnUiThread(() -> {
                    busy = false;
                    if (activity.isDestroyed()) return;
                    pendingImportId = importId;
                    pendingEncrypted = null;
                    pendingExportedAt = "";
                    pendingWasEncrypted = false;
                    pendingPayload = payload;
                    activity.event(preview);
                });
            } catch (BackupPolicy.ValidationException ex) {
                activity.runOnUiThread(() -> {
                    busy = false;
                    clearImportStaging();
                    activity.event(Muse.json("kind", "backupError", "message", ex.getMessage()));
                });
            } catch (Exception ex) {
                activity.runOnUiThread(() -> {
                    busy = false;
                    clearImportStaging();
                    activity.event(Muse.json("kind", "backupError",
                        "message", "Berkas backup tidak valid atau gagal dibaca."));
                });
            }
        });
        return true;
    }

    void decrypt(String importId, String password) {
        if (busy || importId == null || !importId.equals(pendingImportId) || pendingEncrypted == null) {
            activity.event(Muse.json("kind", "backupError",
                "message", "Sesi impor backup tidak ditemukan. Pilih berkas lagi."));
            return;
        }
        char[] check = password == null ? new char[0] : password.toCharArray();
        try {
            BackupCrypto.validatePasswordForDecrypt(check);
        } catch (IllegalArgumentException ex) {
            Arrays.fill(check, '\0');
            activity.event(Muse.json("kind", "backupPasswordError", "importId", importId,
                "message", ex.getMessage()));
            return;
        }
        busy = true;
        final BackupCrypto.EncryptedEnvelope encEnv = pendingEncrypted;
        final String exportedAt = pendingExportedAt;
        io.execute(() -> {
            byte[] plain = null;
            try {
                plain = BackupCrypto.decrypt(encEnv, check);
                JSONObject dataObj = new JSONObject(new String(plain, StandardCharsets.UTF_8));
                BackupJson.ParsedPayload parsed = BackupJson.parsePayload(
                    wrapObj(dataObj), false, null, b64 -> Base64.decode(b64, Base64.DEFAULT)
                );
                BackupPolicy.BackupPayload payload = BackupPolicy.validate(parsed.payload);
                JSONObject preview = buildPreviewEvent(
                    importId, payload, parsed.fileActiveRules, true, exportedAt
                );
                activity.runOnUiThread(() -> {
                    busy = false;
                    if (activity.isDestroyed() || !importId.equals(pendingImportId)) return;
                    pendingEncrypted = null;
                    pendingPayload = payload;
                    activity.event(preview);
                });
            } catch (GeneralSecurityException ex) {
                activity.runOnUiThread(() -> {
                    busy = false;
                    if (activity.isDestroyed() || !importId.equals(pendingImportId)) return;
                    activity.event(Muse.json("kind", "backupPasswordError", "importId", importId,
                        "message", "Kata sandi salah atau berkas backup rusak."));
                });
            } catch (BackupPolicy.ValidationException ex) {
                activity.runOnUiThread(() -> {
                    busy = false;
                    clearImportStaging();
                    activity.event(Muse.json("kind", "backupError", "message", ex.getMessage()));
                });
            } catch (Exception ex) {
                activity.runOnUiThread(() -> {
                    busy = false;
                    clearImportStaging();
                    activity.event(Muse.json("kind", "backupError",
                        "message", "Isi backup terenkripsi tidak valid."));
                });
            } finally {
                Arrays.fill(check, '\0');
                if (plain != null) Arrays.fill(plain, (byte) 0);
            }
        });
    }

    void commit(String importId, String mode) {
        if (busy || importId == null || !importId.equals(pendingImportId) || pendingPayload == null) {
            activity.event(Muse.json("kind", "backupError",
                "message", "Data pratinjau backup tidak lagi tersedia. Pilih berkas lagi."));
            return;
        }
        if (!"merge".equals(mode) && !"replace".equals(mode)) {
            activity.event(Muse.json("kind", "backupError", "message", "Mode pemulihan tidak valid."));
            return;
        }
        if ("replace".equals(mode)) {
            if (!activity.canShowModalDialog()) {
                activity.event(Muse.json("kind", "backupError",
                    "message", "Selesaikan dialog yang sedang terbuka sebelum mengganti semua data."));
                return;
            }
            final BackupPolicy.BackupPayload previewPayload = pendingPayload;
            final boolean[] confirmed = {false};
            String msg = "Konfirmasi ganti semua data lokal dengan isi backup ("
                + previewPayload.accounts.size() + " akun, " + previewPayload.skills.size() + " Skill)?\n\n"
                + "Akun, pengaturan, dan Skill lokal saat ini akan diganti. "
                + "Sesi login lama akan ditutup, kamu perlu login ulang di tiap akun Muse, dan semua aturan Auto Approve dipastikan mati.";
            AlertDialog prompt = new AlertDialog.Builder(activity)
                .setTitle("Konfirmasi ganti semua data")
                .setMessage(msg)
                .setNegativeButton("Batal", (d, w) -> {
                    clearImportStaging();
                    activity.event(Muse.json("kind", "backupError",
                        "message", "Pemulihan mode ganti dibatalkan."));
                })
                .setPositiveButton("Ya, Ganti Semua", (d, w) -> {
                    confirmed[0] = true;
                    executeCommit(importId, "replace");
                })
                .create();
            activity.showModalDialog(prompt, () -> {
                if (!confirmed[0] && importId.equals(pendingImportId)) {
                    clearImportStaging();
                    activity.event(Muse.json("kind", "backupError",
                        "message", "Pemulihan mode ganti dibatalkan."));
                }
            });
            return;
        }
        executeCommit(importId, "merge");
    }

    private void executeCommit(String importId, String mode) {
        if (busy || importId == null || !importId.equals(pendingImportId) || pendingPayload == null) {
            activity.event(Muse.json("kind", "backupError",
                "message", "Data pratinjau backup tidak lagi tersedia. Pilih berkas lagi."));
            return;
        }
        final BackupPolicy.BackupPayload payload = pendingPayload;
        clearImportStaging();
        busy = true;
        io.execute(() -> {
            JSONObject avatarMap = new JSONObject();
            List<String> createdFiles = new ArrayList<>();
            try {
                for (Map.Entry<String, byte[]> entry : payload.avatars.entrySet()) {
                    String saved = reencodeSafeAvatar(entry.getValue());
                    if (saved != null) {
                        createdFiles.add(saved);
                        avatarMap.put(entry.getKey(), saved);
                    }
                }
                JSONObject cleanData = serializePayloadWithoutAvatars(payload);
                activity.runOnUiThread(() -> {
                    busy = false;
                    if (activity.isDestroyed()) {
                        for (String f : createdFiles) activity.deleteFile(f);
                        return;
                    }
                    activity.event(Muse.json(
                        "kind", "backupReadyApply",
                        "mode", mode,
                        "data", cleanData,
                        "avatarMap", avatarMap
                    ));
                });
            } catch (Exception ex) {
                for (String f : createdFiles) activity.deleteFile(f);
                activity.runOnUiThread(() -> {
                    busy = false;
                    activity.event(Muse.json("kind", "backupError",
                        "message", "Gagal menyiapkan avatar backup."));
                });
            }
        });
    }

    void cancel() {
        clearImportStaging();
    }

    void close() {
        exportStaging.clear();
        clearImportStaging();
        io.shutdownNow();
    }

    private void clearImportStaging() {
        pendingImportId = null;
        pendingEncrypted = null;
        pendingExportedAt = "";
        pendingWasEncrypted = false;
        pendingPayload = null;
    }

    private byte[] readBounded(Uri uri, int maxBytes) throws IOException, BackupPolicy.ValidationException {
        try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("Tidak dapat membuka berkas.");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > maxBytes) {
                    throw new BackupPolicy.ValidationException("Ukuran berkas backup melebihi batas 5 MB.");
                }
                out.write(buf, 0, n);
            }
            if (total == 0) {
                throw new BackupPolicy.ValidationException("Berkas backup kosong.");
            }
            return out.toByteArray();
        }
    }

    private String reencodeSafeAvatar(byte[] webpBytes) {
        if (!BackupPolicy.isValidWebp(webpBytes)) return null;
        try {
            ImageDecoder.Source src = ImageDecoder.createSource(ByteBuffer.wrap(webpBytes));
            Bitmap picture = ImageDecoder.decodeBitmap(src, (decoder, info, source) -> {
                int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                if (w <= 0 || h <= 0 || w > 4096 || h > 4096) throw new IllegalArgumentException();
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                float scale = Math.min(1f, 512f / Math.max(w, h));
                decoder.setTargetSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
            });
            int w = picture.getWidth(), h = picture.getHeight(), side = Math.min(w, h);
            Bitmap crop = Bitmap.createBitmap(picture, (w - side) / 2, (h - side) / 2, side, side);
            Bitmap thumb = Bitmap.createScaledBitmap(crop, 192, 192, true);
            String name = "avatar-" + UUID.randomUUID() + ".webp";
            try (OutputStream out = activity.openFileOutput(name, Context.MODE_PRIVATE)) {
                if (!thumb.compress(Bitmap.CompressFormat.WEBP, 90, out)) {
                    activity.deleteFile(name);
                    return null;
                }
            }
            return name;
        } catch (Exception ignored) {
            return null;
        }
    }

    private byte[] readLocalAvatar(String filename) {
        try (InputStream in = activity.openFileInput(filename)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > BackupPolicy.MAX_AVATAR_BYTES) return null;
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } catch (IOException ignored) {
            return null;
        }
    }

    private static BackupJson.Obj wrapObj(JSONObject json) {
        return json == null ? null : new AndroidJsonObj(json);
    }

    private static Object wrapValue(Object val) {
        if (val instanceof JSONObject o) return new AndroidJsonObj(o);
        if (val instanceof JSONArray a) return new AndroidJsonArr(a);
        return val;
    }

    private static final class AndroidJsonObj implements BackupJson.Obj {
        private final JSONObject raw;
        AndroidJsonObj(JSONObject raw) { this.raw = raw; }
        @Override public int length() { return raw.length(); }
        @Override public boolean has(String key) { return raw.has(key); }
        @Override public boolean isNull(String key) { return raw.isNull(key); }
        @Override public Object opt(String key) { return wrapValue(raw.opt(key)); }
        @Override public Iterable<String> keys() {
            return () -> new Iterator<>() {
                private final Iterator<String> it = raw.keys();
                @Override public boolean hasNext() { return it.hasNext(); }
                @Override public String next() { return it.next(); }
            };
        }
    }

    private static final class AndroidJsonArr implements BackupJson.Arr {
        private final JSONArray raw;
        AndroidJsonArr(JSONArray raw) { this.raw = raw; }
        @Override public int length() { return raw.length(); }
        @Override public Object opt(int index) { return wrapValue(raw.opt(index)); }
    }

    private static JSONObject serializePayload(BackupPolicy.BackupPayload payload) throws JSONException {
        JSONObject root = serializePayloadWithoutAvatars(payload);
        if (!payload.avatars.isEmpty()) {
            JSONObject avObj = new JSONObject();
            for (Map.Entry<String, byte[]> e : payload.avatars.entrySet()) {
                avObj.put(e.getKey(), Base64.encodeToString(e.getValue(), Base64.NO_WRAP));
            }
            root.put("avatars", avObj);
        }
        return root;
    }

    private static JSONObject serializePayloadWithoutAvatars(BackupPolicy.BackupPayload payload) throws JSONException {
        JSONObject rulesObj = new JSONObject();
        for (Map.Entry<String, Boolean> e : payload.settings.rules.entrySet()) {
            rulesObj.put(e.getKey(), e.getValue());
        }
        JSONObject setObj = new JSONObject()
            .put("name", payload.settings.name)
            .put("dark", payload.settings.dark)
            .put("view", payload.settings.view)
            .put("panels", payload.settings.panels)
            .put("notifyDone", payload.settings.notifyDone)
            .put("snippets", payload.settings.snippets)
            .put("autoApprove", false)
            .put("rules", rulesObj);

        JSONArray accArr = new JSONArray();
        for (BackupPolicy.AccountData a : payload.accounts) {
            accArr.put(new JSONObject()
                .put("id", a.id)
                .put("name", a.name)
                .put("email", a.email)
                .put("pic", a.pic)
                .put("photo", a.photo));
        }

        JSONArray watchedArr = new JSONArray();
        for (Integer id : payload.watched) watchedArr.put(id);

        JSONArray skillsArr = new JSONArray();
        for (BackupPolicy.SkillData s : payload.skills) {
            JSONArray links = new JSONArray();
            for (Integer lid : s.links) links.put(lid);
            skillsArr.put(new JSONObject()
                .put("name", s.name)
                .put("text", s.text)
                .put("from", s.from)
                .put("links", links)
                .put("revision", s.revision));
        }

        return new JSONObject()
            .put("settings", setObj)
            .put("accounts", accArr)
            .put("watched", watchedArr)
            .put("skills", skillsArr);
    }

    private static JSONObject buildPreviewEvent(String importId, BackupPolicy.BackupPayload payload,
                                                List<String> fileActiveRules, boolean encrypted,
                                                String exportedAt) throws JSONException {
        JSONArray names = new JSONArray();
        JSONArray accountDetails = new JSONArray();
        int accPreviewLimit = Math.min(10, payload.accounts.size());
        for (int i = 0; i < accPreviewLimit; i++) {
            BackupPolicy.AccountData a = payload.accounts.get(i);
            names.put(a.name);
            accountDetails.put(new JSONObject()
                .put("name", a.name)
                .put("email", a.email));
        }
        JSONArray skillNames = new JSONArray();
        int skillPreviewLimit = Math.min(10, payload.skills.size());
        for (int i = 0; i < skillPreviewLimit; i++) {
            skillNames.put(payload.skills.get(i).name);
        }
        JSONObject settingsSummary = new JSONObject()
            .put("name", payload.settings.name)
            .put("dark", payload.settings.dark)
            .put("view", payload.settings.view)
            .put("panels", payload.settings.panels)
            .put("notifyDone", payload.settings.notifyDone)
            .put("snippets", payload.settings.snippets);
        JSONArray activeRulesArr = new JSONArray();
        if (fileActiveRules != null) {
            for (String r : fileActiveRules) activeRulesArr.put(r);
        }
        return new JSONObject()
            .put("kind", "backupPreview")
            .put("importId", importId)
            .put("encrypted", encrypted)
            .put("exportedAt", exportedAt)
            .put("accountsCount", payload.accounts.size())
            .put("skillsCount", payload.skills.size())
            .put("avatarsCount", payload.avatars.size())
            .put("accountNames", names)
            .put("accounts", accountDetails)
            .put("skillNames", skillNames)
            .put("settings", settingsSummary)
            .put("fileActiveRules", activeRulesArr);
    }

    private static String isoNowUtc() {
        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        df.setTimeZone(TimeZone.getTimeZone("UTC"));
        return df.format(new Date());
    }
}
