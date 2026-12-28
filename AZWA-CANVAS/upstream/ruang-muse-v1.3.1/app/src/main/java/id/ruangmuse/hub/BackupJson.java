package id.ruangmuse.hub;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Pure strict JSON parsing for backup envelopes and payloads.
 * Enforces:
 * - Exact JSON types on envelope headers (no string/float coercion)
 * - Crypto metadata validation (base64 + salt/IV/ciphertext length) prior to password prompt
 * - Array/object length cap checks BEFORE looping or base64 decoding (anti-DoS)
 */
final class BackupJson {
    interface Obj {
        int length();
        boolean has(String key);
        boolean isNull(String key);
        Object opt(String key);
        Iterable<String> keys();
    }

    interface Arr {
        int length();
        Object opt(int index);
    }

    @FunctionalInterface
    interface AvatarReader {
        byte[] read(String filename);
    }

    @FunctionalInterface
    interface Base64Decoder {
        byte[] decode(String b64);
    }

    static final class ParsedEnvelope {
        final boolean encrypted;
        final String exportedAt;
        final BackupCrypto.EncryptedEnvelope encryptedEnvelope;
        final Obj dataObj;

        ParsedEnvelope(boolean encrypted, String exportedAt,
                       BackupCrypto.EncryptedEnvelope encryptedEnvelope, Obj dataObj) {
            this.encrypted = encrypted;
            this.exportedAt = exportedAt;
            this.encryptedEnvelope = encryptedEnvelope;
            this.dataObj = dataObj;
        }
    }

    static final class ParsedPayload {
        final BackupPolicy.BackupPayload payload;
        final List<String> fileActiveRules;
        final int failedLocalAvatars;

        ParsedPayload(BackupPolicy.BackupPayload payload, List<String> fileActiveRules, int failedLocalAvatars) {
            this.payload = payload;
            this.fileActiveRules = Collections.unmodifiableList(fileActiveRules);
            this.failedLocalAvatars = failedLocalAvatars;
        }
    }

    private BackupJson() {}

    static ParsedEnvelope parseEnvelope(Obj env) throws BackupPolicy.ValidationException {
        if (env == null) {
            throw new BackupPolicy.ValidationException("Format berkas backup tidak valid.");
        }
        String format = strictString(env, "format", false);
        int version = strictIntRequired(env, "version");
        BackupPolicy.validateEnvelopeHeader(format, version);

        String exportedAt = "";
        if (env.has("exportedAt") && !env.isNull("exportedAt")) {
            String rawDate = strictString(env, "exportedAt", true);
            if (rawDate.length() <= 40 && !BackupPolicy.hasForbiddenNameChars(rawDate)) {
                exportedAt = rawDate;
            }
        }

        boolean encrypted = strictBoolRequired(env, "encrypted");
        if (encrypted) {
            Obj kdf = strictObj(env, "kdf", "Metadata KDF backup tidak lengkap.");
            Obj cipher = strictObj(env, "cipher", "Metadata cipher backup tidak lengkap.");
            String ciphertext = strictString(env, "ciphertext", false);

            String kdfName = strictString(kdf, "name", false);
            int iterations = strictIntRequired(kdf, "iterations");
            int keyLength = strictIntRequired(kdf, "keyLength");
            String salt = strictString(kdf, "salt", false);

            String cipherName = strictString(cipher, "name", false);
            String iv = strictString(cipher, "iv", false);
            int tagLength = strictIntRequired(cipher, "tagLength");

            BackupCrypto.EncryptedEnvelope encEnv = new BackupCrypto.EncryptedEnvelope(
                kdfName, iterations, keyLength, salt, cipherName, iv, tagLength, ciphertext
            );
            try {
                BackupCrypto.validateEnvelopeMetadata(encEnv);
            } catch (IllegalArgumentException ex) {
                throw new BackupPolicy.ValidationException(ex.getMessage());
            }
            return new ParsedEnvelope(true, exportedAt, encEnv, null);
        }

        Obj dataObj = strictObj(env, "data", "Bagian data backup tidak ditemukan.");
        return new ParsedEnvelope(false, exportedAt, null, dataObj);
    }

    static ParsedPayload parsePayload(Obj obj, boolean loadLocalAvatars,
                                      AvatarReader localReader, Base64Decoder b64Decoder)
            throws BackupPolicy.ValidationException {
        if (obj == null) throw new BackupPolicy.ValidationException("Isi backup tidak valid.");
        Obj setObj = strictObj(obj, "settings", "Pengaturan backup tidak ditemukan.");

        String displayName = strictString(setObj, "name", true);
        boolean dark = strictBool(setObj, "dark", false);
        String view = strictString(setObj, "view", false);
        int panels = strictInt(setObj, "panels", -1);
        boolean notifyDone = strictBool(setObj, "notifyDone", false);
        boolean snippets = strictBool(setObj, "snippets", false);

        Map<String, Boolean> rules = new LinkedHashMap<>();
        List<String> fileActiveRules = new ArrayList<>();
        if (setObj.has("rules") && !setObj.isNull("rules")) {
            Obj rulesObj = strictObj(setObj, "rules", "Format aturan backup tidak valid.");
            if (rulesObj.length() > BackupPolicy.ALLOWED_RULES.size()) {
                throw new BackupPolicy.ValidationException("Jumlah aturan Auto Approve melebihi batas.");
            }
            for (String k : rulesObj.keys()) {
                Object v = rulesObj.opt(k);
                if (!(v instanceof Boolean b)) {
                    throw new BackupPolicy.ValidationException("Nilai aturan harus boolean.");
                }
                rules.put(k, b);
                if (b && BackupPolicy.ALLOWED_RULES.contains(k)) {
                    fileActiveRules.add(k);
                }
            }
        }
        BackupPolicy.SettingsData settings = new BackupPolicy.SettingsData(
            displayName, dark, view, panels, notifyDone, snippets, rules
        );

        Arr accArr = strictArr(obj, "accounts", "Daftar akun backup tidak ditemukan.");
        if (accArr.length() > BackupPolicy.MAX_ACCOUNTS) {
            throw new BackupPolicy.ValidationException(
                "Jumlah akun melebihi batas maksimal (" + BackupPolicy.MAX_ACCOUNTS + ")."
            );
        }
        List<BackupPolicy.AccountData> accounts = new ArrayList<>(accArr.length());
        Set<String> referencedPhotos = new HashSet<>();
        for (int i = 0; i < accArr.length(); i++) {
            Object rawAcc = accArr.opt(i);
            if (!(rawAcc instanceof Obj a)) {
                throw new BackupPolicy.ValidationException("Entri akun tidak valid.");
            }
            int id = strictInt(a, "id", -1);
            String name = strictString(a, "name", false);
            String email = a.has("email") && !a.isNull("email") ? strictString(a, "email", true) : "";
            int pic = strictInt(a, "pic", -1);
            String photo = a.has("photo") && !a.isNull("photo") ? strictString(a, "photo", true) : "";
            if (!photo.isEmpty() && BackupPolicy.isSafeAvatarFilename(photo)) {
                referencedPhotos.add(photo);
            }
            accounts.add(new BackupPolicy.AccountData(id, name, email, pic, photo));
        }

        List<Integer> watched = new ArrayList<>();
        if (obj.has("watched") && !obj.isNull("watched")) {
            Arr wArr = strictArr(obj, "watched", "Daftar pantau backup tidak valid.");
            if (wArr.length() > BackupPolicy.MAX_WATCHED) {
                throw new BackupPolicy.ValidationException(
                    "Daftar pantau melebihi batas maksimal (" + BackupPolicy.MAX_WATCHED + ")."
                );
            }
            for (int i = 0; i < wArr.length(); i++) {
                watched.add(strictArrayInt(wArr, i));
            }
        }

        List<BackupPolicy.SkillData> skills = new ArrayList<>();
        if (obj.has("skills") && !obj.isNull("skills")) {
            Arr sArr = strictArr(obj, "skills", "Daftar Skill backup tidak valid.");
            if (sArr.length() > BackupPolicy.MAX_SKILLS) {
                throw new BackupPolicy.ValidationException(
                    "Jumlah Skill melebihi batas maksimal (" + BackupPolicy.MAX_SKILLS + ")."
                );
            }
            for (int i = 0; i < sArr.length(); i++) {
                Object rawSkill = sArr.opt(i);
                if (!(rawSkill instanceof Obj s)) {
                    throw new BackupPolicy.ValidationException("Entri Skill tidak valid.");
                }
                String name = strictString(s, "name", false);
                String text = strictString(s, "text", false);
                int from = s.has("from") && !s.isNull("from") ? strictInt(s, "from", -1) : 0;
                int revision = s.has("revision") && !s.isNull("revision") ? strictInt(s, "revision", -1) : 1;
                List<Integer> links = new ArrayList<>();
                if (s.has("links") && !s.isNull("links")) {
                    Arr lArr = strictArr(s, "links", "Tautan Skill tidak valid.");
                    if (lArr.length() > BackupPolicy.MAX_ACCOUNTS) {
                        throw new BackupPolicy.ValidationException("Tautan Skill melebihi batas akun.");
                    }
                    for (int j = 0; j < lArr.length(); j++) {
                        links.add(strictArrayInt(lArr, j));
                    }
                }
                skills.add(new BackupPolicy.SkillData(name, text, from, links, revision));
            }
        }

        Map<String, byte[]> avatars = new LinkedHashMap<>();
        int failedLocalAvatars = 0;
        if (loadLocalAvatars) {
            Set<String> attempted = new HashSet<>();
            for (BackupPolicy.AccountData a : accounts) {
                if (a.photo != null && !a.photo.isEmpty() && BackupPolicy.isSafeAvatarFilename(a.photo)
                    && attempted.add(a.photo)) {
                    byte[] localBytes = localReader != null ? localReader.read(a.photo) : null;
                    if (localBytes != null && BackupPolicy.isValidWebp(localBytes)) {
                        avatars.put(a.photo, localBytes);
                    } else {
                        failedLocalAvatars++;
                    }
                }
            }
        } else if (obj.has("avatars") && !obj.isNull("avatars")) {
            Obj avObj = strictObj(obj, "avatars", "Format lampiran avatar tidak valid.");
            if (avObj.length() > BackupPolicy.MAX_ACCOUNTS) {
                throw new BackupPolicy.ValidationException("Jumlah lampiran avatar melebihi batas.");
            }
            int maxB64Len = (BackupPolicy.MAX_AVATAR_BYTES * 4) / 3 + 16;
            for (String fname : avObj.keys()) {
                if (!BackupPolicy.isSafeAvatarFilename(fname)) {
                    throw new BackupPolicy.ValidationException("Nama berkas lampiran avatar tidak aman ditolak.");
                }
                if (!referencedPhotos.contains(fname)) {
                    throw new BackupPolicy.ValidationException("Lampiran avatar tidak direferensikan oleh akun mana pun.");
                }
                Object val = avObj.opt(fname);
                if (!(val instanceof String b64)) {
                    throw new BackupPolicy.ValidationException("Data lampiran avatar harus teks base64.");
                }
                if (b64.isEmpty() || b64.length() > maxB64Len) {
                    throw new BackupPolicy.ValidationException("Ukuran lampiran avatar melebihi batas.");
                }
                try {
                    byte[] decoded = b64Decoder.decode(b64);
                    if (!BackupPolicy.isValidWebp(decoded)) {
                        throw new BackupPolicy.ValidationException("Data gambar avatar bukan WebP valid atau terlalu besar.");
                    }
                    avatars.put(fname, decoded);
                } catch (IllegalArgumentException ex) {
                    throw new BackupPolicy.ValidationException("Data base64 lampiran avatar tidak valid.");
                }
            }
        }

        BackupPolicy.BackupPayload payload = new BackupPolicy.BackupPayload(
            settings, accounts, watched, skills, avatars
        );
        return new ParsedPayload(payload, fileActiveRules, failedLocalAvatars);
    }

    private static Obj strictObj(Obj parent, String key, String errMsg) throws BackupPolicy.ValidationException {
        if (!parent.has(key) || parent.isNull(key)) {
            throw new BackupPolicy.ValidationException(errMsg);
        }
        Object val = parent.opt(key);
        if (!(val instanceof Obj o)) {
            throw new BackupPolicy.ValidationException(errMsg);
        }
        return o;
    }

    private static Arr strictArr(Obj parent, String key, String errMsg) throws BackupPolicy.ValidationException {
        if (!parent.has(key) || parent.isNull(key)) {
            throw new BackupPolicy.ValidationException(errMsg);
        }
        Object val = parent.opt(key);
        if (!(val instanceof Arr a)) {
            throw new BackupPolicy.ValidationException(errMsg);
        }
        return a;
    }

    private static String strictString(Obj obj, String key, boolean allowEmpty)
            throws BackupPolicy.ValidationException {
        Object val = obj.opt(key);
        if (!(val instanceof String s)) {
            if (allowEmpty && (!obj.has(key) || obj.isNull(key))) return "";
            throw new BackupPolicy.ValidationException("Field '" + key + "' harus berupa teks.");
        }
        if (!allowEmpty && s.isEmpty()) {
            throw new BackupPolicy.ValidationException("Field '" + key + "' tidak boleh kosong.");
        }
        return s;
    }

    private static boolean strictBoolRequired(Obj obj, String key) throws BackupPolicy.ValidationException {
        if (!obj.has(key) || obj.isNull(key)) {
            throw new BackupPolicy.ValidationException("Field '" + key + "' wajib ada dan berupa boolean.");
        }
        Object val = obj.opt(key);
        if (!(val instanceof Boolean b)) {
            throw new BackupPolicy.ValidationException("Field '" + key + "' harus boolean.");
        }
        return b;
    }

    private static boolean strictBool(Obj obj, String key, boolean fallback)
            throws BackupPolicy.ValidationException {
        if (!obj.has(key) || obj.isNull(key)) return fallback;
        Object val = obj.opt(key);
        if (!(val instanceof Boolean b)) {
            throw new BackupPolicy.ValidationException("Field '" + key + "' harus boolean.");
        }
        return b;
    }

    private static int strictIntRequired(Obj obj, String key) throws BackupPolicy.ValidationException {
        if (!obj.has(key) || obj.isNull(key)) {
            throw new BackupPolicy.ValidationException("Field '" + key + "' wajib ada dan berupa bilangan bulat.");
        }
        return asExactInt(obj.opt(key), "Field '" + key + "' harus bilangan bulat.");
    }

    private static int strictInt(Obj obj, String key, int fallback)
            throws BackupPolicy.ValidationException {
        if (!obj.has(key) || obj.isNull(key)) return fallback;
        return asExactInt(obj.opt(key), "Field '" + key + "' harus bilangan bulat.");
    }

    private static int strictArrayInt(Arr arr, int index) throws BackupPolicy.ValidationException {
        return asExactInt(arr.opt(index), "Daftar ID harus berisi bilangan bulat.");
    }

    private static int asExactInt(Object val, String errMsg) throws BackupPolicy.ValidationException {
        if (val instanceof Integer i) return i;
        if (val instanceof Long l && l >= Integer.MIN_VALUE && l <= Integer.MAX_VALUE) return l.intValue();
        throw new BackupPolicy.ValidationException(errMsg);
    }
}
