package id.ruangmuse.hub;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Pure schema validation for Ruang Muse backup files.
 * Enforces strict bounds on account count, field lengths, safe avatar filenames,
 * WebP payloads, bidi/Cf rejection, email validation, and guarantees Auto Approve
 * and imported rules are always disabled on import.
 */
final class BackupPolicy {
    static final String FORMAT = "ruang-muse-backup";
    static final int VERSION = 1;
    static final int MAX_BACKUP_BYTES = 5 * 1024 * 1024;
    static final int MAX_ACCOUNTS = 50;
    static final int MAX_SKILLS = 100;
    static final int MAX_WATCHED = 4;
    static final int MAX_DISPLAY_NAME = 32;
    static final int MAX_ACCOUNT_NAME = 32;
    static final int MAX_ACCOUNT_EMAIL = 90;
    static final int MAX_SKILL_NAME = 50;
    static final int MAX_SKILL_TEXT = 35_000;
    static final int MAX_AVATAR_BYTES = 128 * 1024;
    static final int MAX_REVISION = 100_000;
    static final Set<String> ALLOWED_RULES = Set.of("time", "weather", "math");
    static final List<String> ORDERED_RULES = List.of("time", "weather", "math");

    private static final Pattern SAFE_AVATAR = Pattern.compile(
        "^avatar-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.webp$"
    );
    private static final Pattern EMAIL_LOCAL = Pattern.compile("^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$");
    private static final Pattern EMAIL_LABEL = Pattern.compile("^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$");
    private static final Pattern EMAIL_TLD = Pattern.compile("^[A-Za-z]{2,63}$");

    static final class ValidationException extends Exception {
        ValidationException(String message) {
            super(message);
        }
    }

    static final class ExportWarnings {
        final int droppedAccounts;
        final int droppedSkills;
        final int droppedWatched;
        final int truncatedFields;
        final int failedAvatars;

        ExportWarnings(int droppedAccounts, int droppedSkills, int droppedWatched,
                       int truncatedFields, int failedAvatars) {
            this.droppedAccounts = Math.max(0, droppedAccounts);
            this.droppedSkills = Math.max(0, droppedSkills);
            this.droppedWatched = Math.max(0, droppedWatched);
            this.truncatedFields = Math.max(0, truncatedFields);
            this.failedAvatars = Math.max(0, failedAvatars);
        }

        boolean hasAny() {
            return droppedAccounts > 0 || droppedSkills > 0 || droppedWatched > 0
                || truncatedFields > 0 || failedAvatars > 0;
        }

        String summaryNote() {
            if (!hasAny()) return "";
            List<String> parts = new ArrayList<>();
            if (droppedAccounts > 0) parts.add(droppedAccounts + " akun tidak ikut (>50)");
            if (droppedSkills > 0) parts.add(droppedSkills + " Skill tidak ikut (>100)");
            if (droppedWatched > 0) parts.add(droppedWatched + " pantau tidak ikut (>4)");
            if (truncatedFields > 0) parts.add(truncatedFields + " teks dipotong sesuai batas");
            if (failedAvatars > 0) parts.add(failedAvatars + " avatar lokal gagal dimuat");
            return " Catatan: " + String.join(", ", parts) + ".";
        }
    }

    static final class SettingsData {
        final String name;
        final boolean dark;
        final String view;
        final int panels;
        final boolean notifyDone;
        final boolean snippets;
        final boolean autoApprove; // Always forced false
        final Map<String, Boolean> rules;

        SettingsData(String name, boolean dark, String view, int panels,
                     boolean notifyDone, boolean snippets, Map<String, Boolean> rules) {
            this.name = name;
            this.dark = dark;
            this.view = view;
            this.panels = panels;
            this.notifyDone = notifyDone;
            this.snippets = snippets;
            this.autoApprove = false;
            this.rules = rules;
        }
    }

    static final class AccountData {
        final int id;
        final String name;
        final String email;
        final int pic;
        final String photo;

        AccountData(int id, String name, String email, int pic, String photo) {
            this.id = id;
            this.name = name;
            this.email = email;
            this.pic = pic;
            this.photo = photo;
        }
    }

    static final class SkillData {
        final String name;
        final String text;
        final int from;
        final List<Integer> links;
        final int revision;

        SkillData(String name, String text, int from, List<Integer> links, int revision) {
            this.name = name;
            this.text = text;
            this.from = from;
            this.links = links;
            this.revision = revision;
        }
    }

    static final class BackupPayload {
        final SettingsData settings;
        final List<AccountData> accounts;
        final List<Integer> watched;
        final List<SkillData> skills;
        final Map<String, byte[]> avatars;

        BackupPayload(SettingsData settings, List<AccountData> accounts,
                      List<Integer> watched, List<SkillData> skills,
                      Map<String, byte[]> avatars) {
            this.settings = settings;
            this.accounts = accounts;
            this.watched = watched;
            this.skills = skills;
            this.avatars = avatars;
        }
    }

    private BackupPolicy() {}

    static boolean isSafeAvatarFilename(String name) {
        return name != null && SAFE_AVATAR.matcher(name).matches();
    }

    static boolean isValidWebp(byte[] data) {
        if (data == null || data.length < 12 || data.length > MAX_AVATAR_BYTES) return false;
        return data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F'
            && data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P';
    }

    static boolean hasControlChars(String s) {
        if (s == null) return false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f) return true;
        }
        return false;
    }

    static boolean hasBidiOrFormatChars(String s) {
        if (s == null) return false;
        for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            if (Character.getType(cp) == Character.FORMAT
                || (cp >= 0x200B && cp <= 0x200F)
                || (cp >= 0x202A && cp <= 0x202E)
                || (cp >= 0x2060 && cp <= 0x206F)
                || cp == 0xFEFF
                || cp == 0x061C
                || cp == 0x00AD) {
                return true;
            }
            i += Character.charCount(cp);
        }
        return false;
    }

    static boolean hasForbiddenNameChars(String s) {
        return hasControlChars(s) || hasBidiOrFormatChars(s);
    }

    static boolean isValidEmail(String email) {
        if (email == null || email.isEmpty() || email.length() > MAX_ACCOUNT_EMAIL) return false;
        if (hasForbiddenNameChars(email)) return false;
        int at = email.indexOf('@');
        if (at <= 0 || at != email.lastIndexOf('@') || at >= email.length() - 3) return false;
        String local = email.substring(0, at);
        String domain = email.substring(at + 1);
        if (local.startsWith(".") || local.endsWith(".") || local.contains("..")) return false;
        if (!EMAIL_LOCAL.matcher(local).matches()) return false;
        String[] labels = domain.split("\\.", -1);
        if (labels.length < 2) return false;
        for (String label : labels) {
            if (!EMAIL_LABEL.matcher(label).matches()) return false;
        }
        return EMAIL_TLD.matcher(labels[labels.length - 1]).matches();
    }

    static boolean hasNul(String s) {
        return s != null && s.indexOf('\0') >= 0;
    }

    static void validateEnvelopeHeader(String format, int version) throws ValidationException {
        if (!FORMAT.equals(format)) {
            throw new ValidationException("Format berkas backup tidak dikenali.");
        }
        if (version != VERSION) {
            throw new ValidationException("Versi berkas backup (" + version + ") tidak didukung.");
        }
    }

    /**
     * Validates a backup payload for import (always resets all Auto Approve rules to false).
     */
    static BackupPayload validate(BackupPayload raw) throws ValidationException {
        return validate(raw, true);
    }

    /**
     * Validates a backup payload for export (preserves valid boolean rule flags in exported file).
     */
    static BackupPayload validateForExport(BackupPayload raw) throws ValidationException {
        return validate(raw, false);
    }

    static BackupPayload validate(BackupPayload raw, boolean resetRulesToFalse) throws ValidationException {
        if (raw == null) throw new ValidationException("Isi backup kosong.");
        if (raw.accounts == null) throw new ValidationException("Daftar akun pada backup tidak valid.");
        if (raw.accounts.size() > MAX_ACCOUNTS) {
            throw new ValidationException("Jumlah akun melebihi batas maksimal (" + MAX_ACCOUNTS + ").");
        }

        List<AccountData> accounts = new ArrayList<>(raw.accounts.size());
        Set<Integer> accountIds = new HashSet<>();
        Set<String> emails = new HashSet<>();
        Set<String> referencedPhotos = new HashSet<>();

        for (int i = 0; i < raw.accounts.size(); i++) {
            AccountData a = raw.accounts.get(i);
            if (a == null) throw new ValidationException("Entri akun ke-" + (i + 1) + " tidak valid.");
            if (a.id <= 0 || a.id > 1_000_000) {
                throw new ValidationException("ID akun ke-" + (i + 1) + " tidak valid.");
            }
            if (!accountIds.add(a.id)) {
                throw new ValidationException("Ditemukan ID akun duplikat dalam backup.");
            }
            if (a.name == null || hasForbiddenNameChars(a.name)) {
                throw new ValidationException("Nama akun ke-" + (i + 1) + " mengandung karakter tidak valid.");
            }
            String trimmedName = a.name.trim();
            if (trimmedName.isEmpty() || trimmedName.length() > MAX_ACCOUNT_NAME) {
                throw new ValidationException("Panjang nama akun harus 1-" + MAX_ACCOUNT_NAME + " karakter.");
            }
            String email = a.email == null ? "" : a.email.trim();
            if (!email.isEmpty() && !isValidEmail(email)) {
                throw new ValidationException("Format email akun ke-" + (i + 1) + " tidak valid.");
            }
            if (!email.isEmpty() && !emails.add(email.toLowerCase(Locale.ROOT))) {
                throw new ValidationException("Ditemukan email akun duplikat dalam backup.");
            }
            if (a.pic < 1 || a.pic > 6) {
                throw new ValidationException("Pilihan avatar bawaan akun ke-" + (i + 1) + " tidak valid.");
            }
            String photo = a.photo == null ? "" : a.photo;
            if (!photo.isEmpty()) {
                if (!isSafeAvatarFilename(photo)) {
                    throw new ValidationException("Nama berkas avatar tidak aman ditolak.");
                }
                referencedPhotos.add(photo);
            }
            accounts.add(new AccountData(a.id, trimmedName, email, a.pic, photo));
        }

        List<Integer> watched = new ArrayList<>();
        if (raw.watched != null) {
            if (raw.watched.size() > MAX_WATCHED) {
                throw new ValidationException("Daftar pantau melebihi batas maksimal (" + MAX_WATCHED + ").");
            }
            Set<Integer> seenWatched = new HashSet<>();
            for (Integer id : raw.watched) {
                if (id == null || !accountIds.contains(id)) {
                    throw new ValidationException("Daftar pantau merujuk akun yang tidak ada.");
                }
                if (seenWatched.add(id)) watched.add(id);
            }
        }

        List<SkillData> skills = new ArrayList<>();
        if (raw.skills != null) {
            if (raw.skills.size() > MAX_SKILLS) {
                throw new ValidationException("Jumlah Skill melebihi batas maksimal (" + MAX_SKILLS + ").");
            }
            for (int i = 0; i < raw.skills.size(); i++) {
                SkillData s = raw.skills.get(i);
                if (s == null) throw new ValidationException("Entri Skill ke-" + (i + 1) + " tidak valid.");
                if (s.name == null || hasForbiddenNameChars(s.name)) {
                    throw new ValidationException("Nama Skill ke-" + (i + 1) + " mengandung karakter tidak valid.");
                }
                String sName = s.name.trim();
                if (sName.isEmpty() || sName.length() > MAX_SKILL_NAME) {
                    throw new ValidationException("Panjang nama Skill harus 1-" + MAX_SKILL_NAME + " karakter.");
                }
                if (s.text == null || hasNul(s.text)) {
                    throw new ValidationException("Isi Skill ke-" + (i + 1) + " tidak valid.");
                }
                String sText = s.text.trim();
                if (sText.isEmpty() || sText.length() > MAX_SKILL_TEXT) {
                    throw new ValidationException("Panjang isi Skill harus 1-" + MAX_SKILL_TEXT + " karakter.");
                }
                if (s.from != 0 && !accountIds.contains(s.from)) {
                    throw new ValidationException("Sumber Skill ke-" + (i + 1) + " merujuk akun yang tidak ada.");
                }
                if (s.revision < 1 || s.revision > MAX_REVISION) {
                    throw new ValidationException("Nomor revisi Skill ke-" + (i + 1) + " tidak valid.");
                }
                List<Integer> links = new ArrayList<>();
                if (s.links != null) {
                    if (s.links.size() > MAX_ACCOUNTS) {
                        throw new ValidationException("Tautan Skill melebihi batas akun.");
                    }
                    Set<Integer> seenLinks = new HashSet<>();
                    for (Integer lid : s.links) {
                        if (lid == null || !accountIds.contains(lid)) {
                            throw new ValidationException("Tautan Skill merujuk akun yang tidak ada.");
                        }
                        if (lid != s.from && seenLinks.add(lid)) links.add(lid);
                    }
                }
                skills.add(new SkillData(sName, sText, s.from, Collections.unmodifiableList(links), s.revision));
            }
        }

        SettingsData rawSet = raw.settings;
        if (rawSet == null) throw new ValidationException("Bagian pengaturan backup tidak ada.");
        String displayName = rawSet.name == null ? "" : rawSet.name.trim();
        if (displayName.length() > MAX_DISPLAY_NAME || hasForbiddenNameChars(displayName)) {
            throw new ValidationException("Nama tampilan pada pengaturan tidak valid.");
        }
        if (!"grid".equals(rawSet.view) && !"list".equals(rawSet.view)) {
            throw new ValidationException("Mode tampilan pada pengaturan tidak valid.");
        }
        if (rawSet.panels != 2 && rawSet.panels != 4) {
            throw new ValidationException("Jumlah panel pantau harus 2 atau 4.");
        }
        Map<String, Boolean> cleanRules = new LinkedHashMap<>();
        if (rawSet.rules != null) {
            if (rawSet.rules.size() > ALLOWED_RULES.size()) {
                throw new ValidationException("Jumlah aturan Auto Approve melebihi batas.");
            }
            for (Map.Entry<String, Boolean> e : rawSet.rules.entrySet()) {
                if (!ALLOWED_RULES.contains(e.getKey()) || e.getValue() == null) {
                    throw new ValidationException("Aturan Auto Approve tidak dikenali dalam backup.");
                }
                if (!resetRulesToFalse) {
                    cleanRules.put(e.getKey(), e.getValue());
                }
            }
        }
        if (resetRulesToFalse) {
            // Never allow pre-armed rules after backup import.
            for (String k : ORDERED_RULES) {
                cleanRules.put(k, false);
            }
        }
        // Always force autoApprove = false regardless of backup content.
        SettingsData settings = new SettingsData(
            displayName, rawSet.dark, rawSet.view, rawSet.panels,
            rawSet.notifyDone, rawSet.snippets, Collections.unmodifiableMap(cleanRules)
        );

        Map<String, byte[]> avatars = new LinkedHashMap<>();
        if (raw.avatars != null) {
            if (raw.avatars.size() > MAX_ACCOUNTS) {
                throw new ValidationException("Jumlah lampiran avatar melebihi batas.");
            }
            for (Map.Entry<String, byte[]> e : raw.avatars.entrySet()) {
                String fname = e.getKey();
                if (!isSafeAvatarFilename(fname)) {
                    throw new ValidationException("Nama berkas lampiran avatar tidak aman ditolak.");
                }
                if (!referencedPhotos.contains(fname)) {
                    throw new ValidationException("Lampiran avatar tidak direferensikan oleh akun mana pun.");
                }
                byte[] bytes = e.getValue();
                if (!isValidWebp(bytes)) {
                    throw new ValidationException("Data gambar avatar bukan WebP valid atau terlalu besar.");
                }
                avatars.put(fname, bytes);
            }
        }

        return new BackupPayload(
            settings,
            Collections.unmodifiableList(accounts),
            Collections.unmodifiableList(watched),
            Collections.unmodifiableList(skills),
            Collections.unmodifiableMap(avatars)
        );
    }
}
