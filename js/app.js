const STORAGE_KEY_VIDEOS = 'posyandu_mawar3_videos_v2';
const STORAGE_KEY_API = 'posyandu_mawar3_gemini_key';

const defaultVideos = [
    {
        id: 'vid-1',
        badge: 'Modul 1',
        duration: 'Kemenkes RI',
        title: 'Posyandu Integrasi Layanan Primer (ILP): Posyandu Masa Kini',
        url: 'https://www.youtube.com/watch?v=pCwzUY3NqN0',
        desc: 'Mengenal transformasi layanan Posyandu ILP untuk seluruh siklus hidup: Ibu Hamil & Nifas, Bayi & Balita, Usia Sekolah & Remaja, Usia Dewasa, hingga Lansia, mulai dari pendaftaran hingga penyuluhan kesehatan.'
    },
    {
        id: 'vid-2',
        badge: 'Modul 2',
        duration: 'Panduan KMS',
        title: 'Cara Membaca Grafik KMS Balita & Buku KIA untuk Kader',
        url: 'https://www.youtube.com/watch?v=3mGYTNPzA5I',
        desc: 'Pastikan titik berat badan balita diplot tepat sesuai bulan umurnya. Perhatikan arah garis: Naik (N) bila mengikuti pita warna atau pindah ke pita di atasnya; Tidak Naik (T) bila garis mendatar, menurun, atau memotong pita warna di bawahnya.'
    },
    {
        id: 'vid-3',
        badge: 'Modul 3',
        duration: 'Tutorial Aplikasi',
        title: 'Tutorial Penggunaan Aplikasi Sehat Indonesiaku (ASIK) Kader Posyandu',
        url: 'https://www.youtube.com/watch?v=-75qUm0CW9A',
        desc: 'Langkah-langkah login menggunakan nomor WhatsApp kader terdaftar, memilih menu skrining/pencatatan Posyandu, menginput NIK sasaran, dan memastikan data tersimpan hingga terkirim ke sistem Puskesmas.'
    },
    {
        id: 'vid-4',
        badge: 'Modul 4',
        duration: 'Kemenkes RI',
        title: 'Pemberian Makanan Tambahan (PMT) Berbahan Pangan Lokal',
        url: 'https://www.youtube.com/watch?v=QvuKxRSIuBA',
        desc: 'Panduan edukasi gizi seimbang bagi ibu balita menggunakan bahan pangan lokal kaya protein hewani (telur, ikan, ayam) untuk mencegah balita gizi kurang dan stunting.'
    }
];

let videos = [];
let uploadedFileData = null; // { name, type, size, base64 }
let lastPromptContext = '';
let lastExplanationMarkdown = '';

// Inisialisasi saat halaman dimuat
document.addEventListener('DOMContentLoaded', () => {
    loadVideos();
    renderVideoGrid();
    renderManageVideoList();

    const savedKey = localStorage.getItem(STORAGE_KEY_API);
    if (savedKey) {
        document.getElementById('gemini-api-key').value = savedKey;
    }

    lucide.createIcons();
});

// ==========================================
// TOAST NOTIFIKASI
// ==========================================
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');

    const styles = {
        success: 'bg-emerald-600 text-white border-emerald-700',
        error: 'bg-rose-600 text-white border-rose-700',
        info: 'bg-gray-900 text-white border-gray-800'
    };

    toast.className = `${styles[type] || styles.info} pointer-events-auto px-4 py-3 rounded-2xl shadow-lg border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 transition-all duration-300`;
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;

    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-8px)';
        setTimeout(() => toast.remove(), 300);
    }, 3200);
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// ==========================================
// NAVIGASI TAB
// ==========================================
function switchTab(tabName) {
    const secVideo = document.getElementById('section-video');
    const secAi = document.getElementById('section-ai-tutor');
    const btnVideo = document.getElementById('tab-video');
    const btnAi = document.getElementById('tab-ai-tutor');

    const activeClasses = ['bg-white', 'text-rose-700', 'shadow-sm'];
    const inactiveClasses = ['text-white', 'hover:bg-white/10'];

    if (tabName === 'video') {
        secVideo.classList.remove('hidden');
        secAi.classList.add('hidden');
        btnVideo.classList.add(...activeClasses);
        btnVideo.classList.remove(...inactiveClasses);
        btnAi.classList.remove(...activeClasses);
        btnAi.classList.add(...inactiveClasses);
    } else {
        secAi.classList.remove('hidden');
        secVideo.classList.add('hidden');
        btnAi.classList.add(...activeClasses);
        btnAi.classList.remove(...inactiveClasses);
        btnVideo.classList.remove(...activeClasses);
        btnVideo.classList.add(...inactiveClasses);
    }
}

// ==========================================
// MANAJEMEN & PEMUTAR VIDEO PELATIHAN
// ==========================================
function loadVideos() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_VIDEOS);
        videos = raw ? JSON.parse(raw) : [...defaultVideos];
    } catch (e) {
        videos = [...defaultVideos];
    }
}

function saveVideos() {
    try {
        const serializable = videos.map(v => v.isLocalBlob ? { ...v, url: '' } : v);
        localStorage.setItem(STORAGE_KEY_VIDEOS, JSON.stringify(serializable));
    } catch (e) {
        console.warn('Gagal menyimpan ke localStorage:', e);
    }
}

function renderVideoGrid() {
    const grid = document.getElementById('video-grid');
    if (!videos.length) {
        grid.innerHTML = `
            <div class="col-span-full bg-white rounded-2xl p-8 text-center border border-gray-200">
                <p class="text-gray-500 font-semibold">Belum ada video pelatihan. Klik tombol "Upload / Kelola Video" untuk menambahkan materi.</p>
            </div>
        `;
        return;
    }

    grid.innerHTML = videos.map((v) => {
        const ytId = extractYouTubeId(v.url);
        const thumbHtml = ytId
            ? `<img src="https://img.youtube.com/vi/${ytId}/hqdefault.jpg" alt="${escapeHtml(v.title)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">`
            : `<div class="w-full h-full bg-gradient-to-br from-rose-500 via-pink-500 to-amber-500 flex flex-col items-center justify-center text-white p-4 text-center">
                   <i data-lucide="film" class="w-10 h-10 mb-1.5 opacity-90"></i>
                   <span class="text-xs font-bold uppercase tracking-wider bg-black/20 px-2.5 py-0.5 rounded-full">Materi Panduan Kader</span>
               </div>`;

        return `
            <article onclick="openPlayerModal('${v.id}')" class="group cursor-pointer bg-white rounded-2xl sm:rounded-3xl overflow-hidden shadow-sm hover:shadow-md border border-rose-100 transition-all flex flex-col">
                <div class="relative aspect-video bg-gray-900 overflow-hidden">
                    ${thumbHtml}
                    <div class="absolute inset-0 bg-black/25 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                        <div class="w-14 h-14 rounded-full bg-white/95 text-rose-600 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                            <i data-lucide="play" class="w-6 h-6 fill-current ml-0.5"></i>
                        </div>
                    </div>
                    <span class="absolute top-3 left-3 bg-rose-600 text-white text-xs font-extrabold px-3 py-1 rounded-full shadow">
                        ${escapeHtml(v.badge)}
                    </span>
                    ${v.duration ? `<span class="absolute bottom-3 right-3 bg-black/75 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg">${escapeHtml(v.duration)}</span>` : ''}
                </div>
                <div class="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                        <h3 class="text-base sm:text-lg font-extrabold text-gray-900 group-hover:text-rose-600 transition-colors leading-snug">
                            ${escapeHtml(v.title)}
                        </h3>
                        <p class="text-gray-600 text-xs sm:text-sm mt-1.5 line-clamp-2 leading-relaxed">
                            ${escapeHtml(v.desc)}
                        </p>
                    </div>
                    <div class="pt-2 border-t border-gray-100 flex items-center justify-between text-xs font-bold text-rose-600">
                        <span>Tonton & Baca Ringkasan</span>
                        <i data-lucide="arrow-right" class="w-4 h-4 group-hover:translate-x-1 transition-transform"></i>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    lucide.createIcons();
}

function extractYouTubeId(url) {
    if (!url) return null;
    const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
}

function openPlayerModal(id) {
    const video = videos.find(v => v.id === id);
    if (!video) return;

    document.getElementById('modal-badge').textContent = video.badge;
    document.getElementById('modal-title').textContent = video.title;
    document.getElementById('modal-desc').textContent = video.desc;

    const externalLink = document.getElementById('modal-external-link');
    if (video.url && !video.isLocalBlob) {
        externalLink.href = video.url;
        externalLink.classList.remove('hidden');
    } else {
        externalLink.classList.add('hidden');
    }

    const container = document.getElementById('video-player-container');
    const ytId = extractYouTubeId(video.url);

    if (ytId) {
        container.innerHTML = `
            <iframe class="w-full h-full" src="https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0"
                title="${escapeHtml(video.title)}" frameborder="0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowfullscreen></iframe>
        `;
    } else if (video.url) {
        container.innerHTML = `
            <video class="w-full h-full" controls autoplay playsinline src="${escapeHtml(video.url)}">
                Browser Anda tidak mendukung pemutar video HTML5.
            </video>
        `;
    } else {
        container.innerHTML = `
            <div class="text-center text-white p-6 max-w-md space-y-3">
                <div class="w-16 h-16 rounded-full bg-rose-600/30 border border-rose-400 flex items-center justify-center mx-auto">
                    <i data-lucide="book-open" class="w-8 h-8 text-rose-300"></i>
                </div>
                <h4 class="text-lg font-extrabold">Ringkasan Materi Siap Dibaca</h4>
                <p class="text-sm text-gray-300 leading-relaxed">
                    Tautan video belum diunggah untuk modul ini. Silakan baca poin penting di bawah atau unggah tautan YouTube/MP4 melalui tombol <b>Upload / Kelola Video</b>.
                </p>
            </div>
        `;
    }

    lucide.createIcons();
    document.getElementById('player-modal').classList.remove('hidden');
}

function closePlayerModal() {
    document.getElementById('video-player-container').innerHTML = '';
    document.getElementById('player-modal').classList.add('hidden');
}

function toggleUploadModal() {
    const modal = document.getElementById('upload-modal');
    modal.classList.toggle('hidden');
    if (!modal.classList.contains('hidden')) {
        renderManageVideoList();
        lucide.createIcons();
    }
}

function handleBackdropClose(event, modalId) {
    if (event.target.id === modalId) {
        if (modalId === 'player-modal') {
            closePlayerModal();
        } else {
            document.getElementById(modalId).classList.add('hidden');
        }
    }
}

function tambahVideo(event) {
    event.preventDefault();
    const badge = document.getElementById('vid-badge').value.trim();
    const title = document.getElementById('vid-title').value.trim();
    const urlInput = document.getElementById('vid-url').value.trim();
    const fileInput = document.getElementById('vid-local-file');
    const desc = document.getElementById('vid-desc').value.trim();

    let finalUrl = urlInput;
    let isLocalBlob = false;

    if (fileInput.files && fileInput.files[0]) {
        finalUrl = URL.createObjectURL(fileInput.files[0]);
        isLocalBlob = true;
    }

    const newVideo = {
        id: 'vid-' + Date.now(),
        badge,
        duration: 'Materi Baru',
        title,
        url: finalUrl,
        isLocalBlob,
        desc
    };

    videos.unshift(newVideo);
    saveVideos();
    renderVideoGrid();
    renderManageVideoList();

    document.getElementById('form-add-video').reset();
    showToast('Video pelatihan berhasil ditambahkan!', 'success');
}

function hapusVideo(id) {
    videos = videos.filter(v => v.id !== id);
    saveVideos();
    renderVideoGrid();
    renderManageVideoList();
    showToast('Video dihapus dari daftar.', 'info');
}

function resetDefaultVideos() {
    videos = [...defaultVideos];
    saveVideos();
    renderVideoGrid();
    renderManageVideoList();
    showToast('Daftar video dikembalikan ke pengaturan awal.', 'success');
}

function renderManageVideoList() {
    const list = document.getElementById('manage-video-list');
    if (!videos.length) {
        list.innerHTML = `<p class="text-xs text-gray-400 italic">Tidak ada video tersimpan.</p>`;
        return;
    }

    list.innerHTML = videos.map(v => `
        <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 border border-gray-200">
            <div class="min-w-0">
                <span class="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">${escapeHtml(v.badge)}</span>
                <p class="text-xs sm:text-sm font-bold text-gray-800 truncate mt-1">${escapeHtml(v.title)}</p>
            </div>
            <button type="button" onclick="hapusVideo('${v.id}')" title="Hapus Video" class="text-red-600 hover:bg-red-50 p-2 rounded-lg shrink-0 transition-colors">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
            </button>
        </div>
    `).join('');

    lucide.createIcons();
}

// ==========================================
// ASISTEN HAFALAN & UPLOAD MATERI
// ==========================================
function toggleApiKeyBox() {
    document.getElementById('api-key-box').classList.toggle('hidden');
}

function saveApiKey() {
    const val = document.getElementById('gemini-api-key').value.trim();
    if (val) {
        localStorage.setItem(STORAGE_KEY_API, val);
        showToast('Gemini API Key tersimpan di browser.', 'success');
    } else {
        localStorage.removeItem(STORAGE_KEY_API);
        showToast('API Key dihapus. Menggunakan mode asisten bawaan.', 'info');
    }
    document.getElementById('api-key-box').classList.add('hidden');
}

function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    const maxBytes = 15 * 1024 * 1024; // 15MB
    if (file.size > maxBytes) {
        showToast('Ukuran file terlalu besar (maksimal 15MB).', 'error');
        event.target.value = '';
        return;
    }

    const reader = new FileReader();
    reader.onload = function(e) {
        const dataUrl = e.target.result;
        const base64 = dataUrl.split(',')[1];

        uploadedFileData = {
            name: file.name,
            type: file.type,
            size: (file.size / (1024 * 1024)).toFixed(2) + ' MB',
            base64
        };

        document.getElementById('file-upload-placeholder').classList.add('hidden');
        document.getElementById('file-preview-box').classList.remove('hidden');

        const imgPreview = document.getElementById('materi-image-preview');
        const pdfPreview = document.getElementById('materi-pdf-preview');

        if (file.type.startsWith('image/')) {
            imgPreview.src = dataUrl;
            imgPreview.classList.remove('hidden');
            pdfPreview.classList.add('hidden');
        } else {
            document.getElementById('pdf-file-name').textContent = file.name;
            document.getElementById('pdf-file-size').textContent = `${uploadedFileData.size} • PDF Siap Dipelajari`;
            pdfPreview.classList.remove('hidden');
            imgPreview.classList.add('hidden');
        }

        lucide.createIcons();
        showToast('File materi berhasil dilampirkan!', 'success');
    };
    reader.readAsDataURL(file);
}

function clearUploadedFile(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    uploadedFileData = null;
    document.getElementById('materi-file').value = '';
    document.getElementById('file-preview-box').classList.add('hidden');
    document.getElementById('materi-image-preview').classList.add('hidden');
    document.getElementById('materi-pdf-preview').classList.add('hidden');
    document.getElementById('file-upload-placeholder').classList.remove('hidden');
}

function isiContohVitaminA() {
    const contoh = "Pemberian Kapsul Vitamin A pada bayi dan balita dilaksanakan setiap bulan Februari dan Agustus. Kapsul Biru (dosis 100.000 IU) diberikan untuk bayi usia 6–11 bulan. Kapsul Merah (dosis 200.000 IU) diberikan untuk anak balita usia 12–59 bulan serta ibu nifas (maksimal 2 kapsul, diminum segera setelah melahirkan dan 24 jam berikutnya).";
    document.getElementById('materi-text').value = contoh;
    showToast('Contoh materi Vitamin A siap dijelaskan!', 'info');
}

async function jelaskanMateri(mode = 'normal') {
    const textInput = document.getElementById('materi-text').value.trim();
    const style = document.getElementById('ai-style').value;

    if (!textInput && !uploadedFileData) {
        showToast('Masukkan teks materi atau upload foto/PDF dulu ya Bu!', 'error');
        return;
    }

    lastPromptContext = textInput || `Materi dari file: ${uploadedFileData.name}`;
    setAiUiState('loading');

    const apiKey = localStorage.getItem(STORAGE_KEY_API);

    try {
        let markdownOutput = '';
        if (apiKey) {
            markdownOutput = await callGeminiApi(apiKey, textInput, style, mode);
        } else {
            await new Promise(r => setTimeout(r, 650));
            markdownOutput = generateOfflineHelper(textInput, style, mode);
        }

        lastExplanationMarkdown = markdownOutput;
        const resultContainer = document.getElementById('ai-result-content');
        resultContainer.innerHTML = marked.parse(markdownOutput);
        setAiUiState('result');
    } catch (err) {
        console.error(err);
        showToast('Gagal terhubung ke API AI, memakai penjelasan bawaan.', 'error');
        const fallback = generateOfflineHelper(textInput, style, mode);
        lastExplanationMarkdown = fallback;
        document.getElementById('ai-result-content').innerHTML = marked.parse(fallback);
        setAiUiState('result');
    }
}

function buatKuisLatihan() {
    jelaskanMateri('quiz');
}

function sederhanakanLagi() {
    jelaskanMateri('simpler');
}

function setAiUiState(state) {
    const empty = document.getElementById('ai-empty-state');
    const loading = document.getElementById('ai-loading-state');
    const result = document.getElementById('ai-result-content');
    const actions = document.getElementById('ai-followup-actions');
    const copyBtn = document.getElementById('btn-copy-result');
    const askBtn = document.getElementById('btn-ask-ai');

    empty.classList.add('hidden');
    loading.classList.add('hidden');
    result.classList.add('hidden');
    actions.classList.add('hidden');
    copyBtn.classList.add('hidden');

    if (state === 'loading') {
        loading.classList.remove('hidden');
        askBtn.disabled = true;
        askBtn.classList.add('opacity-70', 'cursor-not-allowed');
    } else if (state === 'result') {
        result.classList.remove('hidden');
        actions.classList.remove('hidden');
        copyBtn.classList.remove('hidden');
        askBtn.disabled = false;
        askBtn.classList.remove('opacity-70', 'cursor-not-allowed');
        lucide.createIcons();
    }
}

async function callGeminiApi(apiKey, textInput, style, mode) {
    const stylePrompts = {
        suroboyo: 'Gunakan bahasa Suroboyoan santai, akrab, hangat untuk ibu-ibu kader Posyandu (sapa "Bu" atau "Rek"), dan pakai perumpamaan kehidupan sehari-hari di kampung/pasar biar gampang dihafal.',
        bapakibu: 'Gunakan Bahasa Indonesia yang lembut, keibuan, sabar, dan terstruktur poin per poin agar mudah dipahami kader Posyandu.',
        singkatan: 'Fokuskan penjelasan pada jembatan keledai, singkatan lucu, dan rumus cepat menghafal angka atau aturan.'
    };

    let taskInstruction = 'Jelaskan materi Posyandu berikut ini menjadi poin-poin super gampang diingat untuk persiapan ujian/pelantikan koordinator kader.';
    if (mode === 'quiz') {
        taskInstruction = 'Buatkan 2 soal latihan pilihan ganda atau studi kasus singkat Posyandu dari materi berikut, lengkap dengan kunci jawaban dan pembahasan singkat di bagian bawah.';
    } else if (mode === 'simpler') {
        taskInstruction = 'Ringkas ulang materi ini menjadi 3 poin super pendek (maksimal 1 kalimat per poin) dan 1 trik hafalan kilat.';
    }

    const prompt = `${stylePrompts[style]}\n${taskInstruction}\n\nMateri:\n${textInput || 'Pelajari isi file terlampir.'}`;

    const parts = [{ text: prompt }];
    if (uploadedFileData) {
        parts.push({
            inline_data: {
                mime_type: uploadedFileData.type,
                data: uploadedFileData.base64
            }
        });
    }

    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ parts }]
        })
    });

    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Maaf Bu, belum ada jawaban yang muncul. Coba ulangi lagi ya.';
}

function generateOfflineHelper(textInput, style, mode) {
    const lower = (textInput + ' ' + (uploadedFileData?.name || '')).toLowerCase();
    const isVitA = lower.includes('vitamin a') || lower.includes('kapsul biru') || lower.includes('kapsul merah');

    if (mode === 'quiz') {
        if (isVitA) {
            return `### 📝 Tes Hafalan Kilat (2 Soal)

1. **Soal 1:** Ibu Siti membawa bayi berumur **8 bulan** ke Posyandu pada bulan **Agustus**. Kapsul Vitamin A warna apa dan berapa dosis yang harus diberikan?
   * **Jawaban:** **Kapsul Biru (100.000 IU)** — karena usianya masuk kelompok bayi **6–11 bulan**.

2. **Soal 2:** Seorang balita umur **2 tahun (24 bulan)** dan seorang **ibu nifas** datang ke Posyandu. Berapa dosis kapsul Vitamin A mereka?
   * **Jawaban:** Keduanya mendapat **Kapsul Merah (200.000 IU)**. Khusus ibu nifas mendapat total **2 kapsul merah** (1 segera setelah melahirkan, 1 lagi 24 jam kemudian).`;
        }

        return `### 📝 Tes Hafalan Kilat (2 Soal)

1. **Soal 1:** Apa langkah pertama yang wajib dilakukan kader saat sasaran datang di **Meja 1 Posyandu**?
   * **Jawaban:** **Pendaftaran**, pencatatan identitas (NIK/Buku KIA), dan menentukan kelompok siklus hidup sasaran.

2. **Soal 2:** Mengapa pencatatan di Buku KIA harus dilakukan segera setelah penimbangan?
   * **Jawaban:** Agar grafik pertumbuhan (**N** atau **T**) langsung terbaca sehingga penyuluhan di **Meja 4** tepat sasaran.`;
    }

    if (mode === 'simpler') {
        if (isVitA) {
            return `### ⚡ Versi Super Simpel (3 Detik Langsung Hafal!)

* **Bulan:** Ingat **FE-AG** (**Fe**bruari & **Ag**ustus).
* **Biru = Bayi Kecil:** **6–11 bulan** (dosis **100.000 IU**).
* **Merah = Kakak Balita & Ibu Nifas:** **12–59 bulan** + Ibu Nifas (dosis **200.000 IU**).

> **Trik Hafalan:** **B**iru untuk **B**ayi (**6-11 bln**), **M**erah untuk **M**ak/Ibu Nifas & Balita besar!`;
        }

        return `### ⚡ Versi Super Simpel

* **Inti Materi:** Fokus pada ketepatan sasaran, pencatatan rapi, dan edukasi ramah kepada ibu/keluarga.
* **Kata Kunci:** **Cek Usia → Catat Akurat → Edukasi Jelas**.
* **Catatan:** ${escapeHtml(lastPromptContext.slice(0, 140))}${lastPromptContext.length > 140 ? '...' : ''}`;
    }

    // Mode Normal
    if (isVitA) {
        const intro = style === 'suroboyo'
            ? `Tenang Bu, gak usah mumet baca buku kandel! Iki carane ngapalno **Vitamin A** ben langsung nempel nang sirah:`
            : style === 'singkatan'
            ? `Ini rumus cepat & jembatan keledai untuk menghafal materi **Kapsul Vitamin A**:`
            : `Mari kita pelajari pelan-pelan ya Bu, materi **Kapsul Vitamin A** ini sebenarnya sangat mudah diingat:`;

        return `${intro}

### 1. Kapan Jadwalnya?
* Ingat singkatan **FE-AG**: **Februari** dan **Agustus** (setahun 2 kali).

### 2. Bedanya Kapsul Biru vs Merah
* **Kapsul BIRU (100.000 IU):** Khusus untuk **Bayi usia 6–11 bulan**.
  * *Perumpamaan:* Bayi kecil masih belajar duduk/merangkak, dosisnya cukup separuhnya (**100 ribu**), warnanya adem seperti langit (**Biru**).
* **Kapsul MERAH (200.000 IU):** Untuk **Anak Balita 12–59 bulan** DAN **Ibu Nifas**.
  * *Perumpamaan:* Balita sudah lari-lari & Ibu Nifas butuh tenaga ekstra, jadi dosisnya dobel (**200 ribu**), warnanya berani (**Merah**).

### 3. Jembatan Keledai Anti Lupa
* **B**iru = **B**ayi (**6–11 bulan**, **100.000 IU**)
* **M**erah = **M**ak (Ibu Nifas) & Balita **M**akin besar (**12–59 bulan**, **200.000 IU**)
* Khusus **Ibu Nifas** dapat **2 kapsul merah**: 1 diminum langsung setelah melahirkan, 1 lagi diminum 24 jam berikutnya.`;
    }

    const fileNote = uploadedFileData ? `\n* **File Terlampir:** \`${escapeHtml(uploadedFileData.name)}\` siap dibahas. *(Tip: klik **Atur API Key AI** di pojok kanan atas jika ingin isi PDF/foto dibaca otomatis secara mendalam).*` : '';

    return `### Ringkasan Mudah Dipahami untuk Ibu Kader

${style === 'suroboyo' ? 'Iki intine materi sing panjenengan lebokno, Bu — wis diringkes ben gampang diapalno:' : 'Berikut poin-poin inti dari materi yang Anda masukkan agar lebih mudah dihafal:'}
${fileNote}

* **Pokok Bahasan:** ${escapeHtml(textInput || 'Dokumen panduan Posyandu')}
* **Langkah Hafalan 1 (Kelompokkan Sasaran):** Pisahkan dulu siapa sasarannya (Bayi, Balita, Ibu Hamil, Ibu Nifas, Remaja, atau Lansia).
* **Langkah Hafalan 2 (Tandai Angka Penting):** Lingkari batas umur, dosis, atau jadwal bulan pelaksanaan karena bagian ini paling sering ditanyakan saat uji kader.
* **Langkah Hafalan 3 (Praktikkan dengan Bahasa Sehari-hari):** Bayangkan Ibu sedang menjelaskan materi ini ke tetangga di Meja 4 Posyandu.`;
}

function copyPenjelasan() {
    if (!lastExplanationMarkdown) return;
    navigator.clipboard.writeText(lastExplanationMarkdown)
        .then(() => showToast('Teks penjelasan berhasil disalin!', 'success'))
        .catch(() => showToast('Gagal menyalin teks.', 'error'));
}
