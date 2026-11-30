// Álbum dos convidados: envio e exibição de fotos pelo Cloudinary.
(function () {
    const cfg = window.CLOUDINARY_CONFIG || {};
    const configurado = cfg.cloudName && !String(cfg.cloudName).includes('COLE_AQUI');
    const TAG = cfg.tag || 'casamento';
    const MAX_LADO = 2560;          // reduz fotos enormes antes de enviar
    const QUALIDADE = 0.85;
    const MAX_BYTES = 25 * 1024 * 1024;
    const POR_PAGINA = 30;
    const ENVIOS_SIMULTANEOS = 3;
    const CHAVE_NOME = 'album-nome';
    const CHAVE_MINHAS = 'album-minhas';

    const $ = id => document.getElementById(id);

    // --- Utilidades ---
    const ler = (k, padrao) => { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } };
    const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

    let toastTimer;
    function aviso(texto) {
        $('toast').textContent = texto;
        $('toast').classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2800);
    }
    function erro(texto) {
        $('album-erro').textContent = texto;
        $('album-erro').hidden = !texto;
    }

    const urlFoto = (f, transformacao) =>
        `https://res.cloudinary.com/${cfg.cloudName}/image/upload/${transformacao}/v${f.version}/${f.public_id}.${f.format || 'jpg'}`;
    const miniatura = f => urlFoto(f, 'c_fill,g_auto,w_400,h_400,q_auto,f_auto');
    const ampliada = f => urlFoto(f, 'c_limit,w_1800,h_1800,q_auto,f_auto');
    const download = f => urlFoto(f, 'fl_attachment');
    const autorDe = f => f.context?.custom?.convidado || f.context?.convidado || '';

    // --- Nome do convidado ---
    let nome = ler(CHAVE_NOME, '');
    let acaoPendente = null;

    function mostrarNome() {
        $('album-nome').hidden = !nome;
        $('album-nome').innerHTML = '';
        if (!nome) return;
        $('album-nome').append('Enviando como ');
        const b = document.createElement('strong');
        b.textContent = nome;
        $('album-nome').append(b, ' · ');
        const trocar = document.createElement('button');
        trocar.type = 'button';
        trocar.className = 'link-inline';
        trocar.textContent = 'trocar';
        trocar.addEventListener('click', () => pedirNome());
        $('album-nome').append(trocar);
    }

    function pedirNome(depois) {
        acaoPendente = depois || null;
        $('nome-convidado').value = nome;
        $('modal-nome').hidden = false;
        requestAnimationFrame(() => $('modal-nome').classList.add('open'));
        setTimeout(() => $('nome-convidado').focus(), 50);
    }

    $('form-nome').addEventListener('submit', e => {
        e.preventDefault();
        const valor = $('nome-convidado').value.trim().replace(/\s+/g, ' ');
        if (valor.length < 2) return;
        nome = valor;
        gravar(CHAVE_NOME, nome);
        mostrarNome();
        $('modal-nome').classList.remove('open');
        $('modal-nome').hidden = true;
        const acao = acaoPendente;
        acaoPendente = null;
        if (acao) acao();
    });

    // --- Seleção de arquivos ---
    function aoEscolher(input) {
        const arquivos = [...input.files];
        input.value = '';
        if (!arquivos.length) return;
        if (!configurado) return erro('O álbum ainda não está pronto. Tente novamente mais tarde.');
        const enviar = () => enfileirar(arquivos);
        if (!nome) pedirNome(enviar); else enviar();
    }
    $('input-galeria').addEventListener('change', e => aoEscolher(e.target));
    $('input-camera').addEventListener('change', e => aoEscolher(e.target));

    // --- Câmera dentro da página ---
    // Abrir o app da câmera (input com "capture") faz o Android fechar o navegador por falta de memória
    // em muitos aparelhos. Aqui a câmera roda dentro do próprio site e a pessoa pode tirar várias fotos.
    const suportaCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    let usarCameraNativa = !suportaCamera;
    let stream = null;
    let modoCamera = 'environment';
    let fotosTiradas = 0;

    $('abrir-camera').addEventListener('click', () => {
        if (!configurado) return erro('O álbum ainda não está pronto. Tente novamente mais tarde.');
        if (usarCameraNativa) return $('input-camera').click();
        if (!nome) return pedirNome(abrirCamera);
        abrirCamera();
    });

    async function ligarStream() {
        if (stream) stream.getTracks().forEach(t => t.stop());
        stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: modoCamera }, width: { ideal: 2560 }, height: { ideal: 1440 } }
        });
        const video = $('camera-video');
        video.srcObject = stream;
        video.classList.toggle('espelhado', modoCamera === 'user');
        await video.play().catch(() => {});
    }

    async function abrirCamera() {
        erro('');
        fotosTiradas = 0;
        $('camera-contador').hidden = true;
        $('camera').hidden = false;
        document.body.classList.add('no-scroll');
        try {
            await ligarStream();
        } catch (e) {
            console.error('Câmera indisponível:', e);
            fecharCamera();
            usarCameraNativa = true;
            erro(e && e.name === 'NotAllowedError'
                ? 'Para tirar fotos aqui, permita o uso da câmera. Ou toque em "Tirar fotos agora" de novo para usar a câmera do celular.'
                : 'Não foi possível abrir a câmera aqui. Toque em "Tirar fotos agora" de novo para usar a câmera do celular.');
        }
    }

    function fecharCamera() {
        if (stream) stream.getTracks().forEach(t => t.stop());
        stream = null;
        $('camera-video').srcObject = null;
        $('camera').hidden = true;
        document.body.classList.remove('no-scroll');
        if (fotosTiradas) aviso(`${fotosTiradas} foto${fotosTiradas > 1 ? 's' : ''} enviada${fotosTiradas > 1 ? 's' : ''} para o álbum! 💙`);
    }

    function tirarFoto() {
        const video = $('camera-video');
        if (!stream || !video.videoWidth) return;
        const escala = Math.min(1, MAX_LADO / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * escala);
        canvas.height = Math.round(video.videoHeight * escala);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        const flash = $('camera-flash');
        flash.classList.remove('ativo');
        void flash.offsetWidth;
        flash.classList.add('ativo');
        if (navigator.vibrate) navigator.vibrate(30);
        canvas.toBlob(blob => {
            if (!blob) return;
            const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
            enfileirar([new File([blob], `foto-${carimbo}.jpg`, { type: 'image/jpeg' })]);
            fotosTiradas++;
            $('camera-contador').hidden = false;
            $('camera-contador').textContent = `${fotosTiradas} enviada${fotosTiradas > 1 ? 's' : ''}`;
        }, 'image/jpeg', 0.9);
    }

    $('camera-disparo').addEventListener('click', tirarFoto);
    $('camera-fechar').addEventListener('click', fecharCamera);
    $('camera-virar').addEventListener('click', async () => {
        modoCamera = modoCamera === 'environment' ? 'user' : 'environment';
        try { await ligarStream(); } catch (e) { console.error(e); }
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('camera').hidden) fecharCamera(); });
    window.addEventListener('pagehide', () => { if (stream) stream.getTracks().forEach(t => t.stop()); });

    // --- Compressão no aparelho ---
    async function comprimir(arquivo) {
        if (!/^image\/(jpeg|png|webp)$/i.test(arquivo.type) && !/\.(jpe?g|png|webp)$/i.test(arquivo.name)) return arquivo;
        try {
            const bitmap = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
            const escala = Math.min(1, MAX_LADO / Math.max(bitmap.width, bitmap.height));
            if (escala === 1 && arquivo.size < 3 * 1024 * 1024) { bitmap.close?.(); return arquivo; }
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(bitmap.width * escala);
            canvas.height = Math.round(bitmap.height * escala);
            canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close?.();
            const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', QUALIDADE));
            return blob && blob.size < arquivo.size ? new File([blob], arquivo.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : arquivo;
        } catch {
            return arquivo; // formato que o navegador não abre (ex.: HEIC) vai como está
        }
    }

    // Processa uma foto por vez para não estourar a memória de celulares mais simples
    let cadeiaCompressao = Promise.resolve();
    function comprimirEmFila(arquivo) {
        const resultado = cadeiaCompressao.then(() => comprimir(arquivo));
        cadeiaCompressao = resultado.catch(() => {});
        return resultado;
    }

    // --- Fila de envio ---
    const fila = [];
    let ativos = 0;

    function enfileirar(arquivos) {
        erro('');
        arquivos.forEach(arquivo => {
            const item = document.createElement('li');
            item.className = 'upload-item';
            item.innerHTML = `<div class="upload-thumb"></div><div class="upload-info"><span class="upload-nome"></span><div class="upload-bar"><span></span></div></div><span class="upload-status">Na fila</span>`;
            item.querySelector('.upload-nome').textContent = arquivo.name || 'foto';
            $('upload-queue').prepend(item);
            fila.push({ arquivo, item });
        });
        processarFila();
    }

    function processarFila() {
        while (ativos < ENVIOS_SIMULTANEOS && fila.length) {
            const tarefa = fila.shift();
            ativos++;
            enviar(tarefa).finally(() => { ativos--; processarFila(); });
        }
    }

    function status(item, texto, classe) {
        item.querySelector('.upload-status').textContent = texto;
        if (classe) item.classList.add(classe);
    }

    async function enviar({ arquivo, item }) {
        if (!arquivo.type.startsWith('image/') && !/\.(heic|heif)$/i.test(arquivo.name)) {
            return status(item, 'Não é foto', 'erro');
        }
        status(item, 'Preparando...');
        const pronto = await comprimirEmFila(arquivo);
        if (pronto.size > MAX_BYTES) return status(item, 'Muito grande', 'erro');
        if (pronto.size <= 4 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(pronto.type)) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = URL.createObjectURL(pronto);
            img.onload = () => URL.revokeObjectURL(img.src);
            item.querySelector('.upload-thumb').replaceChildren(img);
        } else {
            item.querySelector('.upload-thumb').textContent = '📷';
        }

        const dados = new FormData();
        dados.append('file', pronto);
        dados.append('upload_preset', cfg.uploadPreset);
        dados.append('tags', TAG);
        dados.append('context', `convidado=${nome.replace(/[|=]/g, ' ')}`);

        const barra = item.querySelector('.upload-bar span');
        try {
            const resposta = await new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', `https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`);
                xhr.upload.onprogress = e => {
                    if (e.lengthComputable) {
                        barra.style.width = Math.round(e.loaded / e.total * 100) + '%';
                        status(item, Math.round(e.loaded / e.total * 100) + '%');
                    }
                };
                xhr.onload = () => {
                    let json = {};
                    try { json = JSON.parse(xhr.responseText); } catch {}
                    if (xhr.status >= 200 && xhr.status < 300 && json.public_id) resolve(json);
                    else reject(new Error(json.error?.message || 'HTTP ' + xhr.status));
                };
                xhr.onerror = () => reject(new Error('rede'));
                xhr.send(dados);
            });
            barra.style.width = '100%';
            status(item, 'Enviada ✓', 'ok');
            const foto = {
                public_id: resposta.public_id, version: resposta.version, format: resposta.format,
                created_at: resposta.created_at, context: { custom: { convidado: nome } }
            };
            const minhas = ler(CHAVE_MINHAS, []);
            minhas.push(foto.public_id);
            gravar(CHAVE_MINHAS, minhas);
            adicionarFotos([foto], true);
            setTimeout(() => { item.classList.add('sumindo'); setTimeout(() => item.remove(), 400); }, 2500);
        } catch (e) {
            console.error('Falha no envio:', e);
            status(item, 'Falhou · tentar de novo', 'erro');
            item.querySelector('.upload-status').onclick = () => {
                item.classList.remove('erro');
                barra.style.width = '0';
                fila.push({ arquivo, item });
                processarFila();
            };
        }
    }

    // --- Álbum ---
    let fotos = [];
    let aba = 'todas';
    let limite = POR_PAGINA;

    function adicionarFotos(novas, noInicio) {
        const ids = new Set(fotos.map(f => f.public_id));
        const unicas = novas.filter(f => !ids.has(f.public_id));
        fotos = noInicio ? unicas.concat(fotos) : fotos.concat(unicas);
        fotos.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
        renderizar();
    }

    function visiveis() {
        if (aba === 'todas') return fotos;
        const minhas = new Set(ler(CHAVE_MINHAS, []));
        return fotos.filter(f => minhas.has(f.public_id));
    }

    function renderizar() {
        const lista = visiveis();
        $('album-total').textContent = lista.length;
        const grid = $('album-grid');
        grid.innerHTML = '';
        lista.slice(0, limite).forEach((f, i) => {
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = 'album-foto';
            const autor = autorDe(f);
            botao.setAttribute('aria-label', autor ? `Foto enviada por ${autor}` : 'Abrir foto');
            const img = document.createElement('img');
            img.src = miniatura(f);
            img.alt = '';
            img.loading = 'lazy';
            img.decoding = 'async';
            botao.appendChild(img);
            botao.addEventListener('click', () => abrirLightbox(i));
            grid.appendChild(botao);
        });
        $('album-vazio').hidden = lista.length > 0;
        $('album-vazio').textContent = aba === 'minhas'
            ? 'Você ainda não enviou fotos deste aparelho.'
            : 'Ainda não há fotos por aqui. Seja o primeiro! 🎉';
        const restantes = lista.length - limite;
        $('album-mais').hidden = restantes <= 0;
        $('album-mais').textContent = `Ver mais fotos (${restantes})`;
    }

    $('album-mais').addEventListener('click', () => { limite += POR_PAGINA; renderizar(); });
    document.querySelectorAll('[data-aba]').forEach(chip => chip.addEventListener('click', () => {
        aba = chip.dataset.aba;
        limite = POR_PAGINA;
        document.querySelectorAll('[data-aba]').forEach(c => {
            c.classList.toggle('active', c === chip);
            c.setAttribute('aria-selected', c === chip);
        });
        renderizar();
    }));

    async function carregarAlbum() {
        if (!configurado) {
            $('album-vazio').hidden = false;
            $('album-vazio').textContent = 'O álbum será aberto no dia do casamento. 💙';
            return;
        }
        try {
            const r = await fetch(`https://res.cloudinary.com/${cfg.cloudName}/image/list/${TAG}.json?t=${Date.now()}`, { cache: 'no-store' });
            if (r.status === 404) return adicionarFotos([]); // nenhuma foto ainda
            if (!r.ok) throw new Error('HTTP ' + r.status);
            const json = await r.json();
            adicionarFotos(json.resources || []);
        } catch (e) {
            console.error('Erro ao carregar o álbum:', e);
            renderizar();
        }
    }

    // --- Lightbox ---
    let atual = 0;
    function mostrarFoto() {
        const lista = visiveis();
        const f = lista[atual];
        if (!f) return;
        $('lb-img').src = ampliada(f);
        const autor = autorDe(f);
        $('lb-autor').textContent = autor ? `📸 ${autor}` : '';
        $('lb-baixar').href = download(f);
        $('lb-ant').hidden = atual === 0;
        $('lb-prox').hidden = atual >= lista.length - 1;
        // pré-carrega a próxima
        if (lista[atual + 1]) new Image().src = ampliada(lista[atual + 1]);
    }
    function abrirLightbox(i) {
        atual = i;
        mostrarFoto();
        $('lightbox').hidden = false;
        document.body.classList.add('no-scroll');
        $('lb-fechar').focus();
    }
    function fecharLightbox() {
        $('lightbox').hidden = true;
        $('lb-img').src = '';
        document.body.classList.remove('no-scroll');
    }
    const passo = d => { const n = atual + d; if (n >= 0 && n < visiveis().length) { atual = n; mostrarFoto(); } };
    $('lb-fechar').addEventListener('click', fecharLightbox);
    $('lb-ant').addEventListener('click', () => passo(-1));
    $('lb-prox').addEventListener('click', () => passo(1));
    $('lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox') fecharLightbox(); });
    document.addEventListener('keydown', e => {
        if ($('lightbox').hidden) return;
        if (e.key === 'Escape') fecharLightbox();
        if (e.key === 'ArrowLeft') passo(-1);
        if (e.key === 'ArrowRight') passo(1);
    });
    let toqueX = null;
    $('lightbox').addEventListener('touchstart', e => { toqueX = e.touches[0].clientX; }, { passive: true });
    $('lightbox').addEventListener('touchend', e => {
        if (toqueX === null) return;
        const dx = e.changedTouches[0].clientX - toqueX;
        if (Math.abs(dx) > 50) passo(dx < 0 ? 1 : -1);
        toqueX = null;
    }, { passive: true });

    // Atualiza o álbum de tempos em tempos enquanto a página está aberta
    setInterval(() => { if (!document.hidden && $('lightbox').hidden) carregarAlbum(); }, 60000);

    mostrarNome();
    carregarAlbum();
})();
