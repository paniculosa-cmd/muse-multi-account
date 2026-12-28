package id.ruangmuse.hub;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;

/**
 * Pure staging and write helper for backup exports.
 * Ensures staged bytes are transferred by ownership (never aliased and wiped
 * before writing) and that the output stream is fully closed before reporting success.
 */
final class BackupExportStaging {
    @FunctionalInterface
    interface OutputOpener {
        OutputStream open() throws IOException;
    }

    static final class Staged {
        final byte[] bytes;
        final boolean encrypted;
        final String warningNote;

        Staged(byte[] bytes, boolean encrypted, String warningNote) {
            this.bytes = bytes;
            this.encrypted = encrypted;
            this.warningNote = warningNote == null ? "" : warningNote;
        }

        void wipe() {
            if (bytes != null) {
                Arrays.fill(bytes, (byte) 0);
            }
        }
    }

    private byte[] stagedBytes;
    private boolean stagedEncrypted;
    private String stagedWarningNote = "";

    synchronized void stage(byte[] bytes, boolean encrypted, String warningNote) {
        clear();
        this.stagedBytes = bytes;
        this.stagedEncrypted = encrypted;
        this.stagedWarningNote = warningNote == null ? "" : warningNote;
    }

    /**
     * Transfers ownership of the staged byte array to the caller without zeroing it.
     * Subsequent calls to clear() will not affect the returned Staged buffer.
     */
    synchronized Staged take() {
        if (stagedBytes == null) {
            stagedEncrypted = false;
            stagedWarningNote = "";
            return null;
        }
        Staged out = new Staged(stagedBytes, stagedEncrypted, stagedWarningNote);
        stagedBytes = null;
        stagedEncrypted = false;
        stagedWarningNote = "";
        return out;
    }

    synchronized void clear() {
        if (stagedBytes != null) {
            Arrays.fill(stagedBytes, (byte) 0);
            stagedBytes = null;
        }
        stagedEncrypted = false;
        stagedWarningNote = "";
    }

    /**
     * Writes bytes to the opened stream, flushes, and closes the stream via try-with-resources
     * BEFORE returning. Always wipes the caller buffer in finally.
     */
    static void writeCloseAndWipe(OutputOpener opener, byte[] bytes) throws IOException {
        if (bytes == null || bytes.length == 0) {
            throw new IOException("Data backup kosong.");
        }
        try {
            try (OutputStream out = opener.open()) {
                if (out == null) {
                    throw new IOException("Tidak dapat menulis ke lokasi terpilih.");
                }
                out.write(bytes);
                out.flush();
            }
        } finally {
            Arrays.fill(bytes, (byte) 0);
        }
    }
}
