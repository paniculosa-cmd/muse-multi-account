package id.ruangmuse.hub;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Pure Java AES-256-GCM + PBKDF2-HMAC-SHA256 encryption for profile backups.
 * Compatible with Android API 28+ and standard JDK 17+.
 */
final class BackupCrypto {
    static final String KDF_NAME = "PBKDF2WithHmacSHA256";
    static final String CIPHER_NAME = "AES-256-GCM";
    static final int DEFAULT_ITERATIONS = 600_000;
    static final int MIN_ITERATIONS = 100_000;
    static final int MAX_ITERATIONS = 1_000_000;
    static final int MIN_PASSWORD_LENGTH = 10;
    static final int MAX_PASSWORD_LENGTH = 128;
    static final int SALT_BYTES = 16;
    static final int MAX_SALT_BYTES = 64;
    static final int IV_BYTES = 12;
    static final int KEY_BITS = 256;
    static final int TAG_BITS = 128;
    static final int MIN_CIPHERTEXT_BYTES = (TAG_BITS / 8) + 1;
    private static final int MAX_SALT_B64_CHARS = 128;
    private static final int MAX_IV_B64_CHARS = 32;
    private static final int MAX_CIPHERTEXT_B64_CHARS = ((BackupPolicy.MAX_BACKUP_BYTES * 4) / 3) + 64;
    private static final byte[] AAD_V1 = "ruang-muse-backup:v1".getBytes(StandardCharsets.UTF_8);
    private static final SecureRandom RANDOM = new SecureRandom();

    static final class EncryptedEnvelope {
        final String kdfName;
        final int iterations;
        final int keyLength;
        final String saltB64;
        final String cipherName;
        final String ivB64;
        final int tagLength;
        final String ciphertextB64;

        EncryptedEnvelope(String kdfName, int iterations, int keyLength, String saltB64,
                          String cipherName, String ivB64, int tagLength, String ciphertextB64) {
            this.kdfName = kdfName;
            this.iterations = iterations;
            this.keyLength = keyLength;
            this.saltB64 = saltB64;
            this.cipherName = cipherName;
            this.ivB64 = ivB64;
            this.tagLength = tagLength;
            this.ciphertextB64 = ciphertextB64;
        }
    }

    static final class DecodedEnvelope {
        final byte[] salt;
        final byte[] iv;
        final byte[] ciphertext;

        DecodedEnvelope(byte[] salt, byte[] iv, byte[] ciphertext) {
            this.salt = salt;
            this.iv = iv;
            this.ciphertext = ciphertext;
        }
    }

    private BackupCrypto() {}

    static void validatePasswordForEncrypt(char[] password) {
        if (password == null || password.length < MIN_PASSWORD_LENGTH) {
            throw new IllegalArgumentException("Kata sandi minimal " + MIN_PASSWORD_LENGTH + " karakter.");
        }
        if (password.length > MAX_PASSWORD_LENGTH) {
            throw new IllegalArgumentException("Kata sandi maksimal " + MAX_PASSWORD_LENGTH + " karakter.");
        }
        boolean allWhitespace = true;
        for (char c : password) {
            if (!Character.isWhitespace(c)) {
                allWhitespace = false;
                break;
            }
        }
        if (allWhitespace) {
            throw new IllegalArgumentException("Kata sandi tidak boleh hanya berisi spasi.");
        }
    }

    static void validatePasswordForDecrypt(char[] password) {
        if (password == null || password.length == 0) {
            throw new IllegalArgumentException("Kata sandi diperlukan.");
        }
        if (password.length > MAX_PASSWORD_LENGTH) {
            throw new IllegalArgumentException("Kata sandi maksimal " + MAX_PASSWORD_LENGTH + " karakter.");
        }
    }

    static DecodedEnvelope validateEnvelopeMetadata(EncryptedEnvelope env) {
        if (env == null) throw new IllegalArgumentException("Amplop terenkripsi tidak valid.");
        if (!KDF_NAME.equals(env.kdfName)) {
            throw new IllegalArgumentException("Algoritma KDF tidak didukung.");
        }
        if (env.iterations < MIN_ITERATIONS || env.iterations > MAX_ITERATIONS) {
            throw new IllegalArgumentException("Jumlah iterasi KDF tidak valid.");
        }
        if (env.keyLength != KEY_BITS) {
            throw new IllegalArgumentException("Panjang kunci tidak didukung.");
        }
        if (!CIPHER_NAME.equals(env.cipherName)) {
            throw new IllegalArgumentException("Algoritma enkripsi tidak didukung.");
        }
        if (env.tagLength != TAG_BITS) {
            throw new IllegalArgumentException("Panjang tag GCM tidak valid.");
        }
        if (env.saltB64 == null || env.saltB64.isEmpty()
            || env.ivB64 == null || env.ivB64.isEmpty()
            || env.ciphertextB64 == null || env.ciphertextB64.isEmpty()) {
            throw new IllegalArgumentException("Parameter enkripsi tidak lengkap.");
        }
        if (env.saltB64.length() > MAX_SALT_B64_CHARS
            || env.ivB64.length() > MAX_IV_B64_CHARS
            || env.ciphertextB64.length() > MAX_CIPHERTEXT_B64_CHARS) {
            throw new IllegalArgumentException("Ukuran metadata enkripsi melebihi batas.");
        }
        byte[] salt;
        byte[] iv;
        byte[] ciphertext;
        try {
            Base64.Decoder dec = Base64.getDecoder();
            salt = dec.decode(env.saltB64);
            iv = dec.decode(env.ivB64);
            ciphertext = dec.decode(env.ciphertextB64);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Data base64 enkripsi tidak valid.");
        }
        if (salt.length < SALT_BYTES || salt.length > MAX_SALT_BYTES) {
            throw new IllegalArgumentException("Panjang salt tidak valid.");
        }
        if (iv.length != IV_BYTES) {
            throw new IllegalArgumentException("Panjang IV AES-GCM harus 12 byte.");
        }
        if (ciphertext.length < MIN_CIPHERTEXT_BYTES || ciphertext.length > BackupPolicy.MAX_BACKUP_BYTES) {
            throw new IllegalArgumentException("Panjang data terenkripsi tidak valid.");
        }
        return new DecodedEnvelope(salt, iv, ciphertext);
    }

    static EncryptedEnvelope encrypt(byte[] plaintext, char[] password) throws GeneralSecurityException {
        return encrypt(plaintext, password, DEFAULT_ITERATIONS);
    }

    static EncryptedEnvelope encrypt(byte[] plaintext, char[] password, int iterations) throws GeneralSecurityException {
        if (plaintext == null || plaintext.length == 0) {
            throw new IllegalArgumentException("Data backup kosong.");
        }
        validatePasswordForEncrypt(password);
        if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
            throw new IllegalArgumentException("Jumlah iterasi PBKDF2 di luar batas aman.");
        }
        byte[] salt = new byte[SALT_BYTES];
        byte[] iv = new byte[IV_BYTES];
        RANDOM.nextBytes(salt);
        RANDOM.nextBytes(iv);
        byte[] keyBytes = deriveKey(password, salt, iterations, KEY_BITS);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(keyBytes, "AES"), new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(AAD_V1);
            byte[] ciphertext = cipher.doFinal(plaintext);
            Base64.Encoder enc = Base64.getEncoder();
            return new EncryptedEnvelope(
                KDF_NAME,
                iterations,
                KEY_BITS,
                enc.encodeToString(salt),
                CIPHER_NAME,
                enc.encodeToString(iv),
                TAG_BITS,
                enc.encodeToString(ciphertext)
            );
        } finally {
            Arrays.fill(keyBytes, (byte) 0);
        }
    }

    static byte[] decrypt(EncryptedEnvelope env, char[] password) throws GeneralSecurityException {
        validatePasswordForDecrypt(password);
        DecodedEnvelope decoded = validateEnvelopeMetadata(env);
        byte[] keyBytes = deriveKey(password, decoded.salt, env.iterations, env.keyLength);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(keyBytes, "AES"), new GCMParameterSpec(env.tagLength, decoded.iv));
            cipher.updateAAD(AAD_V1);
            return cipher.doFinal(decoded.ciphertext);
        } finally {
            Arrays.fill(keyBytes, (byte) 0);
        }
    }

    private static byte[] deriveKey(char[] password, byte[] salt, int iterations, int keyBits)
            throws GeneralSecurityException {
        PBEKeySpec spec = new PBEKeySpec(password, salt, iterations, keyBits);
        try {
            SecretKeyFactory factory = SecretKeyFactory.getInstance(KDF_NAME);
            return factory.generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
        }
    }
}
