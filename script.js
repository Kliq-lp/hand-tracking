// Hand Tracking estilo Dragon Ball — MediaPipe Hands (tasks-vision) no navegador.
// Gestos: mãos juntas = carrega Kamehameha, afastar = raio. Mãos pra cima = Genki Dama.
const video = document.getElementById('camera');
const canvas = document.getElementById('tela');
const ctx = canvas.getContext('2d');
const inicio = document.getElementById('inicio');
const statusEl = document.getElementById('status');
const poderEl = document.getElementById('poder');
const erroEl = document.getElementById('erro');

const CONEXOES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
let landmarker = null, rodando = false, ultimoTempoVideo = -1;
let carga = 0, raioAte = 0, raioDe = null, genki = 0;
let sumido=false, flashAte=0, gestoDesde=0, fundoFoto=null;
const demo = new URLSearchParams(location.search).has('demo');

function redimensionar(){ canvas.width = innerWidth * devicePixelRatio; canvas.height = innerHeight * devicePixelRatio; }
addEventListener('resize', redimensionar); redimensionar();

// Converte ponto normalizado (0..1, espelhado) pra pixel cobrindo a tela (object-fit: cover)
function ponto(p){
  const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
  const escala = Math.max(canvas.width / vw, canvas.height / vh);
  const ox = (canvas.width - vw * escala) / 2, oy = (canvas.height - vh * escala) / 2;
  return { x: ox + (1 - p.x) * vw * escala, y: oy + p.y * vh * escala };
}
const dist = (a,b)=>Math.hypot(a.x-b.x, a.y-b.y);

function desenharEsqueleto(maos){
  ctx.lineCap = 'round';
  for (const mao of maos){
    ctx.strokeStyle = '#ffd21f'; ctx.lineWidth = 4 * devicePixelRatio;
    ctx.shadowColor = 'rgba(255,210,31,.8)'; ctx.shadowBlur = 12 * devicePixelRatio;
    for (const [a,b] of CONEXOES){
      const pa = ponto(mao[a]), pb = ponto(mao[b]);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    }
    ctx.fillStyle = '#fff3b0';
    for (const p of mao){ const q = ponto(p); ctx.beginPath(); ctx.arc(q.x, q.y, 4.5*devicePixelRatio, 0, 7); ctx.fill(); }
  }
  ctx.shadowBlur = 0;
}

function esfera(x, y, r, cor1, cor2){
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(.35, cor1); g.addColorStop(1, cor2);
  ctx.fillStyle = g; ctx.shadowColor = cor1; ctx.shadowBlur = r * .9;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  // faíscas
  for (let i=0;i<7;i++){
    const a = Math.random()*Math.PI*2, d = r*(1+Math.random()*.55);
    ctx.strokeStyle = cor1; ctx.lineWidth = 2.5*devicePixelRatio;
    ctx.beginPath(); ctx.moveTo(x+Math.cos(a)*r*.8, y+Math.sin(a)*r*.8);
    ctx.lineTo(x+Math.cos(a)*d, y+Math.sin(a)*d); ctx.stroke();
  }
}

function mostrarPoder(texto, genkiMode){
  if (!texto){ poderEl.hidden = true; return; }
  poderEl.hidden = false; poderEl.textContent = texto;
  poderEl.classList.toggle('genki', !!genkiMode);
}

function processar(maos, agora){
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // --- Teletransporte: dois dedos na testa ---
  const doisDedosNaTesta = maos.some(m=>{
    const pulso=m[0], estendido=(ponta,meio)=>dist(m[ponta],pulso)>dist(m[meio],pulso)*1.15;
    const dobrado=(ponta,meio)=>dist(m[ponta],pulso)<dist(m[meio],pulso)*1.1;
    return estendido(8,6)&&estendido(12,10)&&dobrado(16,14)&&dobrado(20,18)
      && m[8].y<0.38 && m[8].x>0.30 && m[8].x<0.70;
  });
  if (doisDedosNaTesta){
    if (!gestoDesde) gestoDesde=agora;
    if (agora-gestoDesde>450){
      sumido=!sumido; flashAte=agora+650; gestoDesde=agora+1200;
      statusEl.textContent = sumido ? '✌️ TELETRANSPORTE! você sumiu' : '✌️ voltou!';
    }
  } else gestoDesde=0;
  if (sumido){
    if (fundoFoto) ctx.drawImage(fundoFoto,0,0,canvas.width,canvas.height);
    else { ctx.fillStyle='rgba(11,16,38,.92)'; ctx.fillRect(0,0,canvas.width,canvas.height); }
  }
  desenharEsqueleto(maos);
  if (agora<flashAte){
    const a=1-(flashAte-agora)/650;
    ctx.fillStyle=`rgba(255,255,255,${Math.max(0,.85-a*.85)})`; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle='rgba(126,226,255,.9)'; ctx.lineWidth=3*devicePixelRatio;
    for(let i=0;i<26;i++){const y=Math.random()*canvas.height,x=Math.random()*canvas.width,l=(80+Math.random()*220)*devicePixelRatio;
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+l,y);ctx.stroke();}
    mostrarPoder('TELETRANSPORTE', true); return;
  }
  if (sumido){ mostrarPoder('',false); return; }
  const pulsos = maos.map(m => ponto(m[0]));
  let texto = '', modoGenki = false;

  if (maos.length >= 2){
    const [a, b] = pulsos;
    const meio = { x:(a.x+b.x)/2, y:(a.y+b.y)/2 };
    const distancia = dist(a, b);
    const maosPraCima = maos.every(m => m[0].y < 0.30 && m[12].y < m[0].y);
    if (maosPraCima){
      genki = Math.min(1, genki + 0.008); carga = Math.max(0, carga - .02);
      const r = (30 + genki * 150) * devicePixelRatio * (1 + Math.sin(agora/140)*.04);
      esfera(meio.x, Math.min(a.y, b.y) - r * .9, r, 'rgba(126,226,255,.95)', 'rgba(56,182,255,0)');
      texto = 'GENKI DAMA'; modoGenki = true;
      statusEl.textContent = '🙌 segurando a Genki Dama… ' + Math.round(genki*100) + '%';
    } else {
      genki = Math.max(0, genki - .02);
      if (distancia < canvas.width * 0.20){
        carga = Math.min(1, carga + 0.012);
        const r = (16 + carga * 74) * devicePixelRatio * (1 + Math.sin(agora/70)*.09);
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
    statusEl.textContent = maos.length ? '👋 mão detectada! mostre a outra' : '👀 procurando suas mãos…';
  }

  if (agora < raioAte && raioDe){
    texto = 'KAMEHAMEHA';
    const tremor = () => (Math.random()-.5) * 26 * devicePixelRatio;
    for (const [largura, cor] of [[150,'rgba(56,182,255,.35)'],[92,'rgba(126,226,255,.75)'],[44,'rgba(255,255,255,.95)']]){
      ctx.strokeStyle = cor; ctx.lineWidth = largura * devicePixelRatio; ctx.lineCap = 'round';
      ctx.shadowColor = '#38b6ff'; ctx.shadowBlur = 60 * devicePixelRatio;
      ctx.beginPath(); ctx.moveTo(raioDe.x, raioDe.y);
      ctx.lineTo(canvas.width/2 + tremor(), -60); ctx.stroke();
    }
    ctx.shadowBlur = 0;
    esfera(raioDe.x, raioDe.y, 66*devicePixelRatio, 'rgba(126,226,255,.95)', 'rgba(56,182,255,0)');
  }
  mostrarPoder(texto, modoGenki);
}

// ---------- Modo demo: mãos animadas sem câmera (QA / prévia) ----------
function maoFalsa(cx, cy, abertura, tempo){
  const pts = [{x:cx, y:cy}];
  const dedos = [[-.028,-.018],[-.026,-.042],[-.009,-.052],[.009,-.047],[.026,-.036]];
  for (const [dx, dy] of dedos)
    for (let j=1;j<=4;j++)
      pts.push({ x: cx + dx*j*abertura + Math.sin(tempo/300+j)*.002, y: cy + dy*j });
  return pts.slice(0,21);
}
function loopDemo(agora){
  if (!rodando) return;
  const t = (agora/1000) % 16;
  let maos;
  if (t < 4){ // juntas carregando
    const d = .16 - Math.min(1,t/1.2)*.09;
    maos = [maoFalsa(.5-d,.62,1,agora), maoFalsa(.5+d,.62,-1,agora)];
  } else if (t < 5.2){ // afasta -> raio
    const d = .07 + (t-4)*.3;
    maos = [maoFalsa(.5-d,.62,1,agora), maoFalsa(.5+d,.62,-1,agora)];
  } else if (t < 9){ // genki dama
    maos = [maoFalsa(.38,.26,1,agora), maoFalsa(.62,.26,-1,agora)];
  } else if (t < 12.6) { // acenando
    maos = [maoFalsa(.5+Math.sin(agora/220)*.08,.55,1,agora)];
  } else { // dois dedos na testa (teletransporte)
    const m = maoFalsa(.5,.34,1,agora);
    m[16]={x:.53,y:.30}; m[20]={x:.55,y:.31}; // anelar/mindinho dobrados
    maos=[m];
  }
  processar(maos, agora);
  requestAnimationFrame(loopDemo);
}

// ---------- Câmera + MediaPipe ----------
async function iniciarCamera(){
  erroEl.hidden = true;
  statusEl.textContent = '⏳ carregando o rastreador de mãos…';
  try{
    const stream = await navigator.mediaDevices.getUserMedia({
      video:{ width:{ideal:960}, height:{ideal:540}, facingMode:'user' }, audio:false });
    video.srcObject = stream;
    await video.play();
    const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
    landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions:{ modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
                    delegate:'GPU' },
      runningMode:'VIDEO', numHands:2,
      minHandDetectionConfidence:.5, minHandPresenceConfidence:.5, minTrackingConfidence:.5 });
    inicio.hidden = true; rodando = true; btnFundo.hidden=false;
    statusEl.textContent = '👀 procurando suas mãos…';
    requestAnimationFrame(loopCamera);
  }catch(e){
    console.error(e);
    erroEl.hidden = false;
    erroEl.textContent = e && e.name === 'NotAllowedError'
      ? '📷 A câmera foi bloqueada. Toque no cadeado/ícone da câmera na barra do navegador, permita o acesso e tente de novo — ou veja o modo demo.'
      : '😕 Não consegui abrir a câmera neste aparelho/navegador. Tente no Chrome atualizado, ou veja o modo demo sem câmera.';
    statusEl.textContent = 'sem câmera por enquanto';
  }
}
function loopCamera(agora){
  if (!rodando) return;
  if (video.currentTime !== ultimoTempoVideo && video.readyState >= 2){
    ultimoTempoVideo = video.currentTime;
    try{
      const r = landmarker.detectForVideo(video, agora);
      processar(r.landmarks || [], agora);
    }catch(e){ /* quadro pulado */ }
  }
  requestAnimationFrame(loopCamera);
}

document.getElementById('btn-camera').addEventListener('click', iniciarCamera);
const btnFundo=document.getElementById('btn-fundo');
btnFundo.addEventListener('click',()=>{
  if(!video.videoWidth){ statusEl.textContent='📷 abra a câmera primeiro, saia do quadro e fotografe o fundo'; return; }
  fundoFoto=document.createElement('canvas');
  fundoFoto.width=canvas.width; fundoFoto.height=canvas.height;
  const f=fundoFoto.getContext('2d');
  const escala=Math.max(canvas.width/video.videoWidth,canvas.height/video.videoHeight);
  const w=video.videoWidth*escala,h=video.videoHeight*escala;
  f.save(); f.translate(canvas.width,0); f.scale(-1,1);
  f.drawImage(video,(canvas.width-w)/2,(canvas.height-h)/2,w,h); f.restore();
  statusEl.textContent='📷 fundo fotografado! agora dois dedos na testa ✌️';
});
document.getElementById('btn-demo').addEventListener('click', ()=>{
  inicio.hidden = true; rodando = true; btnFundo.hidden=false;
  statusEl.textContent = '🎬 modo demo — mãos animadas';
  requestAnimationFrame(loopDemo);
});
if (demo) document.getElementById('btn-demo').click();
