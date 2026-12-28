<div align="center">

# Ruang Muse

**Kelola banyak akun Muse dalam satu aplikasi Android — terbuka, bisa diaudit, tanpa server perantara.**

[![Lisensi: GPL v3](https://img.shields.io/badge/Lisensi-GPLv3-blue.svg)](LICENSE)
[![Rilis](https://img.shields.io/github/v/release/yonschpnks/ruang-muse)](https://github.com/yonschpnks/ruang-muse/releases)
[![Platform](https://img.shields.io/badge/Platform-Android%209%2B-green.svg)](#persyaratan)
[![Izin](https://img.shields.io/badge/Izin-2%20saja-brightgreen.svg)](#izin-android)

[Unduh APK](https://github.com/yonschpnks/ruang-muse/releases/latest) ·
[Fitur](#fitur) ·
[Privasi](#privasi) ·
[Cara Build](#cara-build) ·
[Lapor Celah](SECURITY.md) ·
[Kontribusi](CONTRIBUTING.md)

</div>

---

Ruang Muse adalah aplikasi Android independen untuk mengelola beberapa sesi [muse.ai](https://muse.ai) dalam satu perangkat. Setiap akun berjalan di profil WebView yang terpisah, sehingga sesi login tidak pernah tercampur.

> **Catatan:** Ruang Muse adalah proyek independen. Aplikasi ini bukan produk resmi Muse dan tidak menggunakan kode Muse Hub.

## Kenapa Open Source?

Aplikasi hub sejenis umumnya tertutup kodenya — padahal yang dikelola adalah sesi login dan pesan pengguna. Pengguna diminta percaya begitu saja, tanpa cara memeriksa apa yang aplikasi lakukan di belakang layar.

Ruang Muse mengambil jalan sebaliknya:

- **Kode terbuka penuh.** Siapa pun dapat membaca, mengaudit, dan membangun APK sendiri dari source ini.
- **Tanpa server perantara.** Aplikasi tidak memiliki backend. Semua data tersimpan lokal di perangkat pengguna.
- **Izin minimal.** Hanya dua izin Android, masing-masing dengan alasan yang terdokumentasi.
- **Lisensi GPLv3.** Turunan yang disebar wajib tetap terbuka, sehingga tidak ada versi tertutup dari kode ini.

Menemukan celah keamanan? Laporkan melalui jalur privat di [SECURITY.md](SECURITY.md). Ingin membantu memperbaiki? Baca [CONTRIBUTING.md](CONTRIBUTING.md).

## Fitur

| Fitur | Keterangan |
|---|---|
| **Multi-akun terisolasi** | Setiap akun Muse berjalan di profil WebView terpisah; sesi login tidak tercampur antar-akun. |
| **Mode Pantau** | Beberapa panel akun tampil sekaligus untuk memantau izin yang menunggu dan tugas yang selesai. |
| **Broadcast** | Kirim satu pesan — termasuk lampiran — ke beberapa akun sekaligus, dengan verifikasi tujuan sebelum pengiriman. |
| **Transfer Skill** | Pindahkan skill antar-akun tanpa menyalin manual. |
| **Notifikasi** | Pemberitahuan izin yang menunggu dan tugas selesai. Isi notifikasi hanya label akun lokal, bukan isi pesan. |
| **Auto Approve terbatas** | Persetujuan otomatis hanya untuk kategori aman (cek waktu, cuaca, perhitungan dasar). Pembayaran, penghapusan data, dan kredensial selalu manual. |

## Persyaratan

- Android 9 (API 28) atau lebih baru
- Android System WebView / Chrome versi cukup baru (dibutuhkan untuk profil terpisah)
- Akun Muse yang aktif

## Instalasi

Unduh APK terbaru dari halaman [Releases](https://github.com/yonschpnks/ruang-muse/releases/latest), lalu pasang seperti biasa. Android mungkin meminta izin memasang dari sumber ini — itu normal untuk APK di luar Play Store.

Verifikasi keaslian berkas dengan checksum SHA-256 yang tercantum di setiap rilis:

```sh
sha256sum Ruang-Muse-*.apk
```

## Privasi

Semua data tersimpan **lokal** di penyimpanan privat aplikasi. Tidak ada server kami, tidak ada pelacak, tidak ada analitik. Aplikasi hanya berkomunikasi dengan muse.ai yang dibuka pengguna sendiri.

Yang tersimpan di perangkat:

- Label profil (nama dan email label yang diketik pengguna — bukan kredensial; kata sandi tidak pernah disimpan, login terjadi di halaman muse.ai)
- Pengaturan, tema, pilihan Mode Pantau, Skill, dan keputusan tautan
- Log harian (maks. 3.000 catatan), statistik sesi, dan riwayat hasil Broadcast 30 pengiriman terbaru (waktu, status, jumlah lampiran — **isi pesan tidak disimpan**)
- Cuplikan tugas maks. 110 karakter, hanya bila pengguna mengaktifkan **Pengaturan → Simpan cuplikan tugas** (bawaan: mati)
- Sesi login tiap akun, dikelola Android System WebView di profil masing-masing

Pengaman di manifest: `allowBackup="false"` (data tidak ikut backup Android) dan `usesCleartextTraffic="false"` (HTTP biasa ditolak, wajib HTTPS).

Data lokal tidak dienkripsi tambahan oleh aplikasi. Siapa pun yang memegang perangkat dalam keadaan terbuka dapat membacanya. Riwayat dapat dihapus melalui **Pengaturan → Hapus riwayat aktivitas**.

## Izin Android

Hanya dua izin. Tidak ada izin kontak, lokasi, kamera, mikrofon, atau penyimpanan.

| Izin | Alasan |
|---|---|
| `INTERNET` | Membuka muse.ai di WebView. Tanpa ini aplikasi tidak berfungsi. |
| `POST_NOTIFICATIONS` | Notifikasi izin yang menunggu dan tugas selesai. Dapat dimatikan dari pengaturan Android. |

## Cara Build

### Opsi 1 — Android Studio / Gradle

Persyaratan: Android Studio dengan SDK 35, JDK 17, Gradle 8.9, Android Gradle Plugin 8.7.3, AndroidX WebKit 1.12.1.

```sh
gradle :app:assembleDebug
```

### Opsi 2 — Tanpa Gradle (Linux)

Persyaratan: JDK 17 atau 21, Android Platform 35, Build Tools 35.0.0, `curl`, `zip`, `unzip`, `openssl`, `sha256sum`.

```sh
export ANDROID_HOME=/path/ke/android-sdk
bash tools/build.sh
```

Skrip mengunduh AndroidX WebKit dari Google Maven, memverifikasi hash-nya, membuat kunci uji lokal di `.testkeys/`, dan menghasilkan APK di `build/`.

> **Soal kunci penandatangan:** kunci uji dibuat di mesin Anda sendiri dan tidak ada di repo ini. APK dengan kunci berbeda tidak dapat menimpa APK yang ditandatangani kunci lain — itu aturan Android. Jangan bagikan folder `.testkeys/` dan jangan gunakan kunci uji untuk rilis publik.

### Menjalankan Test

```sh
node tests/audit.cjs
node tests/muse.cjs
node tests/dashboard.cjs
node tests/recovery.cjs
```

## Batasan yang Diketahui

Demi kejujuran, berikut hal yang belum dapat dilakukan aplikasi ini:

- **Unduhan belum didukung.** Berkas hasil Muse belum dapat diunduh dari dalam aplikasi; tautan yang membuka jendela baru juga belum berjalan.
- **Update manual.** Tidak ada pemeriksa update di dalam aplikasi. Versi baru dipasang manual dari halaman Releases.
- **Kamera dan mikrofon belum berjalan** di dalam halaman. Lampiran dipilih melalui pemilih berkas Android.
- **Bergantung pada tampilan muse.ai.** Penanda akun, obrolan, dan kartu izin dibaca dari halaman. Jika situs berubah, pemantauan dan Auto Approve dapat meleset; bila tujuan tidak dapat dipastikan, pengiriman dikunci dan pengguna diarahkan mengirim manual.
- **Status "Diajukan" belum pasti.** Status itu berarti kolom pesan sudah kosong, bukan bukti pesan diterima. Periksa obrolan sebelum mengulang pengiriman.
- Pemantauan berhenti saat aplikasi di latar belakang atau ditutup.

## Lisensi

Ruang Muse dilisensikan di bawah [GNU General Public License v3.0](LICENSE).

Aset pihak ketiga memiliki lisensi masing-masing di `app/src/main/assets/assets/`: ikon [Lucide](https://lucide.dev) (ISC), font [Inter](https://rsms.me/inter/) (SIL OFL 1.1), dan AndroidX WebKit (Apache-2.0).
