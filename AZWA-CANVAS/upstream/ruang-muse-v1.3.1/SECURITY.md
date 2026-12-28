# Keamanan

Aplikasi ini memegang sesi login dan pesan pengguna. Celah keamanan di sini dampaknya serius. Tolong laporkan dengan cara yang benar.

## Cara lapor celah

1. **Jangan posting publik dulu.** Jangan buat issue publik, jangan umumkan di media sosial sebelum diperbaiki. Celah yang diumumkan sebelum ada perbaikan dipakai orang jahat lebih dulu.
2. Laporkan lewat jalur privat: fitur **Report a vulnerability** di tab Security repo GitHub ini (Private Vulnerability Reporting). Kalau fitur itu belum aktif, hubungi pemilik repo lewat profil GitHub-nya dan minta jalur privat.
3. Isi laporan yang membantu:
   - Versi aplikasi dan versi Android.
   - Langkah reproduksi dari awal, sesingkat mungkin.
   - Dampaknya: data apa yang bisa bocor, akun siapa yang kena, syarat apa yang harus terpenuhi.
   - Bukti secukupnya: tangkapan layar atau potongan kode. **Jangan kirim kata sandi, token, atau isi pesan asli siapa pun.** Samarkan data pribadi.
4. Tunggu balasan sebelum mengumumkan. Target kami: laporan dibaca, dinilai, diperbaiki, lalu dirilis. Sesudah rilis perbaikan keluar, silakan umumkan temuanmu dan kami cantumkan namamu sebagai pelapor bila kamu mau.

## Yang kami anggap celah

- Sesi atau pesan satu akun bisa dibaca/dikirim akun atau halaman lain.
- Halaman luar muse.ai bisa jalan di dalam sesi akun tanpa persetujuan pengguna.
- Skrip halaman bisa memanggil fungsi internal aplikasi tanpa izin.
- Data lokal yang seharusnya terhapus ternyata masih ada.
- Broadcast terkirim ke akun/percakapan yang salah, atau lampiran di luar pilihan ikut terkirim.
- Auto Approve menyetujui tindakan di luar kategori yang dipilih pengguna.

## Yang bukan celah

- Pengguna memasukkan kata sandinya sendiri di situs palsu di luar aplikasi.
- HP yang sudah di-root atau malware di perangkat pengguna.
- Situs muse.ai berubah sehingga fitur pemantauan meleset, selama tidak ada data bocor atau kirim salah tujuan. Itu bug biasa, laporkan lewat issue publik.

## Untuk pengguna

- Unduh APK hanya dari rilis repo ini. Periksa checksum SHA-256 yang dicantumkan di halaman rilis.
- Periksa alamat situs sebelum login. Harus persis `muse.ai` atau `www.muse.ai`.
- Jangan masukkan rahasia ke perintah Broadcast atau Skill.
- Update manual: cek halaman rilis berkala, terutama sesudah ada pengumuman perbaikan keamanan.
