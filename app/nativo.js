/* Ponte do programa de PC "Carreira FIFA".
   Só é carregada quando o app roda pelo programa (o servidor local injeta este arquivo).
   Faz o papel do Claude: banco de dados, IA (com a chave do usuário) e acesso ao PC. */
(()=>{
'use strict';
const TK=window.__NT;if(!TK)return;
window.NATIVO={versao:window.__NV||0,exe:window.__NEXE||0};

async function api(rota,corpo,bin){
  const r=await fetch('/api/'+rota,{method:'POST',headers:{'X-NT':TK,'Content-Type':'application/json'},body:JSON.stringify(corpo||{})});
  if(bin&&r.ok)return new Uint8Array(await r.arrayBuffer());
  const j=await r.json().catch(()=>({erro:'resposta inválida'}));
  if(!r.ok||(j&&j.erro&&!Array.isArray(j))){const e=new Error(j.erro||('erro '+r.status));e.code=j.code;throw e}
  return j;
}
NATIVO.api=api;
const tst=(m,ms=4000)=>{const t=document.getElementById('toast');if(!t)return;t.textContent=m;t.style.display='block';clearTimeout(tst.h);tst.h=setTimeout(()=>t.style.display='none',ms)};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- banco de dados em arquivos (pasta "dados" do programa) ---------- */
const snap=(id,v)=>({id,exists:v!==undefined,data:()=>v===undefined?undefined:JSON.parse(JSON.stringify(v))});
function docRef(path){
  return{
    async get(){const r=await api('db/get',{path});return snap(path.split('/').pop(),r.exists?r.data:undefined)},
    async set(data){await api('db/set',{path,data})},
    async delete(){await api('db/del',{path})},
    collection(k){return colRef(path+'/'+k)}
  };
}
function colRef(path){
  return{
    async get(){const l=await api('db/list',{path});return{docs:l.map(x=>snap(x.id,x.data)),size:l.length}},
    doc(id){return docRef(path+'/'+id)}
  };
}
const DB={doc:docRef,collection:colRef};
const USER={id:async()=>'local',name:async()=>'',async get(){return{id:'local'}}};

/* ---------- IA com a chave do usuário ---------- */
let IACFG=null;
async function iaCfg(){if(!IACFG)IACFG=await api('ia/config').catch(()=>({provedor:'',temChave:false}));return IACFG}
const blob64=b=>new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(String(f.result).split(',')[1]);f.onerror=no;f.readAsDataURL(b)});
function extraiJson(t){
  t=String(t||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();
  try{return JSON.parse(t)}catch(e){}
  const i=Math.min(...['{','['].map(c=>{const k=t.indexOf(c);return k<0?1e9:k})),j=Math.max(t.lastIndexOf('}'),t.lastIndexOf(']'));
  if(i<1e9&&j>i)return JSON.parse(t.slice(i,j+1));
  throw new Error('a IA não respondeu em JSON');
}
const PT={rate_limited:'Limite da IA atingido por agora (no plano grátis, espere um minuto ou até amanhã).',chave_invalida:'A chave da IA não foi aceita. Confira em Ajustes > Programa de PC.',sem_internet:'Sem internet: a IA precisa de conexão.',modelo:'O modelo de IA escolhido não existe mais. Em Ajustes > Programa de PC, clique em "Testar e salvar".',vazio:'A IA não respondeu desta vez. Tente de novo.'};
const AI={
  async json(prompt,opts={}){
    const imagens=[];for(const b of (opts.images||[]))imagens.push({mime:b.type||'image/jpeg',b64:await blob64(b)});
    let r;
    try{r=await api('ia/rodar',{prompt,imagens,json:true})}
    catch(e){const x=new Error(e.message);x.code=e.code;x.pt=PT[e.code]||('A IA deu erro: '+e.message);throw x}
    try{return extraiJson(r.texto)}catch(e){const x=new Error(e.message);x.pt='A IA respondeu fora do formato. Tente de novo.';throw x}
  },
  async limits(){return{images:true}}
};

/* ---------- acesso ao PC (mesma interface que o app já usa) ---------- */
const handlers={atalho:{},tray:[]};
const DK={
  fs:{
    readdir:p=>api('fs/readdir',{path:p}),
    stat:p=>api('fs/stat',{path:p}),
    exists:p=>api('fs/exists',{path:p}).then(r=>r.v),
    readFile:(p,enc)=>enc==='utf8'||enc==='base64'?api('fs/read',{path:p,enc}).then(r=>r.v):api('fs/read',{path:p},true),
    writeFile:(p,data,enc)=>api('fs/write',{path:p,data:String(data),enc:enc==='base64'?'base64':'utf8'}),
    mkdir:p=>api('fs/mkdir',{path:p}),
    rm:p=>api('fs/rm',{path:p})
  },
  os:{homedir:()=>api('os/homedir').then(r=>r.v)},
  childProcess:{
    exec:(cmd,o={})=>api('proc/exec',{cmd,timeout:o.timeout||60000}),
    spawn(file,args){
      const ev={};let id=null,vivo=true;
      api('proc/spawn',{file,args}).then(r=>{id=r.id;const t=setInterval(async()=>{try{const s=await api('proc/state',{id});if(!s.vivo){vivo=false;clearInterval(t);(ev.exit||[]).forEach(f=>f(s.code))}}catch(e){}},5000)}).catch(e=>{vivo=false;(ev.error||[]).forEach(f=>f(e))});
      return{on(n,f){(ev[n]=ev[n]||[]).push(f);return this},kill:async()=>{if(id!=null&&vivo)await api('proc/kill',{id})}};
    }
  },
  globalShortcut:{
    async register(accel,cb){const r=await api('atalho/registrar',{accel});if(r.ok)handlers.atalho[accel]=cb;return r.ok},
    async unregisterAll(){handlers.atalho={};await api('atalho/limpar')}
  },
  tray:{
    async set(o){handlers.tray=(o.menu||[]).map(m=>m.click);await api('tray/menu',{menu:(o.menu||[]).map(m=>m.label)})},
    async remove(){handlers.tray=[];await api('tray/menu',{menu:null})}
  },
  notification:{show:o=>api('aviso',{title:o.title||'Auxiliar de Carreira',body:o.body||'',link:o.link||''})},
  ditado:()=>api('ditado'),
  window:{show:()=>api('focar')},
  permissions:{state:async()=> 'granted',request:async l=>Object.fromEntries((l||[]).map(k=>[k,'granted'])),manage:async()=>{}},
  install:{state:async()=>'app',request:async()=>'installed',open:async()=>{}},
  app:{dock:{setIcon:async()=>{}}}
};

window.claude={
  async use(n){
    if(n==='db')return DB;
    if(n==='user')return USER;
    if(n==='desktop')return DK;
    if(n==='sample'){const c=await iaCfg();return c.provedor&&c.temChave?AI:null}
    return null;
  }
};

/* ---------- narração com vozes naturais ----------
   Na janela própria (WebView2) só existem as vozes antigas do Windows. O programa mantém um
   Edge escondido que fala com as vozes naturais; aqui a voz do app é desviada para ele. */
const VZ={pend:{},seq:0,lista:null,real:window.speechSynthesis,RealU:window.SpeechSynthesisUtterance,falando:0,ouv:[]};
if(window.chrome&&window.chrome.webview&&VZ.real){
  class Utt{constructor(t){this.text=String(t??'');this.lang='';this.voice=null;this.rate=1;this.pitch=1;this.volume=1;this.onstart=this.onend=this.onerror=null}addEventListener(n,f){this['on'+n]=f}}
  const usaReal=()=>!VZ.lista;
  const fake={
    getVoices(){return usaReal()?VZ.real.getVoices():VZ.lista},
    speak(u){
      if(usaReal()){const r=new VZ.RealU(u.text);['lang','voice','rate','pitch','volume'].forEach(k=>{if(u[k])r[k]=u[k]});r.onstart=u.onstart;r.onend=u.onend;r.onerror=u.onerror;return VZ.real.speak(r)}
      const id=++VZ.seq;VZ.pend[id]=u;VZ.falando++;
      api('voz/falar',{id,texto:u.text,voz:u.voice&&u.voice.name,lang:u.lang,rate:u.rate,pitch:u.pitch,volume:u.volume}).catch(()=>{delete VZ.pend[id];VZ.falando=Math.max(0,VZ.falando-1);u.onerror&&u.onerror({error:'synthesis-failed'})});
    },
    cancel(){VZ.real.cancel();if(!usaReal()){VZ.pend={};VZ.falando=0;api('voz/parar').catch(()=>{})}},
    pause(){},resume(){},
    get speaking(){return usaReal()?VZ.real.speaking:VZ.falando>0},
    get pending(){return false},get paused(){return false},
    addEventListener(n,f){if(n==='voiceschanged')VZ.ouv.push(f);VZ.real.addEventListener(n,f)},
    removeEventListener(n,f){VZ.ouv=VZ.ouv.filter(x=>x!==f);VZ.real.removeEventListener(n,f)}
  };
  Object.defineProperty(window,'speechSynthesis',{value:fake,configurable:true});
  window.SpeechSynthesisUtterance=Utt;
  VZ.carregar=async()=>{try{const r=await api('voz/vozes');if(r&&Array.isArray(r.vozes)&&r.vozes.some(v=>/online|natural/i.test(v.name))){VZ.lista=r.vozes.map(v=>({name:v.name,lang:v.lang,localService:!!v.localService,default:false,voiceURI:v.name}));VZ.ouv.forEach(f=>{try{f()}catch(e){}})}}catch(e){}};
  VZ.evento=e=>{const u=VZ.pend[e.id];if(!u)return;if(e.ev==='inicio'){u.onstart&&u.onstart({});return}delete VZ.pend[e.id];VZ.falando=Math.max(0,VZ.falando-1);if(e.ev==='fim')u.onend&&u.onend({});else if(e.ev==='erro')u.onerror&&u.onerror({error:'synthesis-failed'})};
  api('voz/iniciar').catch(()=>{});VZ.carregar();
}
NATIVO.voz=VZ;

/* ---------- eventos do programa (atalho, bandeja, atualização) ---------- */
(async function loop(){
  for(;;){
    try{
      const l=await api('eventos');
      for(const e of l){
        if(e.tipo==='voz'){VZ.evento&&VZ.evento(e)}
        else if(e.tipo==='vozes'){VZ.carregar&&VZ.carregar()}
        else if(e.tipo==='atalho'){const f=handlers.atalho[e.accel];if(f)try{f()}catch(x){}}
        else if(e.tipo==='aviso'&&e.link){if(location.hash!==e.link)location.hash=e.link}
        else if(e.tipo==='tray'){const f=handlers.tray[e.i];if(f)try{f()}catch(x){}}
        else if(e.tipo==='atualizado')faixa(`Chegou a versão ${e.versao} do app${e.notas?': '+e.notas:''}.`,'Recarregar agora',()=>location.reload());
        else if(e.tipo==='programa')faixa('O programa foi atualizado. Para terminar: botão direito no ícone da bandeja, Sair, e abra o Auxiliar de Carreira de novo.','Ok',null);
      }
    }catch(x){await new Promise(r=>setTimeout(r,3000))}
  }
})();
function faixa(txt,btn,fn){
  let f=document.getElementById('nt-faixa');
  if(!f){f=document.createElement('div');f.id='nt-faixa';document.body.appendChild(f)}
  f.innerHTML=`<span>${esc(txt)}</span><button type="button" class="pri">${esc(btn)}</button><button type="button" class="ghost" aria-label="Fechar">✕</button>`;
  const [b1,b2]=f.querySelectorAll('button');b1.onclick=()=>{f.remove();fn&&fn()};b2.onclick=()=>f.remove();
}
const css=document.createElement('style');
css.textContent=`#nt-faixa{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:9999;display:flex;gap:10px;align-items:center;max-width:min(720px,94vw);padding:10px 12px 10px 16px;border-radius:10px;background:var(--panel,#111);color:var(--text,#fff);border:1px solid var(--line,#333);box-shadow:0 8px 30px rgba(0,0,0,.45);font-size:14px}
#nt-faixa span{flex:1}
#nt-card .nt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin:10px 0}
#nt-card label{display:flex;flex-direction:column;gap:4px;font-size:13px}
#nt-card .nt-ok{color:var(--ok,#3c9)}#nt-card .nt-err{color:var(--bad,#e55)}
#nt-card a{color:inherit}`;
document.head.appendChild(css);

/* ---------- Ajustes: IA, atualização e dados ---------- */
async function card(){
  const v=document.getElementById('v-carreira');if(!v)return;
  let c=document.getElementById('nt-card');
  if(!c){c=document.createElement('section');c.id='nt-card';c.className='card';v.insertBefore(c,[...v.children].find(x=>x.classList.contains('card'))||null)}
  const cfg=await iaCfg();const up=await api('update/estado').catch(()=>({}));
  c.innerHTML=`<div class="row sp"><h3>Programa de PC</h3><span class="lbl">app v${esc(up.versao||NATIVO.versao)} · programa v${esc(NATIVO.exe)}</span></div>
<p class="note">Seus dados ficam na pasta <b>dados</b>, ao lado do programa. Para fazer backup, copie essa pasta.</p>
<h4 style="margin:12px 0 2px">Inteligência artificial</h4>
<p class="note">Sem IA, o app funciona com textos prontos nas notícias de jogo e nas coletivas. Com uma chave, a IA escreve tudo e lê os prints do FIFA sozinha.</p>
<div class="nt-grid">
<label>Qual IA
<select id="nt-prov"><option value="">Sem IA (textos prontos)</option><option value="gemini">Google Gemini (tem plano grátis)</option><option value="anthropic">Anthropic Claude (pago por uso)</option></select></label>
<label>Chave <input id="nt-chave" type="password" autocomplete="off" placeholder="${cfg.temChave?'chave salva (deixe vazio para manter)':'cole a chave aqui'}"></label>
<label>Modelo <input id="nt-mod" placeholder="automático" value="${esc(cfg.modelo||'')}"></label>
</div>
<div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="pri" id="nt-salvar">Testar e salvar</button><button type="button" class="ghost" id="nt-link">Como pegar a chave grátis</button><span id="nt-msg" class="note"></span></div>
<details id="nt-ajuda" style="margin-top:8px"><summary>Chave grátis do Google, passo a passo</summary><ol class="note" style="margin:6px 0 0;padding-left:20px"><li>Abra <b>aistudio.google.com</b> e entre com sua conta Google.</li><li>Clique em <b>Get API key</b> e depois em <b>Create API key</b>.</li><li>Copie a chave, cole acima, escolha "Google Gemini" e clique em Testar e salvar.</li></ol><p class="note">No plano grátis há um limite de uso por minuto e por dia, e o Google pode usar o que é enviado para melhorar os produtos dele. A chave fica guardada só neste PC, protegida pelo Windows.</p></details>
<h4 style="margin:14px 0 2px">Atualização automática</h4>
<p class="note" id="nt-up">${up.canal?esc(up.estado||''):'O canal de atualização ainda não foi configurado nesta cópia.'}</p>
<div class="row" style="gap:8px"><button type="button" class="ghost" id="nt-upb" ${up.canal?'':'disabled'}>Procurar atualização agora</button></div>`;
  c.querySelector('#nt-prov').value=cfg.provedor||'';
  c.querySelector('#nt-link').onclick=()=>{api('abrir-link',{url:'https://aistudio.google.com/apikey'});c.querySelector('#nt-ajuda').open=true};
  c.querySelector('#nt-upb').onclick=async()=>{await api('update/verificar');c.querySelector('#nt-up').textContent='Procurando…';setTimeout(async()=>{const u=await api('update/estado').catch(()=>null);if(u)c.querySelector('#nt-up').textContent=u.estado},6000)};
  c.querySelector('#nt-salvar').onclick=salvar;
}
async function salvar(){
  const c=document.getElementById('nt-card'),msg=c.querySelector('#nt-msg'),b=c.querySelector('#nt-salvar');
  const provedor=c.querySelector('#nt-prov').value,chave=c.querySelector('#nt-chave').value.trim();let modelo=c.querySelector('#nt-mod').value.trim();
  const corpo={provedor,modelo};if(chave||!provedor)corpo.chave=chave;
  b.disabled=true;msg.className='note';msg.textContent='Testando…';
  try{
    await api('ia/salvar',corpo);IACFG=null;
    if(!provedor){msg.textContent='Ok: o app vai usar textos prontos.';setTimeout(()=>location.reload(),900);return}
    const cfg=await iaCfg();if(!cfg.temChave)throw Object.assign(new Error('cole a chave'),{code:'chave_invalida'});
    if(!modelo){
      const l=(await api('ia/modelos')).modelos||[];
      modelo=provedor==='gemini'?escolheGemini(l):escolheClaude(l);
      if(modelo){await api('ia/salvar',{provedor,modelo});IACFG=null;c.querySelector('#nt-mod').value=modelo}
    }
    const r=await AI.json('Responda {"ok":true,"frase":"uma frase curta de narrador de futebol, em português do Brasil"}');
    msg.className='note nt-ok';msg.textContent='Funcionou! '+(r.frase||'')+' Recarregando…';
    setTimeout(()=>location.reload(),1800);
  }catch(e){msg.className='note nt-err';msg.textContent=e.pt||PT[e.code]||('Não deu certo: '+e.message)}
  finally{b.disabled=false}
}
function ver(n){const m=n.match(/(\d+(?:\.\d+)?)/);return m?parseFloat(m[1]):0}
function escolheGemini(l){
  const ok=l.filter(n=>/^gemini-/.test(n)&&/flash/.test(n)&&!/(lite|image|tts|live|audio|embedding|thinking|exp|preview|8b)/.test(n));
  ok.sort((a,b)=>ver(b)-ver(a)||a.length-b.length);return ok[0]||l.find(n=>/flash/.test(n))||'';
}
function escolheClaude(l){
  const ok=l.filter(n=>/sonnet/.test(n));ok.sort((a,b)=>b.localeCompare(a));return ok[0]||l[0]||'';
}
/* diagnóstico local (fica só na pasta dados): ajuda a ver quais vozes o PC tem */
setTimeout(()=>{try{const v=speechSynthesis.getVoices().map(x=>x.name+' | '+x.lang+(x.localService?'':' | online'));api('diag',{vozes:v,navegador:navigator.userAgent,quando:new Date().toISOString()}).catch(()=>{})}catch(e){}},6000);
const tenta=()=>{if(document.getElementById('v-carreira'))card().catch(console.error);else setTimeout(tenta,500)};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',tenta);else tenta();
})();
