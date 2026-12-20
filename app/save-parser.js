// Leitor do save de modo carreira do FIFA 17 (PC). Só lê: nunca altera o arquivo.
// Formato: arquivo FBCHUNKS com bancos internos da EA ("DB\0\x08"), tabelas com campos em bits.
// Os nomes das tabelas/campos são códigos de 4 letras do FIFA 17, mapeados à mão.
(function () {
  const POS = ['GOL','LIB','ALD','LD','ZAG','ZAG','ZAG','LE','ALE','VOL','VOL','VOL','MD','MC','MC','MC','ME','MEI','MEI','MEI','SA','SA','SA','PD','ATA','ATA','ATA','PE','Banco','Reserva'];
  const NAT = {4:'Áustria',7:'Bélgica',10:'Croácia',13:'Dinamarca',14:'Inglaterra',18:'França',21:'Alemanha',25:'Irlanda',27:'Itália',34:'Holanda',35:'Irlanda do Norte',36:'Noruega',37:'Polônia',38:'Portugal',40:'Rússia',42:'Escócia',45:'Espanha',46:'Suécia',47:'Suíça',48:'Turquia',49:'Ucrânia',50:'País de Gales',51:'Sérvia',52:'Argentina',54:'Brasil',55:'Chile',56:'Colômbia',60:'Uruguai',83:'México',95:'Estados Unidos',103:'Camarões',108:'Costa do Marfim',117:'Gana',133:'Nigéria',136:'Senegal',163:'Japão',167:'Coreia do Sul',195:'Austrália',208:'Estônia'};
  const DAY = 864e5;
  const d19 = v => new Date(Date.UTC(2016, 6, 2) + (v - 80602) * DAY); // datas do calendário da carreira
  const dBirth = v => new Date(Date.UTC(1582, 9, 14) + v * DAY);       // dias desde o calendário gregoriano
  const iso = d => d.toISOString().slice(0, 10);

  function parseSave(buf) {
    const u = new Uint8Array(buf), v = new DataView(buf), td = new TextDecoder('utf-8');
    if (String.fromCharCode(...u.subarray(0, 8)) !== 'FBCHUNKS') throw new Error('Esse arquivo não é um save do FIFA (esperava um arquivo "Career..." da pasta settings).');
    let label = '';
    { let z = 18; while (z < 120 && u[z]) z++; label = td.decode(u.subarray(18, z)); }
    const dbs = [];
    for (let i = 0; i < u.length - 24; i++) {
      if (u[i] === 0x44 && u[i + 1] === 0x42 && u[i + 2] === 0 && u[i + 3] === 8) {
        const nt = v.getUint32(i + 16, true);
        if (nt > 0 && nt < 500) { dbs.push(parseDb(i, nt)); }
      }
    }
    function parseDb(i, nt) {
      const base = i + 24 + 8 * nt + 4, T = {};
      for (let k = 0; k < nt; k++) {
        const o = i + 24 + 8 * k;
        const name = String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
        const t = base + v.getUint32(o + 4, true);
        if (t + 40 > u.length) continue;
        const rs = v.getUint32(t + 4, true), n = v.getUint16(t + 18, true), nf = u[t + 24];
        const F = {}; let p = t + 36;
        for (let f = 0; f < nf; f++) {
          F[String.fromCharCode(u[p + 8], u[p + 9], u[p + 10], u[p + 11])] = { ty: v.getUint32(p, true), bo: v.getUint32(p + 4, true), dp: v.getUint32(p + 12, true) };
          p += 16;
        }
        T[name] = { rs, n, F, data: p };
      }
      return T;
    }
    function g(T, r, k) {
      const f = T.F[k]; if (!f) return null;
      const off = T.data + r * T.rs;
      if (f.ty === 0) {
        const s = off + (f.bo >> 3), e = s + (f.dp >> 3); let z = s;
        while (z < e && u[z]) z++;
        return td.decode(u.subarray(s, z));
      }
      let val = 0;
      for (let b = 0; b < f.dp; b++) { const bit = f.bo + b; if ((u[off + (bit >> 3)] >> (bit & 7)) & 1) val += 2 ** b; }
      return val;
    }
    const rows = (T, keys) => { const out = []; for (let r = 0; r < T.n; r++) { const o = {}; for (const k of keys) o[k] = g(T, r, k); out.push(o); } return out; };

    const G = dbs.find(t => t.CZUM && t.RrqT && t.lyxL), C = dbs.find(t => t.ulAT && t.mPrV);
    if (!G || !C) throw new Error('Não reconheci esse save. Ele precisa ser de modo carreira do FIFA 17 para PC.');

    // Ligas e times
    const leagues = {}; for (const l of rows(G.onMQ, ['aQrQ', 'HEQX'])) leagues[l.aQrQ] = (l.HEQX || '').replace(/\s*\(\d\)\s*$/, '').trim();
    const teamLeague = {}; for (const x of rows(G.qdZF, ['aQrQ', 'mCXg'])) teamLeague[x.mCXg + 1] = x.aQrQ;
    const teams = {};
    const CK = [['lWTE', 'UrDD', 'EVjc'], ['Tsda', 'Olxh', 'Gzty'], ['PcIL', 'KzYP', 'rags']];
    for (const t of rows(G.lyxL, ['mCXg', 'AUsv', 'UERs', 'SnDr', ...CK.flat()])) {
      const cores = CK.map(k => k.map(x => t[x])).filter(c => c.every(v => v != null));
      teams[t.mCXg + 1] = { id: t.mCXg + 1, nome: t.AUsv, ovr: t.UERs, orcamento: t.SnDr, liga: leagues[teamLeague[t.mCXg + 1]] || '', cores };
    }
    const isClub = id => { const lg = teamLeague[id]; return lg != null && ![77, 381, 383, 1999, 2027, 110].includes(lg) && leagues[lg]; };

    // Contratos do clube do usuário: o clube com mais contratos na tabela de contratos da carreira
    const contr = rows(C.DvsP, ['ykFq', 'cmGX', 'mCXg']);
    const cnt = {}; for (const c of contr) cnt[c.mCXg + 1] = (cnt[c.mCXg + 1] || 0) + 1;
    const clubId = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    const wage = {}; for (const c of contr) wage[c.ykFq] = c.cmGX;

    // Notícias geradas pelo próprio jogo
    const news = rows(C.ulAT, ['AmzQ', 'WrfA', 'HBfc', 'pEuh', 'Xdcs']).map(x => ({
      data: iso(d19(x.HBfc)), titulo: x.AmzQ, texto: x.WrfA, jogadorId: x.pEuh && x.pEuh !== 524287 ? x.pEuh : null, ord: x.Xdcs
    })).sort((a, b) => b.data.localeCompare(a.data) || a.ord - b.ord);
    const gameDate = news.length ? news[0].data : '2016-07-01';
    const gd = new Date(gameDate + 'T00:00:00Z');

    // Jogadores
    const P = G.CZUM, pidx = new Map();
    for (let r = 0; r < P.n; r++) pidx.set(g(P, r, 'ykFq'), r);
    const player = id => {
      const r = pidx.get(id); if (r == null) return null;
      const b = dBirth(g(P, r, 'WVIU'));
      let age = gd.getUTCFullYear() - b.getUTCFullYear();
      if (gd.getUTCMonth() < b.getUTCMonth() || (gd.getUTCMonth() === b.getUTCMonth() && gd.getUTCDate() < b.getUTCDate())) age--;
      const nac = g(P, r, 'enmm');
      return { id, nm: [g(P, r, 'tHlO'), g(P, r, 'QCfa'), g(P, r, 'Vqpv'), g(P, r, 'HDYx')], ovr: g(P, r, 'UERs'), pot: g(P, r, 'mpuH'), idade: age, nasc: iso(b), pos: POS[g(P, r, 'wZQU')] || '?', nacId: nac, nac: NAT[nac] || '', contrato: g(P, r, 'qvmK') };
    };
    const links = rows(G.RrqT, ['mCXg', 'ykFq', 'JFiY', 'vjla']);
    const squad = links.filter(l => l.mCXg + 1 === clubId).map(l => Object.assign(player(l.ykFq) || { id: l.ykFq }, {
      camisa: l.JFiY + 1, escalacao: POS[l.vjla] || '', titular: l.vjla < 28, salario: wage[l.ykFq] || null
    })).sort((a, b) => b.ovr - a.ovr);

    // Banco completo para o scouting (clube de cada jogador)
    const clubOf = new Map();
    for (const l of links) { const t = l.mCXg + 1; if (isClub(t) && !clubOf.has(l.ykFq)) clubOf.set(l.ykFq, t); }
    const pool = [];
    for (const [id, t] of clubOf) { if (t === clubId) continue; const p = player(id); if (p) { p.time = teams[t]?.nome || ''; p.liga = teams[t]?.liga || ''; pool.push(p); } }

    // Transferências registradas no save
    const ymd = x => { const s = String(x); return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : ''; };
    const transfers = rows(C.QWbR, ['ykFq', 'gtzA', 'mCXg', 'bmPU', 'vHhZ']).map(x => {
      const p = player(x.ykFq);
      return { jogadorId: x.ykFq, para: teams[x.gtzA + 1]?.nome || '', de: teams[x.mCXg + 1]?.nome || '', paraId: x.gtzA + 1, deId: x.mCXg + 1, valor: x.bmPU, data: ymd(x.vHhZ), pos: p?.pos || '', ovr: p?.ovr || null, idade: p?.idade || null };
    }).sort((a, b) => b.data.localeCompare(a.data) || b.valor - a.valor);

    // Nomes editados (patches costumam guardar aqui os jogadores novos): nome, sobrenome, apelido, camisa
    const editados = {};
    for (const D of dbs) if (D.nQVU) for (const x of rows(D.nQVU, ['ykFq', 'HdeP', 'rREd', 'xnfZ', 'kRfb'])) {
      const full = [x.HdeP, x.rREd].filter(Boolean).join(' ').trim(), cn = (x.xnfZ || '').trim() || (x.kRfb || '').trim();
      const n = cn && !/^[A-Z .'-]+$/.test(cn) ? cn : full || cn; if (x.ykFq && n) editados[x.ykFq] = n;
    }
    const m = rows(C.mPrV, ['HdeP', 'rREd'])[0] || {};
    const club = teams[clubId] || { id: clubId, nome: '?' };
    const liga = Object.values(teams).filter(t => t.id !== clubId && teamLeague[t.id] != null && teamLeague[t.id] === teamLeague[clubId]).map(t => ({ id: t.id, nome: t.nome, ovr: t.ovr, cores: t.cores }));
    return {
      label, gameDate, temporada: (() => { const y = gd.getUTCFullYear() - (gd.getUTCMonth() < 6 ? 1 : 0); return `${y}/${String(y + 1).slice(2)}`; })(),
      tecnico: [m.HdeP, m.rREd].filter(Boolean).join(' '),
      clube: club, liga, squad, news, transfers, pool, editados
    };
  }

  // Banco de dados do jogo/patch: aceita o fifa_ng_db.db solto ou o arquivo .fbmod do Frosty Mod Manager
  // (o banco vai dentro dele em blocos de 64 KB, crus ou zlib). Devolve o mapa código do nome -> texto.
  async function unpackDb(buf) {
    const u = new Uint8Array(buf);
    let i = -1; for (let k = 0; k < u.length - 4; k++) if (u[k] === 0x44 && u[k + 1] === 0x42 && u[k + 2] === 0 && u[k + 3] === 8) { i = k; break; }
    if (i < 0) throw new Error('Não achei o banco de dados nesse arquivo. Escolha o .fbmod do patch de elencos (o que tem "DB" ou "SQUAD" no nome) ou o fifa_ng_db.db.');
    if (i === 0) return u;
    const be32 = p => (u[p] << 24 | u[p + 1] << 16 | u[p + 2] << 8 | u[p + 3]) >>> 0, be16 = p => u[p] << 8 | u[p + 1];
    const parts = []; let p = i - 8, tot = 0;
    const blk = p => { const us = be32(p), ct = be16(p + 4); return us > 0 && us <= 0x10000 && ((ct & 0xff) === 0x70 || (ct & 0xff) === 0x71) && ((ct >> 8) === 0 || (ct >> 8) === 2); };
    if (p < 0 || !blk(p)) return u.subarray(i);
    while (p < u.length - 8 && blk(p)) {
      const us = be32(p), c = u[p + 4], cs = be16(p + 6);
      if (c === 0) { parts.push(u.subarray(p + 8, p + 8 + us)); p += 8 + us; tot += us; }
      else { const ds = new Response(new Blob([u.subarray(p + 8, p + 8 + cs)]).stream().pipeThrough(new DecompressionStream('deflate'))); const x = new Uint8Array(await ds.arrayBuffer()); parts.push(x); p += 8 + cs; tot += x.length; }
    }
    const out = new Uint8Array(tot); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
    return out;
  }
  async function readNamesDb(buf, xmlText) {
    const u = await unpackDb(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength), td = new TextDecoder('utf-8');
    const nt = v.getUint32(16, true), base = 24 + 8 * nt + 4, T = {};
    for (let k = 0; k < nt; k++) {
      const o = 24 + 8 * k, name = String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]), t = base + v.getUint32(o + 4, true);
      if (t + 40 > u.length) continue;
      const rs = v.getUint32(t + 4, true), n = v.getUint16(t + 16, true), nf = u[t + 24], F = {}; let p = t + 36;
      for (let f = 0; f < nf; f++) { F[String.fromCharCode(u[p + 8], u[p + 9], u[p + 10], u[p + 11])] = { ty: v.getUint32(p, true), bo: v.getUint32(p + 4, true), dp: v.getUint32(p + 12, true) }; p += 16; }
      T[name] = { rs, n, F, data: p };
    }
    const num = (X, r, k) => { const f = X.F[k], off = X.data + r * X.rs, dp = f.ty === 13 ? 32 : f.dp; let val = 0; for (let b = 0; b < dp; b++) { const bit = f.bo + b; if ((u[off + (bit >> 3)] >> (bit & 7)) & 1) val += 2 ** b; } return val; };
    const str = (X, r, k) => { const f = X.F[k], off = X.data + r * X.rs, s = off + (f.bo >> 3), e = s + (f.dp >> 3); let z = s; while (z < e && u[z]) z++; return td.decode(u.subarray(s, z)); };
    // Tabela de nomes: no FIFA 17 é a que tem os campos FuiB (código), RkEp (narração) e vIys (nome)
    let tab = Object.values(T).filter(X => X.F.FuiB && X.F.vIys).sort((a, b) => b.n - a.n)[0], fName = 'vIys', fId = 'FuiB';
    if (!tab && xmlText) {
      const m = xmlText.match(/<table\b[^>]*\bname="playernames"[^>]*>[\s\S]*?<\/table>/i);
      if (m) { const sn = (m[0].match(/<table\b[^>]*\bshortname="([^"]+)"/i) || [])[1]; const fld = nm => { for (const f of m[0].match(/<field\b[^>]*>/gi) || []) if (new RegExp('\\bname="' + nm + '"', 'i').test(f)) return (f.match(/\bshortname="([^"]+)"/i) || [])[1]; }; if (sn && T[sn]) { tab = T[sn]; fName = fld('name'); fId = fld('nameid'); } }
    }
    if (!tab) throw new Error('Achei o banco, mas não a tabela de nomes. Esse patch pode ser de outro jogo (o app lê o do FIFA 17).');
    const N = {};
    if (tab.F[fName].ty === 13) {
      // nomes comprimidos (Huffman): a árvore vem logo depois das linhas; cada nó tem 2 filhos de 2 bytes ([0,char] = letra, [n,0] = nó n)
      const tr = tab.data + tab.n * tab.rs;
      const dec = off => { let p = tr + off; const L = u[p]; const out = []; let k = 0, bp = (p + 1) * 8, guard = 0;
        while (out.length < L && guard++ < 4096) { const bit = (u[bp >> 3] >> (7 - (bp & 7))) & 1; bp++; const a = tr + 4 * k + 2 * bit; if (u[a] === 0) { out.push(u[a + 1]); k = 0; } else k = u[a]; }
        return td.decode(new Uint8Array(out)); };
      for (let r = 0; r < tab.n; r++) { const o = num(tab, r, fName); if (o !== 0xffffffff) { const s = dec(o); if (s) N[num(tab, r, fId)] = s; } }
    } else for (let r = 0; r < tab.n; r++) { const s = str(tab, r, fName); if (s) N[num(tab, r, fId)] = s; }
    if (Object.keys(N).length < 100) throw new Error('A tabela de nomes veio quase vazia. Confira se é o arquivo do patch de elencos.');
    // Jogadores do patch (código do jogador -> códigos de nome), para conferir se o save foi criado com esse patch
    const PT = Object.values(T).filter(X => X.F.ykFq && X.F.tHlO && X.F.QCfa && X.F.Vqpv && X.F.HDYx).sort((a, b) => b.n - a.n)[0];
    const players = {};
    if (PT) for (let r = 0; r < PT.n; r++) players[num(PT, r, 'ykFq')] = ['tHlO', 'QCfa', 'Vqpv', 'HDYx'].map(k => num(PT, r, k));
    Object.defineProperty(N, 'players', { value: players });
    return N;
  }
  const nameFrom = (N, nm) => { if (!N || !nm) return ''; const [f, l, j, c] = nm; if (c && N[c]) return N[c]; return [N[f], N[l]].filter(Boolean).join(' ') || N[j] || ''; };
  window.FifaSave = { parseSave, readNamesDb, nameFrom, POS, NAT };
})();
