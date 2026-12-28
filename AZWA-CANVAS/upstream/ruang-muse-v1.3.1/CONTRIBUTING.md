# Kontribusi

Terima kasih mau bantu. Aturannya singkat.

## Sebelum mulai

- Bug biasa dan usulan fitur: buat issue publik. Tulis versi aplikasi, versi Android, langkah reproduksi, hasil yang diharapkan vs yang terjadi.
- Celah keamanan: **jangan** issue publik. Ikuti [SECURITY.md](SECURITY.md).
- Perubahan besar: diskusikan dulu di issue sebelum menulis kode, supaya tidak kerja dua kali.

## Aturan kode

- Perbaikan sekecil mungkin untuk masalahnya. Satu pull request, satu urusan.
- Jangan turunkan pemeriksaan keamanan yang sudah ada: cek tujuan akun/percakapan, cek lampiran persis, dialog situs eksternal, Auto Approve manual untuk tindakan berisiko. Kalau pemeriksaan itu menghalangi fiturmu, bahas di issue, jangan diam-diam dilonggarkan.
- Jangan tambah izin Android baru tanpa alasan kuat yang ditulis di pull request.
- Jangan tambah pelacak, analitik, atau kirim data ke server mana pun. Aplikasi ini lokal.
- Jangan masukkan secret, token, kata sandi, email pribadi, atau data akun asli ke kode, test, dan tangkapan layar. Test pakai data contoh.
- Bahasa antarmuka dan dokumentasi: Bahasa Indonesia sederhana.

## Test

Jalankan test yang ada sebelum kirim pull request, dan tulis hasilnya di pull request.

```sh
npm install --no-save playwright@1.66.1
node tests/dashboard.cjs
node tests/muse.cjs
node tests/audit.cjs
node tests/recovery.cjs
```

Perubahan perilaku penting wajib disertai test baru atau test lama yang diperbarui. Test yang gagal tidak boleh dihapus supaya hijau.

## Lisensi kontribusi

Dengan mengirim pull request, kamu setuju kodemu dirilis di bawah lisensi yang sama dengan repo ini.
