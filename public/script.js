/* Portal Belajar Kader - Posyandu Mawar 3 Made
   Satu file JS untuk semua halaman: login, register, dan portal (dipilih lewat <body data-page>). */
const PAGE = document.body.dataset.page;
let videos = [];
let currentUser = null;
let uploadedFileData = null; // { name, type, size, base64 }
let lastExplanationMarkdown = '';
let sakuItems = [];
let sakuCategory = 'Semua';
let quiz = null;
let quizSettings = { n: 5, shuffle: true, shuffleOpt: true };
let bank = [];
const isAdmin = () => !!currentUser && currentUser.role === 'admin';
const TABS = ['video', 'saku', 'ai-tutor', 'kuis'];

function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }

// ---------- API client ----------
async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
        method: opts.method || 'GET',
        headers: opts.body ? { 'Content-Type': 'application/json' } : {},
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        credentials: 'same-origin'
    });
    let data = {};
    try { data = await res.json(); } catch (e) { /* kosong */ }
    if (res.status === 401 && PAGE === 'portal') {
        location.href = '/login.html';
        throw new Error('Sesi berakhir, silakan masuk lagi.');
    }
    if (!res.ok) throw new Error(data.error || `Terjadi kesalahan (${res.status})`);
    return data;
}

function renderMarkdown(md) {
    const html = window.marked ? window.marked.parse(md) : escapeHtml(md);
    return window.DOMPurify ? window.DOMPurify.sanitize(html) : escapeHtml(md);
}

// ---------- Halaman Login / Register ----------
function initAuthPage() {
    const form = document.getElementById(PAGE + '-form');
    const errBox = document.getElementById('form-error');
    const btn = document.getElementById('submit-btn');
    document.querySelectorAll('[data-toggle-pw]').forEach((b) => b.addEventListener('click', () => {
        const i = document.getElementById(b.dataset.togglePw);
        i.type = i.type === 'password' ? 'text' : 'password';
        b.textContent = i.type === 'password' ? 'Lihat' : 'Sembunyikan';
    }));
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errBox.classList.add('hidden');
        const body = { email: form.email.value.trim(), password: form.password.value };
        if (PAGE === 'register') {
            body.name = form.name.value.trim();
            if (form.password.value !== document.getElementById('password2').value) {
                errBox.textContent = 'Kata sandi dan ulangannya tidak sama.';
                errBox.classList.remove('hidden');
                return;
            }
        }
        btn.disabled = true; btn.classList.add('opacity-70');
        try {
            await api(PAGE === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body });
            location.href = '/';
        } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
            btn.disabled = false; btn.classList.remove('opacity-70');
        }
    });
}

async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch (e) { /* abaikan */ }
    location.href = '/login.html';
}

// ---------- Portal ----------
async function initPortal() {
    try {
        const me = await api('/auth/me');
        currentUser = me.user;
        renderUserBar(me.stats);
        document.getElementById('greet-name').textContent = currentUser.name.split(' ')[0];
        if (isAdmin()) {
            ['btn-manage-video', 'btn-add-saku', 'quiz-admin'].forEach((id) => document.getElementById(id).classList.remove('hidden'));
            document.getElementById('btn-add-saku').classList.add('inline-flex');
        }
        await Promise.all([loadVideos(), loadSaku(), loadQuizHistory()]);
        await renderQuizStart();
    } catch (e) {
        if (e.message) showToast(e.message, 'error');
    }
    refreshIcons();
}

function renderUserBar(stats) {
    document.getElementById('user-name').textContent = currentUser.name;
    document.getElementById('user-avatar').textContent = (currentUser.name.trim()[0] || 'K').toUpperCase();
    if (!stats) return;
    const best = stats.bestQuiz == null ? '-' : stats.bestQuiz + '%';
    const pct = stats.total ? Math.round((stats.watched * 100) / stats.total) : 0;
    document.getElementById('stat-watched').textContent = `${stats.watched}/${stats.total}`;
    document.getElementById('stat-quiz').textContent = best;
    document.getElementById('hero-bar').style.width = pct + '%';
    document.getElementById('hero-pct').textContent = pct + '%';
    document.getElementById('user-progress').textContent = `Video ${stats.watched}/${stats.total} • Skor kuis terbaik ${best}`;
}

function switchTab(tabName) {
    TABS.forEach((t) => document.getElementById('section-' + t).classList.toggle('hidden', t !== tabName));
    document.querySelectorAll('.tab-btn').forEach((b) => {
        const on = b.dataset.tab === tabName;
        b.classList.toggle('active', on);
        b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    const sec = document.getElementById('section-' + tabName);
    sec.classList.remove('tab-enter'); void sec.offsetWidth; sec.classList.add('tab-enter');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------- Video ----------
async function loadVideos() {
    videos = (await api('/videos')).videos;
    renderVideoGrid();
    renderManageVideoList();
}

async function markWatched(id) {
    const v = videos.find((x) => x.id === Number(id));
    if (!v || v.watched) return;
    try {
        const r = await api(`/videos/${id}/watched`, { method: 'POST' });
        v.watched = true;
        renderVideoGrid();
        renderUserBar(r.stats);
    } catch (e) { /* tidak kritis */ }
}

async function tambahVideo(event) {
    event.preventDefault();
    const body = {
        badge: document.getElementById('vid-badge').value,
        title: document.getElementById('vid-title').value,
        url: document.getElementById('vid-url').value,
        desc: document.getElementById('vid-desc').value
    };
    try {
        await api('/videos', { method: 'POST', body });
        document.getElementById('form-add-video').reset();
        await loadVideos();
        showToast('Video pelatihan berhasil ditambahkan!', 'success');
    } catch (e) { showToast(e.message, 'error'); }
}

async function hapusVideo(id) {
    try {
        await api('/videos/' + id, { method: 'DELETE' });
        await loadVideos();
        showToast('Video dihapus dari daftar.', 'info');
    } catch (e) { showToast(e.message, 'error'); }
}

async function resetDefaultVideos() {
    if (!confirm('Kembalikan daftar video ke pengaturan awal? Video tambahan dan riwayat tonton akan dihapus.')) return;
    try {
        await api('/videos/reset', { method: 'POST' });
        await loadVideos();
        showToast('Daftar video dikembalikan ke pengaturan awal.', 'success');
    } catch (e) { showToast(e.message, 'error'); }
}

// ---------- Buku Saku ----------
async function loadSaku() {
    sakuItems = (await api('/saku')).items;
    document.getElementById('stat-saku').textContent = sakuItems.length;
    renderSaku();
}

const SAKU_STYLES = { 'Gizi': ['apple', 'ib-green'], 'Alur Posyandu': ['route', 'ib-blue'], 'Pertumbuhan': ['trending-up', 'ib-amber'], 'Ibu Hamil': ['baby', 'ib-violet'], 'Aplikasi': ['smartphone', 'ib-blue'] };
const sakuStyle = (cat) => SAKU_STYLES[cat] || ['book-open', ''];

function renderSaku() {
    const q = (document.getElementById('saku-search').value || '').toLowerCase().trim();
    const cats = ['Semua', ...new Set(sakuItems.map((i) => i.category))];
    document.getElementById('saku-cats').innerHTML = cats.map((c) => `
        <button type="button" data-cat="${escapeHtml(c)}" class="saku-cat px-3 py-1.5 rounded-full text-xs font-bold border ${c === sakuCategory ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'}">${escapeHtml(c)}</button>`).join('');
    document.querySelectorAll('.saku-cat').forEach((b) => b.addEventListener('click', () => { sakuCategory = b.dataset.cat; renderSaku(); }));
    const list = sakuItems.filter((i) => (sakuCategory === 'Semua' || i.category === sakuCategory) &&
        (!q || (i.title + ' ' + i.body + ' ' + i.category).toLowerCase().includes(q)));
    const box = document.getElementById('saku-list');
    if (!list.length) { box.innerHTML = '<div class="bg-white rounded-2xl p-6 text-center text-gray-500 border border-gray-200">Tidak ada yang cocok. Coba kata kunci lain ya, Bu.</div>'; return; }
    box.innerHTML = list.map((i, idx) => `
        <details style="--i:${idx}" class="card-lift reveal bg-white rounded-2xl border border-rose-100 shadow-sm" ${q ? 'open' : ''}>
            <summary class="flex items-center gap-3 p-4 sm:p-5">
                <span class="icon-bubble ${sakuStyle(i.category)[1]}"><i data-lucide="${sakuStyle(i.category)[0]}" class="w-5 h-5"></i></span>
                <div class="min-w-0 flex-1">
                    <span class="text-[11px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md">${escapeHtml(i.category)}</span>
                    <h3 class="font-extrabold text-gray-900 mt-1 leading-snug">${escapeHtml(i.title)}</h3>
                </div>
                <i data-lucide="chevron-down" class="chev w-5 h-5 text-rose-500 shrink-0 transition-transform"></i>
            </summary>
            <div class="saku-body px-4 sm:px-5 pb-4 sm:pb-5 text-gray-800 text-base">${renderMarkdown(i.body)}</div>
            ${isAdmin() ? `<div class="px-4 sm:px-5 pb-4 flex gap-2">
                <button type="button" onclick="openSakuModal(${i.id})" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100">Edit</button>
                <button type="button" onclick="hapusSaku(${i.id})" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100">Hapus</button></div>` : ''}
        </details>`).join('');
    refreshIcons();
}

// ---------- Asisten Hafalan ----------
async function jelaskanMateri(mode = 'normal') {
    const text = document.getElementById('materi-text').value.trim();
    const style = document.getElementById('ai-style').value;
    if (!text && !uploadedFileData) {
        showToast('Masukkan teks materi atau upload foto/PDF dulu ya Bu!', 'error');
        return;
    }
    setAiUiState('loading');
    try {
        const body = { text, style, mode };
        if (uploadedFileData) body.file = { name: uploadedFileData.name, type: uploadedFileData.type, base64: uploadedFileData.base64 };
        const data = await api('/tutor', { method: 'POST', body });
        lastExplanationMarkdown = data.markdown;
        document.getElementById('ai-result-content').innerHTML = renderMarkdown(data.markdown);
        setAiUiState('result');
    } catch (err) {
        showToast(err.message, 'error');
        setAiUiState('empty');
    }
}

// ---------- Kuis ----------
async function renderQuizStart() {
    let max = 10;
    try { max = (await api('/quiz/meta')).max; } catch (e) { /* pakai bawaan */ }
    const n = Math.min(Math.max(quizSettings.n, 1), Math.max(max, 1));
    const inp = 'w-full p-3 rounded-xl border border-gray-300 text-base focus:ring-2 focus:ring-rose-500';
    document.getElementById('quiz-area').innerHTML = max < 1 ? `
        <div class="text-center py-6 text-gray-600"><p class="font-bold">Belum ada soal di bank soal.</p><p class="text-sm mt-1">Minta admin untuk menambahkan soal dulu ya, Bu.</p></div>` : `
        <div class="space-y-4 max-w-md mx-auto">
            <div class="text-center space-y-2">
                <div class="bg-amber-100 w-16 h-16 rounded-full flex items-center justify-center mx-auto text-amber-600"><i data-lucide="list-checks" class="w-8 h-8"></i></div>
                <h2 class="text-xl font-extrabold text-gray-900">Kuis Kader</h2>
                <p class="text-gray-600 text-sm">Atur kuis sesuai keinginan Ibu. Bank soal saat ini berisi ${max} soal.</p>
            </div>
            <div><label for="quiz-n" class="block text-sm font-bold text-gray-700 mb-1">Jumlah soal (1 - ${max})</label>
                <div class="flex gap-2"><input id="quiz-n" type="number" inputmode="numeric" min="1" max="${max}" value="${n}" class="${inp}">
                <button type="button" onclick="document.getElementById('quiz-n').value = ${max}" class="px-4 rounded-xl border border-gray-300 font-bold text-sm text-gray-700 hover:bg-gray-50 shrink-0">Semua</button></div></div>
            <label class="flex items-center gap-3 p-3 rounded-xl border border-gray-200 cursor-pointer"><input id="quiz-shuffle" type="checkbox" ${quizSettings.shuffle ? 'checked' : ''} class="w-5 h-5 accent-rose-600"><span class="text-sm font-semibold text-gray-800">Acak urutan soal</span></label>
            <label class="flex items-center gap-3 p-3 rounded-xl border border-gray-200 cursor-pointer"><input id="quiz-shuffle-opt" type="checkbox" ${quizSettings.shuffleOpt ? 'checked' : ''} class="w-5 h-5 accent-rose-600"><span class="text-sm font-semibold text-gray-800">Acak pilihan jawaban (A, B, C, D)</span></label>
            <button onclick="startQuiz()" class="w-full bg-rose-600 hover:bg-rose-700 text-white font-extrabold px-6 py-3 rounded-xl shadow-md active:scale-95 transition-all">Mulai Kuis</button>
        </div>`;
    refreshIcons();
}

async function startQuiz() {
    const nEl = document.getElementById('quiz-n');
    if (nEl) {
        quizSettings = {
            n: Math.max(1, parseInt(nEl.value, 10) || 5),
            shuffle: document.getElementById('quiz-shuffle').checked,
            shuffleOpt: document.getElementById('quiz-shuffle-opt').checked
        };
    }
    try {
        const qs = `n=${quizSettings.n}&shuffle=${quizSettings.shuffle ? 1 : 0}&shuffleOptions=${quizSettings.shuffleOpt ? 1 : 0}`;
        const { questions } = await api('/quiz?' + qs);
        quiz = { questions, i: 0, answers: [] };
        renderQuizQuestion();
    } catch (e) { showToast(e.message, 'error'); }
}

function renderQuizQuestion() {
    const q = quiz.questions[quiz.i];
    const letters = ['A', 'B', 'C', 'D', 'E'];
    document.getElementById('quiz-area').innerHTML = `
        <div class="space-y-4">
            <div class="flex items-center justify-between text-xs font-bold text-amber-700"><span>Soal ${quiz.i + 1} dari ${quiz.questions.length}</span>
                <div class="w-32 h-2 bg-amber-100 rounded-full overflow-hidden"><div class="h-full bg-amber-500" style="width:${(quiz.i / quiz.questions.length) * 100}%"></div></div></div>
            <h3 class="text-lg sm:text-xl font-extrabold text-gray-900 leading-snug">${escapeHtml(q.question)}</h3>
            <div class="space-y-2.5">${q.options.map((o, pos) => `
                <button type="button" data-k="${o.k}" class="opt-btn w-full text-left flex items-center gap-3 p-3.5 rounded-xl border-2 border-gray-200 hover:border-rose-400 hover:bg-rose-50 font-semibold text-gray-800 transition-colors">
                    <span class="w-7 h-7 rounded-full bg-gray-100 inline-flex items-center justify-center text-xs font-extrabold shrink-0">${letters[pos]}</span><span>${escapeHtml(o.t)}</span>
                </button>`).join('')}</div>
        </div>`;
    document.querySelectorAll('.opt-btn').forEach((b) => b.addEventListener('click', () => answerQuiz(Number(b.dataset.k))));
}

async function answerQuiz(choice) {
    quiz.answers.push({ id: quiz.questions[quiz.i].id, choice });
    quiz.i++;
    if (quiz.i < quiz.questions.length) return renderQuizQuestion();
    try {
        const r = await api('/quiz/submit', { method: 'POST', body: { answers: quiz.answers } });
        renderQuizResult(r);
        renderUserBar(r.stats);
        loadQuizHistory();
    } catch (e) { showToast(e.message, 'error'); renderQuizStart(); }
}

function renderQuizResult(r) {
    const pct = Math.round((r.score / r.total) * 100);
    const msg = pct >= 80 ? 'Mantap, Bu! Hafalannya sudah kuat 🎉' : pct >= 50 ? 'Lumayan, sedikit lagi! Coba ulangi ya 💪' : 'Tidak apa-apa Bu, baca Buku Saku lalu coba lagi 🌱';
    document.getElementById('quiz-area').innerHTML = `
        <div class="space-y-4">
            <div class="text-center"><p class="text-4xl font-extrabold text-rose-600">${r.score}/${r.total}</p><p class="font-bold text-gray-800 mt-1">${msg}</p></div>
            <div class="space-y-3">${r.review.map((x, n) => `
                <div class="p-3.5 rounded-xl border ${x.correct ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}">
                    <p class="font-bold text-gray-900 text-sm">${n + 1}. ${escapeHtml(x.question)}</p>
                    <p class="text-sm mt-1">${x.correct ? '✅ Benar' : '❌ Jawaban Ibu: ' + escapeHtml(x.options[x.choice] ?? '-')}${x.correct ? '' : ' — Yang benar: <b>' + escapeHtml(x.options[x.answer]) + '</b>'}</p>
                    ${x.explanation ? `<p class="text-xs text-gray-600 mt-1">${escapeHtml(x.explanation)}</p>` : ''}
                </div>`).join('')}</div>
            <div class="grid grid-cols-2 gap-2"><button onclick="startQuiz()" class="bg-rose-600 hover:bg-rose-700 text-white font-extrabold py-3 rounded-xl shadow-md active:scale-95 transition-all">Ulangi Kuis</button><button onclick="renderQuizStart()" class="border-2 border-rose-200 text-rose-700 hover:bg-rose-50 font-extrabold py-3 rounded-xl active:scale-95 transition-all">Ubah Pengaturan</button></div>
        </div>`;
}

async function loadQuizHistory() {
    try {
        const { results } = await api('/quiz/history');
        document.getElementById('quiz-history').innerHTML = results.length
            ? results.map((r) => `<li class="py-2 flex justify-between"><span>${escapeHtml(new Date(r.created_at.replace(' ', 'T') + 'Z').toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }))}</span><b>${r.score}/${r.total}</b></li>`).join('')
            : '<li class="py-2 text-gray-400 italic">Belum ada riwayat. Yuk mulai kuis pertama!</li>';
    } catch (e) { /* tidak kritis */ }
}

// ---------- Admin: Buku Saku ----------
function openSakuModal(id) {
    const item = id ? sakuItems.find((s) => s.id === Number(id)) : null;
    document.getElementById('saku-modal-title').textContent = item ? 'Edit Buku Saku' : 'Tambah Buku Saku';
    document.getElementById('saku-id').value = item ? item.id : '';
    document.getElementById('saku-category').value = item ? item.category : '';
    document.getElementById('saku-title').value = item ? item.title : '';
    document.getElementById('saku-body').value = item ? item.body : '';
    document.getElementById('saku-cat-list').innerHTML = [...new Set(sakuItems.map((s) => s.category))].map((c) => `<option value="${escapeHtml(c)}"></option>`).join('');
    document.getElementById('saku-modal').classList.remove('hidden');
}
function closeSakuModal() { document.getElementById('saku-modal').classList.add('hidden'); }

async function simpanSaku(event) {
    event.preventDefault();
    const id = document.getElementById('saku-id').value;
    const body = {
        category: document.getElementById('saku-category').value,
        title: document.getElementById('saku-title').value,
        body: document.getElementById('saku-body').value
    };
    try {
        await api(id ? '/saku/' + id : '/saku', { method: id ? 'PUT' : 'POST', body });
        closeSakuModal();
        await loadSaku();
        showToast(id ? 'Buku Saku diperbarui.' : 'Buku Saku baru ditambahkan!', 'success');
    } catch (e) { showToast(e.message, 'error'); }
}

async function hapusSaku(id) {
    if (!confirm('Hapus Buku Saku ini?')) return;
    try {
        await api('/saku/' + id, { method: 'DELETE' });
        await loadSaku();
        showToast('Buku Saku dihapus.', 'info');
    } catch (e) { showToast(e.message, 'error'); }
}

// ---------- Admin: Bank Soal ----------
async function openBankModal() {
    document.getElementById('question-modal').classList.remove('hidden');
    resetQuestionForm();
    try { await loadBank(); } catch (e) { showToast(e.message, 'error'); }
}
function closeBankModal() {
    document.getElementById('question-modal').classList.add('hidden');
    if (document.getElementById('quiz-n')) renderQuizStart();
}
async function loadBank() {
    bank = (await api('/admin/questions')).questions;
    document.getElementById('bank-count').textContent = `(${bank.length} soal)`;
    document.getElementById('bank-list').innerHTML = bank.map((q, n) => `
        <li class="border border-gray-200 rounded-xl p-3 text-sm">
            <p class="font-bold text-gray-900">${n + 1}. ${escapeHtml(q.question)}</p>
            <ul class="mt-1 text-gray-700">${q.options.map((o, i) => `<li class="${i === q.answer ? 'font-bold text-emerald-700' : ''}">${'ABCDE'[i]}. ${escapeHtml(o)}${i === q.answer ? ' ✓' : ''}</li>`).join('')}</ul>
            <div class="flex gap-2 mt-2">
                <button type="button" onclick="editQuestion(${q.id})" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100">Edit</button>
                <button type="button" onclick="hapusQuestion(${q.id})" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100">Hapus</button>
            </div>
        </li>`).join('') || '<li class="text-center text-gray-500 py-4">Belum ada soal.</li>';
}
function resetQuestionForm() {
    document.getElementById('form-question').reset();
    document.getElementById('q-id').value = '';
    document.getElementById('question-form-title').textContent = 'Tambah Soal Baru';
}
function editQuestion(id) {
    const q = bank.find((x) => x.id === Number(id));
    if (!q) return;
    resetQuestionForm();
    document.getElementById('q-id').value = q.id;
    document.getElementById('q-text').value = q.question;
    for (let i = 0; i < 4; i++) document.getElementById('q-opt-' + i).value = q.options[i] || '';
    document.querySelector(`input[name="q-correct"][value="${q.answer}"]`).checked = true;
    document.getElementById('q-explain').value = q.explanation || '';
    document.getElementById('question-form-title').textContent = 'Edit Soal';
    document.getElementById('form-question').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function simpanQuestion(event) {
    event.preventDefault();
    const correct = document.querySelector('input[name="q-correct"]:checked');
    if (!correct) { showToast('Pilih bulatan di samping jawaban yang benar.', 'error'); return; }
    // Hanya pilihan yang terisi yang disimpan; nomor jawaban benar disesuaikan.
    const options = []; let answer = -1;
    for (let i = 0; i < 4; i++) {
        const t = document.getElementById('q-opt-' + i).value.trim();
        if (!t) continue;
        if (String(i) === correct.value) answer = options.length;
        options.push(t);
    }
    if (answer < 0) { showToast('Jawaban yang benar tidak boleh kosong.', 'error'); return; }
    const id = document.getElementById('q-id').value;
    const body = { question: document.getElementById('q-text').value, options, answer, explanation: document.getElementById('q-explain').value };
    try {
        await api(id ? '/admin/questions/' + id : '/admin/questions', { method: id ? 'PUT' : 'POST', body });
        resetQuestionForm();
        await loadBank();
        showToast(id ? 'Soal diperbarui.' : 'Soal baru ditambahkan!', 'success');
    } catch (e) { showToast(e.message, 'error'); }
}
async function hapusQuestion(id) {
    if (!confirm('Hapus soal ini dari bank soal?')) return;
    try {
        await api('/admin/questions/' + id, { method: 'DELETE' });
        await loadBank();
        showToast('Soal dihapus.', 'info');
    } catch (e) { showToast(e.message, 'error'); }
}

// ---------- Boot ----------
document.addEventListener('DOMContentLoaded', () => {
    if (PAGE === 'portal') initPortal();
    else initAuthPage();
});

// ---------- Fungsi bawaan (dipertahankan dari versi awal) ----------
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

    grid.innerHTML = videos.map((v, idx) => {
        const ytId = extractYouTubeId(v.url);
        const thumbHtml = ytId
            ? `<img src="https://img.youtube.com/vi/${ytId}/hqdefault.jpg" alt="${escapeHtml(v.title)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">`
            : `<div class="w-full h-full bg-gradient-to-br from-rose-500 via-pink-500 to-amber-500 flex flex-col items-center justify-center text-white p-4 text-center">
                   <i data-lucide="film" class="w-10 h-10 mb-1.5 opacity-90"></i>
                   <span class="text-xs font-bold uppercase tracking-wider bg-black/20 px-2.5 py-0.5 rounded-full">Materi Panduan Kader</span>
               </div>`;

        return `
            <article style="--i:${idx}" onclick="openPlayerModal(${v.id})" class="card-lift reveal group cursor-pointer bg-white rounded-2xl sm:rounded-3xl overflow-hidden shadow-sm hover:shadow-md border border-rose-100 transition-all flex flex-col">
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
                    ${v.watched ? '<span class="absolute top-3 right-3 bg-emerald-500 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-full shadow">✓ Selesai</span>' : ''}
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
                        <span>${v.watched ? '✓ Sudah ditonton' : 'Tonton & Baca Ringkasan'}</span>
                        <i data-lucide="arrow-right" class="w-4 h-4 group-hover:translate-x-1 transition-transform"></i>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    refreshIcons();
}

function extractYouTubeId(url) {
    if (!url) return null;
    const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
}

function openPlayerModal(id) {
    const video = videos.find(v => v.id === Number(id));
    if (!video) return;

    document.getElementById('modal-badge').textContent = video.badge;
    document.getElementById('modal-title').textContent = video.title;
    document.getElementById('modal-desc').textContent = video.desc;

    const externalLink = document.getElementById('modal-external-link');
    if (video.url) {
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
    } else if (/^https?:\/\//i.test(video.url)) {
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

    refreshIcons();
    markWatched(video.id);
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
        refreshIcons();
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
            <button type="button" onclick="hapusVideo(${v.id})" title="Hapus Video" class="text-red-600 hover:bg-red-50 p-2 rounded-lg shrink-0 transition-colors">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
            </button>
        </div>
    `).join('');

    refreshIcons();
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

        refreshIcons();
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

    if (state === 'empty') {
        empty.classList.remove('hidden');
        askBtn.disabled = false;
        askBtn.classList.remove('opacity-70', 'cursor-not-allowed');
    } else if (state === 'loading') {
        loading.classList.remove('hidden');
        askBtn.disabled = true;
        askBtn.classList.add('opacity-70', 'cursor-not-allowed');
    } else if (state === 'result') {
        result.classList.remove('hidden');
        actions.classList.remove('hidden');
        copyBtn.classList.remove('hidden');
        askBtn.disabled = false;
        askBtn.classList.remove('opacity-70', 'cursor-not-allowed');
        refreshIcons();
    }
}

function copyPenjelasan() {
    if (!lastExplanationMarkdown) return;
    navigator.clipboard.writeText(lastExplanationMarkdown)
        .then(() => showToast('Teks penjelasan berhasil disalin!', 'success'))
        .catch(() => showToast('Gagal menyalin teks.', 'error'));
}

function buatKuisLatihan() {
    jelaskanMateri('quiz');
}

function sederhanakanLagi() {
    jelaskanMateri('simpler');
}
