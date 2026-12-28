# Ruang Muse — Backlog Next Update

## Fitur unduhan dari dalam aplikasi (Yons, 27 Des 2026)

Yons mencoba mengunduh sesuatu dari dalam Ruang Muse dan tidak bisa. Ini temuan audit lama yang masih hidup: sejak 1.1 download listener hanya menampilkan toast "Unduhan belum didukung", dan audit 1.2 mencatat unduhan masih mati total.

Kebutuhan untuk update berikutnya:
- Unduh berkas hasil kerja Muse (dokumen, gambar, zip) langsung dari ruang akun, lewat DownloadManager/MediaStore.
- Konfirmasi nama berkas sebelum unduh, tampilkan progres/selesai, berkas masuk folder Download HP.
- Tautan jendela baru (target=_blank) diteruskan ke dialog eksternal yang sama, bukan mati diam-diam.
- Ruang lingkup perawatan: fitur kecil + perbaikan bug saja, dikerjakan agy, diaudit Hydro, publish keputusan Yons.

## Fitur penting lain yang terlewat (audit 1.2, dibahas 27 Des 2026)

Wajib next update:
- Tautan target=_blank / jendela baru: sekarang mati diam-diam; teruskan ke dialog eksternal.
- Backup & pulihkan akun/profil: instalasi pribadi berkunci beda tidak bisa update langsung dan menghapus app menghilangkan akun; perlu ekspor/impor profil terenkripsi atau minimal panduan migrasi.
- Cek update: tidak ada mekanisme update sama sekali; pengguna tidak tahu ada perbaikan keamanan. Minimal tombol cek versi ke GitHub Releases + tautan unduh, tanpa install diam-diam.

Penting, bisa menyusul:
- Mikrofon/kamera/fullscreen di dalam sesi: tanpa onPermissionRequest/onShowCustomView semuanya mati tanpa pesan.
- Lampiran dari kamera: pemilih berkas ada, kamera hanya toast.
- Skema tel:/mailto:/intent: diblokir diam-diam; beri pesan atau teruskan ke aplikasi terkait atas persetujuan.

Perbaikan rasa aman (bug, bukan fitur):
- Status submitted bisa palsu: editor kosong saja cukup, tanpa pesan baru.
- Composer nyangkut + job tanpa TTL: satu kegagalan bisa mengunci pengiriman sampai reload.
- Avatar bisa terhapus handler tutup dialog.
- Cuplikan retroaktif: teks terkumpul saat cuplikan mati bisa ikut tersimpan saat diaktifkan.
- Batas akun eksplisit: sekarang tanpa cap, risiko OOM/baterai.
