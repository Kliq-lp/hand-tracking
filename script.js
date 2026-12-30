// Hand Tracking estilo Dragon Ball — MediaPipe Hands (tasks-vision) no navegador.
// Gestos: mãos juntas = Kamehameha, mãos pra cima = Genki Dama,
// dois dedos na testa = teletransporte INVISÍVEL (fundo fotografado cobre a pessoa).
const video = document.getElementById('camera');
const canvas = document.getElementById('tela');
const ctx = canvas.getContext('2d');
const inicio = document.getElementById('inicio');
const statusEl = document.getElementById('status');
const poderEl = document.getElementById('poder');
const erroEl = document.getElementById('erro');
const contagemEl = document.getElementById('contagem');
const invisivelEl = document.getElementById('invisivel');

const CONEXOES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const PONTAS = new Set([4,8,12,16,20]);
let landmarker = null, rodando = false, ultimoTempoVideo = -1;
let streamAtual = null, facingAtual = 'user', espelhado = true, abrindoCamera = false;
const passosEl = document.getElementById('passos');
const controlesEl = document.getElementById('controles');
const btnCamera = document.getElementById('btn-camera');
const btnTrocar = document.getElementById('btn-trocar');
const btnRetry = document.getElementById('btn-retry');
const btnFundo = document.getElementById('btn-fundo');
const btnVoltar = document.getElementById('btn-voltar');
const btnSumir = document.getElementById('btn-sumir');
const fundoImg = document.getElementById('fundo-img');
const DPR = 1; // v5: canvas sem multiplicar por DPR (celular leve)

function marcarPasso(nome, estado){
  passosEl.hidden = false;
  const li = passosEl.querySelector(`[data-passo="${nome}"]`);
  if (li){ li.classList.remove('ativo','ok','falhou'); if (estado) li.classList.add(estado); }
}
function mostrarErro(titulo, e, dica){
  const detalhe = e ? `${e.name || 'Erro'}: ${e.message || e}` : '';
  erroEl.hidden = false;
  erroEl.innerHTML = '';
  const forte = document.createElement('strong'); forte.textContent = titulo; erroEl.append(forte);
  if (dica){ const p = document.createElement('div'); p.textContent = dica; erroEl.append(p); }
  if (detalhe){ const c = document.createElement('code'); c.textContent = 'Erro exato: ' + detalhe; erroEl.append(c); }
  console.error(titulo, e);
}
let carga = 0, raioAte = 0, raioDe = null, genki = 0;
let sumido = false, flashAte = 0, fundoFoto = null;
let gestoDesde = 0, gestoArmado = true, ultimoGesto = 0, contando = false;
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const demoOffset = parseFloat(params.get('t') || '0') || 0;

function redimensionar(){ canvas.width = innerWidth; canvas.height = innerHeight; }
addEventListener('resize', redimensionar);
addEventListener('orientationchange', ()=>setTimeout(redimensionar, 250));
redimensionar();

function tentarHorizontal(){
  // No celular, tenta travar deitado (só funciona em alguns navegadores/tela cheia).
  try{ screen.orientation?.lock?.('landscape').catch(()=>{}); }catch(e){}
}

// Converte ponto normalizado (0..1, espelhado) pra pixel cobrindo a tela (object-fit: cover)
function ponto(p){
  const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
  const escala = Math.max(canvas.width / vw, canvas.height / vh);
  const ox = (canvas.width - vw * escala) / 2, oy = (canvas.height - vh * escala) / 2;
  return { x: ox + (espelhado ? 1 - p.x : p.x) * vw * escala, y: oy + p.y * vh * escala };
}
const dist = (a,b)=>Math.hypot(a.x-b.x, a.y-b.y);

// ---------- Mapeamento de mão melhor: suavização + tolerância a falhas ----------
// Guarda as mãos suavizadas; casa cada mão nova com a anterior pelo pulso,
// mistura (lerp adaptativo) pra tirar o tremor e segura a mão por até 220ms
// se a IA perder um quadro — sem piscar nem pular.
let maosSuaves = []; // [{pts:[{x,y}...], visto:timestamp}]
function suavizar(maosBrutas, agora){
  const usadas = new Set();
  const resultado = [];
  for (const bruta of maosBrutas.slice(0,2)){
    let melhor = -1, melhorD = 0.30;
    maosSuaves.forEach((antiga, i)=>{
      if (usadas.has(i)) return;
      const d = dist(antiga.pts[0], bruta[0]);
      if (d < melhorD){ melhorD = d; melhor = i; }
    });
    let pts;
    if (melhor >= 0){
      usadas.add(melhor);
      const antiga = maosSuaves[melhor].pts;
      pts = bruta.map((p, i)=>{
        const movimento = dist(antiga[i], p);
        // mão parada = suaviza forte (sem tremor); mão rápida = acompanha de perto
        const alfa = Math.min(0.85, 0.30 + movimento * 6);
        return { x: antiga[i].x + (p.x - antiga[i].x) * alfa,
                 y: antiga[i].y + (p.y - antiga[i].y) * alfa };
      });
    } else {
      pts = bruta.map(p=>({x:p.x, y:p.y}));
    }
    resultado.push({ pts, visto: agora });
  }
  // mão que sumiu há pouquinho continua desenhada (anti-piscada)
  maosSuaves.forEach((antiga, i)=>{
    if (!usadas.has(i) && resultado.length < 2 && agora - antiga.visto < 220)
      resultado.push(antiga);
  });
  maosSuaves = resultado;
  return resultado.map(m=>m.pts);
}

function desenharEsqueleto(maos){
  const dpr = DPR;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const mao of maos){
    const px = mao.map(ponto);
    // palma preenchida translúcida
    ctx.beginPath();
    [0,5,9,13,17].forEach((i,j)=> j ? ctx.lineTo(px[i].x, px[i].y) : ctx.moveTo(px[i].x, px[i].y));
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,210,31,.14)'; ctx.fill();
    ctx.strokeStyle = '#ffd21f'; ctx.lineWidth = 3;
    ctx.beginPath();
    for (const [a,b] of CONEXOES){ ctx.moveTo(px[a].x, px[a].y); ctx.lineTo(px[b].x, px[b].y); }
    ctx.stroke();
    px.forEach((q, i)=>{
      ctx.beginPath(); ctx.arc(q.x, q.y, PONTAS.has(i) ? 5 : 3.5, 0, 7);
      ctx.fillStyle = PONTAS.has(i) ? '#ffffff' : '#fff3b0'; ctx.fill();
    });
  }
}

function esfera(x, y, r, cor1, cor2){
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(.35, cor1); g.addColorStop(1, cor2);
  ctx.fillStyle = g; ctx.shadowColor = cor1; ctx.shadowBlur = 0;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  for (let i=0;i<7;i++){
    const a = Math.random()*Math.PI*2, d = r*(1+Math.random()*.55);
    ctx.strokeStyle = cor1; ctx.lineWidth = 2.5*DPR;
    ctx.beginPath(); ctx.moveTo(x+Math.cos(a)*r*.8, y+Math.sin(a)*r*.8);
    ctx.lineTo(x+Math.cos(a)*d, y+Math.sin(a)*d); ctx.stroke();
  }
}

function mostrarPoder(texto, genkiMode){
  if (!texto){ poderEl.hidden = true; return; }
  poderEl.hidden = false; poderEl.textContent = texto;
  poderEl.classList.toggle('genki', !!genkiMode);
}

function desenharFlash(agora){
  const a = 1 - (flashAte - agora) / 650;
  ctx.fillStyle = `rgba(255,255,255,${Math.max(0, .85 - a * .85)})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(126,226,255,.9)'; ctx.lineWidth = 3 * DPR;
  for (let i=0;i<26;i++){
    const y = Math.random()*canvas.height, x = Math.random()*canvas.width;
    const l = (80 + Math.random()*220) * DPR;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + l, y); ctx.stroke();
  }
}

function ficarInvisivel(agora){
  sumido = true; flashAte = agora + 650;
  if (fundoFoto) { fundoImg.src = fundoFoto; fundoImg.hidden = false; }
  video.style.visibility = 'hidden'; // esconde, NUNCA pausa (deteccao continua)
  ctx.clearRect(0,0,canvas.width,canvas.height);
  btnVoltar.hidden = false; btnSumir.hidden = true; invisivelEl.hidden = false;
  mostrarPoder('TELETRANSPORTE', true);
  setTimeout(()=>{ if (sumido) mostrarPoder('', false); }, 700);
  statusEl.textContent = '👻 TELETRANSPORTE! você está invisível';
}
function reaparecer(agora){
  sumido = false; flashAte = agora + 650;
  fundoImg.hidden = true;
  video.style.visibility = 'visible';
  if (video.paused) video.play().catch(()=>{});
  btnVoltar.hidden = true; btnSumir.hidden = false; invisivelEl.hidden = true;
  statusEl.textContent = '✌️ você voltou!';
}
btnSumir.addEventListener('click', ()=>{
  if (sumido) return;
  if (fundoFoto) ficarInvisivel(performance.now());
  else { statusEl.textContent = '📷 primeiro fotografe o fundo vazio, depois Sumir agora'; fotografarFundoComContagem(); }
});
btnVoltar.addEventListener('click', ()=>{ if (sumido) reaparecer(performance.now()); });

// ---------- Fotografar fundo (com contagem pra sair do quadro) ----------
function capturarFundo(){
  const c = document.createElement('canvas');
  if (demo){ const d = cenaDemo(); c.width = Math.min(640, d.width); c.height = Math.round(c.width * d.height / d.width); c.getContext('2d').drawImage(d,0,0,c.width,c.height); }
  else {
    if (!video.videoWidth) return false;
    const escala = Math.min(1, 640 / video.videoWidth);
    c.width = Math.round(video.videoWidth*escala); c.height = Math.round(video.videoHeight*escala);
    const f = c.getContext('2d');
    f.save(); if (espelhado){ f.translate(c.width,0); f.scale(-1,1); }
    f.drawImage(video, 0, 0, c.width, c.height); f.restore();
  }
  fundoFoto = c.toDataURL('image/jpeg', .82);
  btnFundo.classList.add('pronto');
  btnFundo.textContent = '✅ Fundo pronto — refotografar';
  return true;
}
function fotografarFundoComContagem(){
  if (contando) return;
  if (!demo && !video.videoWidth){
    statusEl.textContent = '📷 abra a câmera primeiro pra fotografar o fundo';
    return;
  }
  contando = true;
  let n = 3;
  const mostrar = ()=>{
    contagemEl.hidden = false;
    contagemEl.innerHTML = '';
    const aviso = document.createElement('div'); aviso.className = 'aviso';
    aviso.textContent = '🏃 Saia do quadro! Fotografando o fundo vazio…';
    const numero = document.createElement('div'); numero.className = 'numero';
    numero.textContent = n;
    contagemEl.append(aviso, numero);
    statusEl.textContent = '📷 saia do quadro… ' + n;
  };
  mostrar();
  const timer = setInterval(()=>{
    n--;
    if (n > 0){ mostrar(); return; }
    clearInterval(timer);
    contagemEl.hidden = true; contando = false;
    if (capturarFundo())
      statusEl.textContent = '✅ fundo fotografado! Volte pro quadro e faça ✌️ dois dedos na testa';
  }, 1000);
}
btnFundo.addEventListener('click', fotografarFundoComContagem);

function processar(maosBrutas, agora){
  const maos = suavizar(maosBrutas, agora);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // --- Teletransporte: dois dedos na testa (tolerante) ---
  const doisDedosNaTesta = maos.some(m=>{
    const pulso = m[0];
    const estendido = (ponta,meio)=>dist(m[ponta],pulso) > dist(m[meio],pulso) * 1.02;
    const naoEstendido = (ponta,meio)=>dist(m[ponta],pulso) < dist(m[meio],pulso) * 1.38;
    const dedos = estendido(8,6) && estendido(12,10) && naoEstendido(16,14) && naoEstendido(20,18);
    const naTesta = m[8].y < 0.68 && m[12].y < 0.70 && m[8].x > 0.03 && m[8].x < 0.97;
    return dedos && naTesta;
  });
  if (doisDedosNaTesta && !contando){
    ultimoGesto = agora;
    if (!gestoDesde) gestoDesde = agora;
    // confirmação curta (350ms) e só dispara uma vez até soltar o gesto
    if (gestoArmado && agora - gestoDesde > 150){
      gestoArmado = false;
      if (sumido) reaparecer(agora);
      else if (fundoFoto) ficarInvisivel(agora);
      else {
        // sem fundo fotografado não dá pra sumir de verdade: fotografa automático
        statusEl.textContent = '📷 primeiro o fundo vazio! Saia do quadro…';
        fotografarFundoComContagem();
      }
    }
  } else {
    gestoDesde = 0;
    if (agora - ultimoGesto > 300) gestoArmado = true; // soltou: arma de novo
  }

  // --- Invisível de verdade: só o fundo fotografado, sem esqueleto nem efeitos ---
  if (sumido){ return; } // fundo e <img> por cima, zero processamento por frame

  desenharEsqueleto(maos);
  if (agora < flashAte){ desenharFlash(agora); mostrarPoder('TELETRANSPORTE', true); return; }

  const pulsos = maos.map(m => ponto(m[0]));
  let texto = '', modoGenki = false;

  if (maos.length >= 2){
    const [a, b] = pulsos;
    const meio = { x:(a.x+b.x)/2, y:(a.y+b.y)/2 };
    const distancia = dist(a, b);
    const maosPraCima = maos.every(m => m[0].y < 0.40 && m[12].y < m[0].y + 0.05);
    if (maosPraCima){
      genki = Math.min(1, genki + 0.008); carga = Math.max(0, carga - .02);
      const r = (30 + genki * 150) * DPR * (1 + Math.sin(agora/140)*.04);
      esfera(meio.x, Math.min(a.y, b.y) - r * .9, r, 'rgba(126,226,255,.95)', 'rgba(56,182,255,0)');
      texto = 'GENKI DAMA'; modoGenki = true;
      statusEl.textContent = '🙌 segurando a Genki Dama… ' + Math.round(genki*100) + '%';
    } else {
      genki = Math.max(0, genki - .02);
      if (distancia < canvas.width * 0.27){ // margem maior: mais fácil juntar
        carga = Math.min(1, carga + 0.012);
        const r = (16 + carga * 74) * DPR * (1 + Math.sin(agora/70)*.09);
        esfera(meio.x, meio.y, r, 'rgba(126,226,255,.95)', 'rgba(56,182,255,0)');
        texto = carga > .25 ? 'KAMEHAMEHA' : 'KAME… HAME…';
        statusEl.textContent = carga >= 1 ? '💥 SOLTA! afaste as mãos!' : '🤲 carregando… ' + Math.round(carga*100) + '%';
      } else if (carga > .45 && agora > raioAte){
        raioAte = agora + 900; raioDe = meio; carga = 0;
        statusEl.textContent = '💥 KAMEHAMEHA!!!';
      } else {
        carga = Math.max(0, carga - .01);
        statusEl.textContent = '🖐️ junte as mãos ou levante as duas';
      }
    }
  } else {
    carga = Math.max(0, carga - .01); genki = Math.max(0, genki - .02);
    if (!contando)
      statusEl.textContent = maos.length ? '👋 mão detectada! mostre a outra' : '👀 procurando suas mãos…';
  }

  if (agora < raioAte && raioDe){
    texto = 'KAMEHAMEHA';
    const tremor = () => (Math.random()-.5) * 26 * DPR;
    for (const [largura, cor] of [[150,'rgba(56,182,255,.35)'],[92,'rgba(126,226,255,.75)'],[44,'rgba(255,255,255,.95)']]){
      ctx.strokeStyle = cor; ctx.lineWidth = largura * DPR; ctx.lineCap = 'round';
      
      ctx.beginPath(); ctx.moveTo(raioDe.x, raioDe.y);
      ctx.lineTo(canvas.width/2 + tremor(), -60); ctx.stroke();
    }
    ctx.shadowBlur = 0;
    esfera(raioDe.x, raioDe.y, 66*DPR, 'rgba(126,226,255,.95)', 'rgba(56,182,255,0)');
  }
  mostrarPoder(texto, modoGenki);
}

// ---------- Modo demo: mãos animadas sem câmera (QA / prévia) ----------
function cenaDemo(){
  // "quarto vazio" desenhado: é o fundo que cobre a pessoa no teletransporte demo
  const c = document.createElement('canvas');
  c.width = canvas.width; c.height = canvas.height;
  const f = c.getContext('2d');
  const g = f.createLinearGradient(0,0,0,c.height);
  g.addColorStop(0,'#2a3566'); g.addColorStop(.7,'#1a2247'); g.addColorStop(1,'#0b1026');
  f.fillStyle = g; f.fillRect(0,0,c.width,c.height);
  f.fillStyle = 'rgba(255,210,31,.16)';
  f.beginPath(); f.arc(c.width*.82, c.height*.22, c.height*.13, 0, 7); f.fill(); // "janela"
  f.fillStyle = 'rgba(0,0,0,.35)';
  f.fillRect(0, c.height*.8, c.width, c.height*.2); // chão
  f.fillStyle = 'rgba(255,255,255,.5)';
  f.font = `700 ${Math.max(15, c.height*.032)}px system-ui`;
  f.textAlign = 'center';
  f.fillText('quarto vazio (fundo fotografado)', c.width/2, c.height*.92);
  return c;
}
function maoFalsa(cx, cy, abertura, tempo){
  const pts = [{x:cx, y:cy}];
  const dedos = [[-.028,-.018],[-.026,-.042],[-.009,-.052],[.009,-.047],[.026,-.036]];
  for (const [dx, dy] of dedos)
    for (let j=1;j<=4;j++)
      pts.push({ x: cx + dx*j*abertura + Math.sin(tempo/300+j)*.002, y: cy + dy*j });
  return pts.slice(0,21);
}
function maoTeletransporte(tempo){
  const m = maoFalsa(.5,.34,1,tempo);
  m[16] = {x:.53,y:.30}; m[20] = {x:.55,y:.31}; // anelar/mindinho dobrados
  return [m];
}
function loopDemo(agora){
  if (!rodando) return;
  const t = (agora/1000 + demoOffset) % 19;
  let maos;
  if (t < 4){ // juntas carregando
    const d = .16 - Math.min(1,t/1.2)*.09;
    maos = [maoFalsa(.5-d,.62,1,agora), maoFalsa(.5+d,.62,-1,agora)];
  } else if (t < 5.2){ // afasta -> raio
    const d = .07 + (t-4)*.3;
    maos = [maoFalsa(.5-d,.62,1,agora), maoFalsa(.5+d,.62,-1,agora)];
  } else if (t < 9){ // genki dama
    maos = [maoFalsa(.38,.26,1,agora), maoFalsa(.62,.26,-1,agora)];
  } else if (t < 11.5) { // acenando
    maos = [maoFalsa(.5+Math.sin(agora/220)*.08,.55,1,agora)];
  } else if (t < 15) { // dois dedos na testa -> some e FICA invisível
    maos = maoTeletransporte(agora);
  } else if (t < 16) { // solta o gesto (continua invisível)
    maos = [maoFalsa(.5,.6,1,agora)];
  } else { // repete o gesto -> volta
    maos = maoTeletransporte(agora);
  }
  if (!params.has('slow') || agora - (loopDemo.ultimo||0) >= 66){ loopDemo.ultimo = agora; processar(maos, agora); }
  requestAnimationFrame(loopDemo);
}

// ---------- Câmera + MediaPipe (robusto, igual v2) ----------
function pararStream(){
  if (streamAtual){ streamAtual.getTracks().forEach(t=>t.stop()); streamAtual = null; }
  video.srcObject = null;
}
function esperarVideoPronto(){
  return new Promise((resolve, reject)=>{
    const limite = setTimeout(()=>reject(Object.assign(new Error('A câmera abriu, mas o vídeo não começou em 8 segundos.'),{name:'TimeoutError'})), 8000);
    const pronto = async ()=>{
      clearTimeout(limite);
      try{ video.muted = true; await video.play(); resolve(); }
      catch(e){ reject(e); }
    };
    if (video.readyState >= 2 && video.videoWidth) pronto();
    else video.addEventListener('loadedmetadata', pronto, { once:true });
  });
}
async function abrirCamera(facing){
  if (!window.isSecureContext) throw Object.assign(new Error('A página não está em HTTPS (contexto seguro), então o navegador bloqueia a câmera.'),{name:'InsecureContextError'});
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('navigator.mediaDevices.getUserMedia não existe neste navegador.'),{name:'NotSupportedError'});
  const tentativas = [
    { video:{ width:{ideal:640}, height:{ideal:480}, frameRate:{ideal:24, max:30}, facingMode:{ideal:facing} }, audio:false },
    { video:{ width:{ideal:480}, height:{ideal:640}, frameRate:{ideal:24, max:30}, facingMode:{ideal:facing} }, audio:false },
    { video:{ facingMode:{ideal:facing} }, audio:false },
    { video:true, audio:false },
  ];
  let ultimoErro = null;
  for (const constraints of tentativas){
    try{
      pararStream();
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamAtual = stream;
      video.srcObject = stream;
      video.playsInline = true; video.muted = true; video.autoplay = true;
      await esperarVideoPronto();
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings ? track.getSettings() : {};
      facingAtual = settings.facingMode || facing;
      espelhado = facingAtual !== 'environment';
      video.classList.toggle('sem-espelho', !espelhado);
      return stream;
    }catch(e){
      ultimoErro = e;
      console.warn('Tentativa de câmera falhou:', constraints, e);
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') break;
    }
  }
  throw ultimoErro || new Error('Não foi possível abrir a câmera.');
}
async function carregarIA(){
  marcarPasso('ia','ativo');
  statusEl.textContent = '📷 câmera aberta! carregando a IA das mãos…';
  let vision=null, fileset=null, erroCDN=null;
  for (const base of ['https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
                      'https://unpkg.com/@mediapipe/tasks-vision@0.10.14']){
    try{
      vision = await import(base + '/vision_bundle.mjs');
      fileset = await vision.FilesetResolver.forVisionTasks(base + '/wasm');
      break;
    }catch(e){ erroCDN=e; console.warn('CDN MediaPipe falhou:', base, e); }
  }
  if (!vision || !fileset) throw erroCDN || new Error('Não foi possível baixar a IA das mãos.');
  const opcoes = delegate => ({
    baseOptions:{ modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate },
    runningMode:'VIDEO', numHands:2,
    // confiança um pouco menor = pega a mão mais fácil (a suavização segura o tremor)
    minHandDetectionConfidence:.3, minHandPresenceConfidence:.3, minTrackingConfidence:.3 });
  try{
    landmarker = await vision.HandLandmarker.createFromOptions(fileset, opcoes('GPU'));
  }catch(eGpu){
    console.warn('MediaPipe GPU falhou, tentando CPU:', eGpu);
    statusEl.textContent = '📷 câmera aberta! IA no modo compatível (CPU)…';
    landmarker = await vision.HandLandmarker.createFromOptions(fileset, opcoes('CPU'));
  }
  marcarPasso('ia','ok'); marcarPasso('pronto','ok');
  btnRetry.hidden = true;
  statusEl.textContent = '👀 procurando suas mãos…';
}
async function iniciarCamera(facing = facingAtual){
  if (abrindoCamera) return;
  abrindoCamera = true;
  btnCamera.disabled = true;
  tentarHorizontal();
  erroEl.hidden = true; erroEl.classList.remove('flutuante');
  document.querySelector('.cartao').append(erroEl);
  passosEl.hidden = false;
  ['permissao','camera','ia','pronto'].forEach(p=>marcarPasso(p,''));
  marcarPasso('permissao','ativo');
  statusEl.textContent = '📷 pedindo permissão da câmera…';
  try{
    await abrirCamera(facing);
    marcarPasso('permissao','ok'); marcarPasso('camera','ok');
    inicio.hidden = true;
    controlesEl.hidden = false;
    btnFundo.hidden = false;
    statusEl.textContent = '📷 câmera aberta! você está na tela';
    try{
      await carregarIA();
    }catch(eIA){
      marcarPasso('ia','falhou');
      btnRetry.hidden = false;
      statusEl.textContent = '📷 câmera aberta, mas a IA das mãos não carregou';
      inicio.hidden = true;
      document.querySelector('.palco').append(erroEl);
      erroEl.classList.add('flutuante');
      mostrarErro('Sua câmera abriu ✅, mas a IA das mãos falhou ao carregar.',
        eIA, 'Confira a internet e toque em "Tentar de novo". Você continua aparecendo atrás deste aviso.');
      return;
    }
    if (!rodando){ rodando = true; requestAnimationFrame(loopCamera); }
  }catch(e){
    marcarPasso('permissao','falhou');
    inicio.hidden = false;
    controlesEl.hidden = true;
    const dicas = {
      NotAllowedError:'A câmera foi bloqueada. Toque no cadeado/ícone da câmera na barra do navegador, permita o acesso e tente de novo.',
      NotFoundError:'Nenhuma câmera foi encontrada neste aparelho.',
      NotReadableError:'A câmera está ocupada por outro aplicativo. Feche Zoom/Meet/câmera do celular e tente de novo.',
      OverconstrainedError:'A câmera não aceitou a resolução pedida.',
      AbortError:'A abertura da câmera foi interrompida. Tente de novo.',
    };
    mostrarErro('Não consegui abrir a câmera.', e, dicas[e?.name] || 'Tente no Chrome atualizado, ou veja o modo demo sem câmera.');
    statusEl.textContent = 'sem câmera por enquanto';
    erroEl.scrollIntoView({behavior:'smooth', block:'center'});
  }finally{
    abrindoCamera = false;
    btnCamera.disabled = false;
  }
}
const mini = document.createElement('canvas'); const miniCtx = mini.getContext('2d');
let ultimaDeteccao = 0;
function loopCamera(agora){
  if (!rodando) return;
  // v5: deteccao no maximo ~15/s, em frame reduzido (320px) — video roda livre
  if (agora - ultimaDeteccao >= 66 && video.readyState >= 2 && video.videoWidth){
    ultimaDeteccao = agora;
    try{
      const esc = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
      mini.width = Math.max(2, Math.round(video.videoWidth*esc));
      mini.height = Math.max(2, Math.round(video.videoHeight*esc));
      miniCtx.drawImage(video, 0, 0, mini.width, mini.height);
      const r = landmarker.detectForVideo(mini, agora);
      processar(r.landmarks || [], agora);
    }catch(e){ /* quadro pulado */ }
  }
  requestAnimationFrame(loopCamera);
}

btnCamera.addEventListener('click', ()=>iniciarCamera(facingAtual));
btnTrocar.addEventListener('click', ()=>iniciarCamera(facingAtual === 'environment' ? 'user' : 'environment'));
btnRetry.addEventListener('click', ()=>iniciarCamera(facingAtual));
document.getElementById('btn-demo').addEventListener('click', ()=>{
  inicio.hidden = true; rodando = true; controlesEl.hidden = false; btnFundo.hidden = false;
  tentarHorizontal();
  capturarFundo(); // no demo o "fundo fotografado" é o quarto vazio desenhado
  statusEl.textContent = '🎬 modo demo — mãos animadas';
  requestAnimationFrame(loopDemo);
});
if (demo) document.getElementById('btn-demo').click();
