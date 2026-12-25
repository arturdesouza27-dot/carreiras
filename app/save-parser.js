// Leitor do save de modo carreira do FIFA 17 e dos EA FC (PC).
// Nos EA FC os bancos vêm dentro de um bloco Zstandard (descompactado com fzstd.js). Só lê: nunca altera o arquivo.
// Formato: arquivo FBCHUNKS com bancos internos da EA ("DB\0\x08"), tabelas com campos em bits.
// Os nomes das tabelas/campos são códigos de 4 letras do FIFA 17, mapeados à mão.
(function () {
  const POS = ['GOL','LIB','ALD','LD','ZAG','ZAG','ZAG','LE','ALE','VOL','VOL','VOL','MD','MC','MC','MC','ME','MEI','MEI','MEI','SA','SA','SA','PD','ATA','ATA','ATA','PE','Banco','Reserva'];
  const NAT = {4:'Áustria',7:'Bélgica',10:'Croácia',13:'Dinamarca',14:'Inglaterra',18:'França',21:'Alemanha',25:'Irlanda',27:'Itália',34:'Holanda',35:'Irlanda do Norte',36:'Noruega',37:'Polônia',38:'Portugal',40:'Rússia',42:'Escócia',45:'Espanha',46:'Suécia',47:'Suíça',48:'Turquia',49:'Ucrânia',50:'País de Gales',51:'Sérvia',52:'Argentina',54:'Brasil',55:'Chile',56:'Colômbia',60:'Uruguai',83:'México',95:'Estados Unidos',103:'Camarões',108:'Costa do Marfim',117:'Gana',133:'Nigéria',136:'Senegal',163:'Japão',167:'Coreia do Sul',195:'Austrália',208:'Estônia'};
  const DAY = 864e5;
  const d19 = v => new Date(Date.UTC(2016, 6, 2) + (v - 80602) * DAY); // datas do calendário da carreira
  const dBirth = v => new Date(Date.UTC(1582, 9, 14) + v * DAY);       // dias desde o calendário gregoriano
  const iso = d => d.toISOString().slice(0, 10);

  // EA FC: acha o bloco Zstandard (28 B5 2F FD) e descompacta; o tamanho compactado vem 8 bytes antes
  function unzstd(u0) {
    let p = -1; for (let i = 0; i < Math.min(u0.length - 4, 1 << 20); i++) if (u0[i] === 0x28 && u0[i + 1] === 0xb5 && u0[i + 2] === 0x2f && u0[i + 3] === 0xfd) { p = i; break; }
    if (p < 0) return null;
    if (typeof fzstd === 'undefined') throw new Error('Falta o descompactador (fzstd.js) para ler o save do EA FC.');
    const csz = p >= 8 ? (u0[p - 8] | u0[p - 7] << 8 | u0[p - 6] << 16 | u0[p - 5] << 24) >>> 0 : 0;
    if (csz > 0 && p + csz <= u0.length) { try { return fzstd.decompress(u0.subarray(p, p + csz)); } catch (e) { } }
    const parts = []; let tot = 0; const z = new fzstd.Decompress(c => { parts.push(c); tot += c.length; });
    try { for (let i = p; i < u0.length; i += 1 << 16) z.push(u0.subarray(i, Math.min(u0.length, i + (1 << 16))), i + (1 << 16) >= u0.length); } catch (e) { if (!tot) throw e; }
    const out = new Uint8Array(tot); let o = 0; for (const c of parts) { out.set(c, o); o += c.length; } return out;
  }
  // nomes que o próprio save traz (jogadores novos das atualizações): registros [código u32][1][tamanho u32][texto]
  function saveNames(u, v) {
    const td = new TextDecoder('utf-8', { fatal: true }), N = {};
    const rec = j => { if (j + 9 > u.length || u[j + 4] !== 1) return 0; const L = v.getUint32(j + 5, true); if (L < 1 || L > 60 || j + 9 + L > u.length) return 0; for (let k = j + 9; k < j + 9 + L; k++) if (u[k] < 0x20) return 0; return 9 + L; };
    let i = 0;
    while (i < u.length - 9) {
      let n = 0, p = i; for (;;) { const r = rec(p); if (!r) break; p += r; n++; }
      if (n >= 5) { let q = i; while (q < p) { const L = v.getUint32(q + 5, true); try { N[v.getUint32(q, true)] = td.decode(u.subarray(q + 9, q + 9 + L)); } catch (e) { } q += 9 + L; } i = p; } else i++;
    }
    return N;
  }
  function parseSave(buf0, opts) {
    opts = opts || {};
    const u0 = new Uint8Array(buf0), td = new TextDecoder('utf-8');
    // FIFA 17 em diante: arquivo FBCHUNKS (rótulo no byte 18). FIFA 15/16: arquivo DATA da pasta do save (cabeçalho 40 00 00 00 01, rótulo no byte 16)
    const fb = String.fromCharCode(...u0.subarray(0, 8)) === 'FBCHUNKS', slot = u0[0] === 0x40 && u0[1] === 0 && u0[4] === 1;
    if (!fb && !slot) { let tem = false; for (let i = 0; i < Math.min(u0.length - 4, 1 << 21); i++) if (u0[i] === 0x44 && u0[i + 1] === 0x42 && u0[i + 2] === 0 && u0[i + 3] === 8) { tem = true; break; } if (!tem) throw new Error('Esse arquivo não é um save do FIFA/EA FC.'); }
    let label = '';
    { const a0 = fb ? 18 : slot ? 16 : 0; let z = a0; while (z < a0 + 100 && u0[z]) z++; try { label = td.decode(u0.subarray(a0, z)); } catch (e) { } }
    const uz = unzstd(u0), fc = !!uz;
    const u = uz || u0, buf = u.buffer, v = new DataView(u.buffer, u.byteOffset, u.byteLength);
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
    // EA FC: não tem as tabelas de notícias/contratos do FIFA 17; o clube do usuário vem da tabela de configuração da carreira
    const FCc = !C && dbs.find(t => t !== G && t.emmj && t.emmj.F.mCXg);
    if (!G || (!C && !FCc)) throw new Error(fc ? 'Não reconheci as tabelas desse save do EA FC.' : 'Não reconheci esse save. Ele precisa ser de modo carreira do FIFA 17 ou de um EA FC para PC.');

    // Ligas e times
    const leagues = {}; for (const l of rows(G.onMQ, ['aQrQ', 'HEQX'])) leagues[l.aQrQ] = (l.HEQX || '').replace(/\s*\(\d\)\s*$/, '').trim();
    // número do time: no FIFA 17 vem 1 a menos que o oficial; no EA FC vem 1 a mais (conferido: Man United 11, Liverpool 9, Málaga 573)
    const TID = v => fc ? v - 1 : v + 1;
    const teamLeague = {}; for (const x of rows(G.qdZF, ['aQrQ', 'mCXg'])) teamLeague[TID(x.mCXg)] = x.aQrQ;
    const teams = {};
    const CK = [['lWTE', 'UrDD', 'EVjc'], ['Tsda', 'Olxh', 'Gzty'], ['PcIL', 'KzYP', 'rags']];
    for (const t of rows(G.lyxL, ['mCXg', 'AUsv', 'UERs', 'SnDr', ...CK.flat()])) {
      const cores = CK.map(k => k.map(x => t[x])).filter(c => c.every(v => v != null));
      teams[TID(t.mCXg)] = { id: TID(t.mCXg), nome: t.AUsv, ovr: t.UERs, orcamento: t.SnDr, liga: leagues[teamLeague[TID(t.mCXg)]] || '', cores };
    }
    const isClub = id => { const lg = teamLeague[id]; return lg != null && ![77, 381, 383, 1999, 2027, 110].includes(lg) && leagues[lg]; };

    // Contratos do clube do usuário: o clube com mais contratos na tabela de contratos da carreira
    const contr = C ? rows(C.DvsP, ['ykFq', 'cmGX', 'mCXg']) : [];
    const cnt = {}; for (const c of contr) cnt[TID(c.mCXg)] = (cnt[TID(c.mCXg)] || 0) + 1;
    const clubId = C ? +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] : TID(g(FCc.emmj, 0, 'mCXg'));
    // EA FC: o número do jogador vem gravado com 1 a mais que o número oficial da EA (conferido com Mbappé 231747, Messi 158023)
    const PID = v => fc && v > 0 ? v - 1 : v;
    const wage = {}; for (const c of contr) wage[PID(c.ykFq)] = c.cmGX;

    // Notícias geradas pelo próprio jogo
    const news = !C ? [] : rows(C.ulAT, ['AmzQ', 'WrfA', 'HBfc', 'pEuh', 'Xdcs']).map(x => ({
      data: iso(d19(x.HBfc)), titulo: x.AmzQ, texto: x.WrfA, jogadorId: x.pEuh && x.pEuh !== 524287 ? x.pEuh : null, ord: x.Xdcs
    })).sort((a, b) => b.data.localeCompare(a.data) || a.ord - b.ord);
    let gameDate = news.length ? news[0].data : (opts.dataPadrao || '2016-07-01');
    // FIFA 15/16 contam os dias do calendário de outro jeito: se a data sair fora do normal, usa a transferência mais recente (AAAAMMDD)
    if (!(+gameDate.slice(0, 4) >= 1990 && +gameDate.slice(0, 4) <= 2045)) {
      let mx = ''; if (C && C.QWbR) for (let r = 0; r < C.QWbR.n; r++) { const x = String(g(C.QWbR, r, 'vHhZ') || ''), y = +x.slice(0, 4); if (y >= 1990 && y <= 2045 && x.slice(0, 6) > mx.slice(0, 6)) mx = x; }
      const mm = +mx.slice(4, 6); gameDate = mx ? `${mx.slice(0, 4)}-${String(mm >= 1 && mm <= 12 ? mm : 7).padStart(2, '0')}-01` : (opts.dataPadrao || '2016-07-01');
      for (const n of news) n.data = gameDate;
    }
    // EA FC: a data de hoje da carreira é a 4ª data do bloco "mdlc" (início, virada, fim da temporada, hoje)
    let dataSave = '';
    if (fc) for (let i = 0; i < u.length - 28; i++) if (u[i] === 0x6d && u[i + 1] === 0x64 && u[i + 2] === 0x6c && u[i + 3] === 0x63 && u[i + 4] === 1) {
      const D = [6, 11, 16, 21].map(k => v.getUint32(i + k, true)); if (!D.every(d => d >= 20200101 && d <= 20601231 && (d % 100) >= 1 && (d % 100) <= 31 && (d / 100 | 0) % 100 >= 1 && (d / 100 | 0) % 100 <= 12)) continue;
      const s = String(D[3]); if (D[3] >= D[0] && D[3] <= D[2]) { dataSave = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; gameDate = dataSave; } break;
    }
    const gd = new Date(gameDate + 'T00:00:00Z');

    // Jogadores
    const P = G.CZUM, pidx = new Map();
    for (let r = 0; r < P.n; r++) pidx.set(PID(g(P, r, 'ykFq')), r);
    // outras posições do jogador: gravadas com 1 a mais (0 = nenhuma)
    const pos2 = r => { const a = [], p1 = POS[g(P, r, 'wZQU')]; for (const k of ['NgVS', 'OblE', 'YnYz']) { if (!P.F[k]) continue; const v = POS[(g(P, r, k) | 0) - 1]; if (v && v !== p1 && !a.includes(v)) a.push(v); } return a; };
    const player = id => {
      const r = pidx.get(id); if (r == null) return null;
      const b = dBirth(g(P, r, 'WVIU'));
      let age = gd.getUTCFullYear() - b.getUTCFullYear();
      if (gd.getUTCMonth() < b.getUTCMonth() || (gd.getUTCMonth() === b.getUTCMonth() && gd.getUTCDate() < b.getUTCDate())) age--;
      const nac = g(P, r, 'enmm');
      return { id, nm: [g(P, r, 'tHlO'), g(P, r, 'QCfa'), g(P, r, 'Vqpv'), g(P, r, 'HDYx')], ovr: g(P, r, 'UERs'), pot: g(P, r, 'mpuH'), idade: age, nasc: iso(b), pos: POS[g(P, r, 'wZQU')] || '?', pos2: pos2(r), nacId: nac, nac: NAT[nac] || '', contrato: g(P, r, 'qvmK') };
    };
    // habilidades (só do elenco): notas de 1 a 99 na ordem HAB, dribles e perna ruim de 1 a 5, estilos de jogo do EA FC em dois mapas de bits
    const HAB = ['SPge', 'NrcP', 'xJZL', 'ohpV', 'CsBG', 'Dydz', 'AGsE', 'vObb', 'kerE', 'ZoOK', 'wGOH', 'VgKc', 'YFaA', 'nEbM', 'MgwU', 'RRQB', 'onkY', 'jlQJ', 'SJKz', 'CsyD', 'PhuM', 'wWzG', 'aReg', 'XjDq', 'nmgT', 'URGo', 'iTce', 'xrSG', 'GBGj', 'eYFI', 'yfhq', 'kqda'];
    const habil = id => {
      const r = pidx.get(id); if (r == null) return {};
      const v = HAB.map(k => { const x = P.F[k] ? g(P, r, k) : 0; return x >= 1 && x <= 99 ? x : 0; });
      if (v.filter(Boolean).length < 20) return {};
      const e5 = k => { const x = P.F[k] ? g(P, r, k) + 1 : 0; return x >= 1 && x <= 5 ? x : 0; };
      const o = { hab: v, dri: e5('BAPc'), pr: e5('aOBn') };
      if (P.F.juxV && P.F.OjQY && fc) o.est = [g(P, r, 'juxV') >>> 0, g(P, r, 'OjQY') >>> 0];
      return o;
    };
    const links = rows(G.RrqT, ['mCXg', 'ykFq', 'JFiY', 'vjla']); for (const l of links) l.ykFq = PID(l.ykFq);
    const squad = links.filter(l => TID(l.mCXg) === clubId).map(l => Object.assign(player(l.ykFq) || { id: l.ykFq }, habil(l.ykFq), {
      camisa: l.JFiY + 1, escalacao: POS[l.vjla] || '', titular: l.vjla < 28, salario: wage[l.ykFq] || null
    })).sort((a, b) => b.ovr - a.ovr);

    // Banco completo para o scouting (clube de cada jogador)
    const clubOf = new Map();
    for (const l of links) { const t = TID(l.mCXg); if (isClub(t) && !clubOf.has(l.ykFq)) clubOf.set(l.ykFq, t); }
    const pool = [];
    for (const [id, t] of clubOf) { if (t === clubId) continue; const p = player(id); if (p) { p.time = teams[t]?.nome || ''; p.liga = teams[t]?.liga || ''; pool.push(p); } }

    // Transferências registradas no save
    const ymd = x => { const s = String(x); return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : ''; };
    const transfers = !C ? [] : rows(C.QWbR, ['ykFq', 'gtzA', 'mCXg', 'bmPU', 'vHhZ']).map(x => { x.ykFq = PID(x.ykFq);
      const p = player(x.ykFq);
      return { jogadorId: x.ykFq, para: teams[TID(x.gtzA)]?.nome || '', de: teams[TID(x.mCXg)]?.nome || '', paraId: TID(x.gtzA), deId: TID(x.mCXg), valor: x.bmPU, data: ymd(x.vHhZ), pos: p?.pos || '', ovr: p?.ovr || null, idade: p?.idade || null };
    }).sort((a, b) => b.data.localeCompare(a.data) || b.valor - a.valor);

    // Nomes editados (patches costumam guardar aqui os jogadores novos): nome, sobrenome, apelido, camisa
    const editados = {};
    for (const D of dbs) if (D.nQVU) for (const x of rows(D.nQVU, ['ykFq', 'HdeP', 'rREd', 'xnfZ', 'kRfb'])) {
      const full = [x.HdeP, x.rREd].filter(Boolean).join(' ').trim(), cn = (x.xnfZ || '').trim() || (x.kRfb || '').trim();
      const n = cn && !/^[A-Z .'-]+$/.test(cn) ? cn : full || cn; if (x.ykFq && n) editados[PID(x.ykFq)] = n;
    }
    const m = C ? rows(C.mPrV, ['HdeP', 'rREd'])[0] || {} : (FCc.zlrC ? (o => ({ HdeP: o.HdeP, rREd: o.QbMR }))(rows(FCc.zlrC, ['HdeP', 'QbMR'])[0] || {}) : {});
    if (fc) {
      // nomes: os que o save traz; os demais ficam para os prints
      const SN = saveNames(u, v);
      const nmOf = p => { if (!p.nm) return ''; const [f, l, j, c] = p.nm; return (c && SN[c]) || (SN[f] && SN[l] ? SN[f] + ' ' + SN[l] : SN[l] || ''); };
      for (const p of squad) { const n = nmOf(p); if (n && !editados[p.id]) editados[p.id] = n; }
      for (const p of pool) { const n = nmOf(p); if (n && !editados[p.id]) editados[p.id] = n; }
    }
    // Uniformes da época (tabela de uniformes do banco do save): 3 cores por camisa; tipo 0 titular, 1 reserva, 3 terceira
    const kits = {};
    try {
      const K = dbs.map(d => Object.values(d).find(X => X.F.qljg && X.F.MlXB && X.F.CPDe && X.F.zyzx && X.F.XAnO)).find(Boolean);
      if (K) { const hx = (r, g2, b) => '#' + [r, g2, b].map(x => (x | 0).toString(16).padStart(2, '0')).join('');
        const tri = [['CPDe', 'zyzx', 'XAnO'], ['OvKn', 'MHXK', 'Qhfp'], ['dSvZ', 'neKc', 'jUaD']];
        for (let r = 0; r < K.n; r++) { if (g(K, r, 'qFnd')) continue; const ty = g(K, r, 'MlXB'); if (ty === 2 || ty > 3) continue;
          const t = g(K, r, 'qljg'); const nm = ty === 0 ? 'casa' : ty === 1 ? 'fora' : 'terceiro';
          (kits[t] || (kits[t] = {}))[nm] = tri.map(c => hx(...c.map(k => g(K, r, k)))); } }
    } catch (e) { }
    const club = teams[clubId] || { id: clubId, nome: '?' };
    const liga = Object.values(teams).filter(t => t.id !== clubId && teamLeague[t.id] != null && teamLeague[t.id] === teamLeague[clubId]).map(t => ({ id: t.id, nome: t.nome, ovr: t.ovr, cores: t.cores }));
    return {
      label, gameDate, dataSave, temporada: (() => { const y = gd.getUTCFullYear() - (gd.getUTCMonth() < 6 ? 1 : 0); return `${y}/${String(y + 1).slice(2)}`; })(),
      tecnico: [m.HdeP, m.rREd].filter(Boolean).join(' '),
      clube: club, liga, squad, news, transfers, pool, editados, fc, kits,
      comps: (() => { try { return competicoes(u, teams, leagues, clubId, fc); } catch (e) { return null; } })()
    };
  }


  // ---------- calendário e competições (bloco do motor de competições, fora das tabelas) ----------
  // nós das competições: registros de tamanho fixo [id u16][01][id u16][nível][sigla 8][nome 32]...
  // jogos: registros de 21 bytes [n u16][01][competição u16][rodada][AAAAMMDD u32][HHMM u16][vaga casa u16][gols][x][vaga fora u16][gols][x]
  // vagas: registros de 21 bytes [vaga u16][01][grupo u16][time u32][pos][casa V E D GP GC][fora V E D GP GC][pontos]
  const COPAS = { 223: 'UEFA Champions League', 224: 'UEFA Europa League', 232: 'Supercopa da UEFA', 201: 'Copa da Inglaterra (FA Cup)', 202: 'Copa da Liga Inglesa', 203: 'EFL Trophy', 228: 'Community Shield', 204: 'Copa da França', 205: 'Copa da Liga Francesa', 233: 'Supercopa da França', 206: 'Copa da Alemanha', 230: 'Supercopa da Alemanha', 211: 'Copa da Itália', 210: 'Supercopa da Itália', 208: 'Copa do Rei', 225: 'Supercopa da Espanha', 212: 'Copa da Áustria', 213: 'Copa da Bélgica', 215: 'Copa da Dinamarca', 314: 'Copa da Holanda', 217: 'Copa da Noruega', 366: 'Copa da Polônia', 218: 'Taça de Portugal', 219: 'Copa da Escócia', 220: 'Copa da Suécia', 221: 'Copa da Suíça', 189: 'Copa da Turquia', 234: 'Copa dos EUA', 414: 'Playoff de acesso', 360: 'Playoff de acesso', 361: 'Playoff de acesso', 354: 'Playoff de acesso' };
  // EA FC (conferido no FC 27): os mesmos blocos, com a marca 01 antes do índice: nós de 49 bytes, jogos de 22 (com os pênaltis) e vagas de 23
  const COPAS_FC = { 226: 'UEFA Conference League', 227: 'UEFA Champions League', 207: 'Supercopa da Alemanha', 210: 'Copa da Itália', 211: 'Supercopa da Itália' };
  function competicoes(u, teams, leagues, clubId, fc) {
    const I = fc ? 1 : 0, M = fc ? 0 : 2, RJ = fc ? 22 : 21, RV = fc ? 23 : 21; // posição do índice, da marca e tamanho dos registros
    const u16 = o => u[o] | u[o + 1] << 8, u32 = o => (u[o] | u[o + 1] << 8 | u[o + 2] << 16 | u[o + 3] << 24) >>> 0;
    // nós
    const str = (a, b) => { let z = a; while (z < b && u[z]) z++; return String.fromCharCode(...u.subarray(a, z)); };
    const Z = fc ? 3 : 2; let r0 = -1; for (let i = 8; i < u.length - 12; i++) if (u[i] === 0x46 && u[i + 1] === 0x49 && u[i + 2] === 0x46 && u[i + 3] === 0x41 && u[i + 4] === 0 && u[i + 5] === 0 && u[i + 4 + Z] === 0x46 && u[i + 7 + Z] === 0x41) { r0 = i - (fc ? 8 : 6); break; }
    if (r0 < 0 || u16(r0 + I) !== 0) return null;
    let L = 0; for (let k = 20; k < 120; k++) if (u16(r0 + k + I) === 1 && u[r0 + k + M] === 1 && u16(r0 + k + 3) === 1) { L = k; break; }
    if (!L) return null;
    const nos = [];
    if (fc) for (let o = r0, k = 0; o + L <= u.length && u16(o + 1) === k && u[o] <= 1; o += L, k++) nos.push({ nivel: u[o + 5], sigla: str(o + 8, o + 15), desc: str(o + 15, o + 47) });
    else for (let o = r0, k = 0; o + L <= u.length && u16(o) === k && u16(o + 3) === k; o += L, k++) nos.push({ nivel: u[o + 5], sigla: str(o + 6, o + 14), desc: str(o + 12, o + 46) });
    const fimNos = r0 + nos.length * L;
    const compDe = []; { let atual = -1; nos.forEach((n, i) => { if (n.nivel === 3) atual = i; compDe[i] = n.nivel >= 3 ? atual : -1; }); }
    const nomeComp = i => { const n = nos[i]; if (!n) return ''; const s = n.sigla, a = /^C(\d+)$/.exec(s);
      if (LIGA[i]) return LIGA[i];
      if (a) { const id = +a[1]; if (fc && id >= 900 && id < 940) return 'Amistoso'; if (fc && COPAS_FC[id]) return COPAS_FC[id]; if (COPAS[id]) return COPAS[id]; if (id === 900) return 'Amistoso'; if (id >= 940) return 'Torneio de pré-temporada'; return 'Copa'; }
      if (/invitational|pst_/i.test(n.desc)) return 'Torneio de pré-temporada'; return n.desc.replace(/^.*Name_/, '') || s; };
    // corrida de registros de tamanho fixo com índice crescente
    const corrida = (de, R, ok) => { for (let p = de; p < u.length - R * 60; p++) { const q = p + I; if (u16(q) !== 0 || u16(q + R) !== 1 || u16(q + 2 * R) !== 2 || u16(q + R * 50) !== 50 || !ok(p)) continue; let n = 0; while (p + R * (n + 1) <= u.length && u16(q + R * n) === (n & 0xffff)) n++; return { p, n }; } return null; };
    const fx = corrida(fimNos, RJ, p => { if (fc && u[p] > 1) return false; for (let k = 0; k < (fc ? 3000 : 60) && p + RJ * k + 10 < u.length; k++) { const d = u32(p + RJ * k + 6); if (d >= 19900101 && d <= 20601231) return true; } return false; });
    if (!fx) return null;
    const vg = corrida(fx.p + RJ * fx.n, RV, p => u[p + M] <= 1);
    const vaga = {}, tab = {};
    if (vg) for (let k = 0; k < vg.n; k++) { const o = vg.p + RV * k; if (u[o + M] !== 1) continue; const tid = u32(o + 5); if (tid > 5e6) continue;
      const grp = u16(o + 3); vaga[k] = tid; const b = o + 10;
      (tab[grp] = tab[grp] || []).push({ id: tid, j: u[b] + u[b + 1] + u[b + 2] + u[b + 5] + u[b + 6] + u[b + 7], v: u[b] + u[b + 5], e: u[b + 1] + u[b + 6], d: u[b + 2] + u[b + 7], gp: u[b + 3] + u[b + 8], gc: u[b + 4] + u[b + 9], pts: u[b + 10] }); }
    // liga = competição com um grupo só, de 8 times ou mais; o nome vem da liga dos times
    const LIGA = {}; { const gpc = {}; for (const g of Object.keys(tab)) { const c = compDe[g]; if (c >= 0) (gpc[c] = gpc[c] || []).push(g); }
      for (const [c, gs] of Object.entries(gpc)) if (gs.length === 1 && tab[gs[0]].length >= 8) { const cnt = {}; for (const t of tab[gs[0]]) { const l = teams[t.id]?.liga; if (l) cnt[l] = (cnt[l] || 0) + 1; } const best = Object.entries(cnt).sort((x, y) => y[1] - x[1])[0]; LIGA[c] = best && best[1] >= tab[gs[0]].length / 2 ? best[0] : 'Liga'; } }
    // EA FC: copa e torneio com fase de liga (Champions) também têm grupo único; não são campeonato
    if (fc) for (const c of Object.keys(LIGA)) { const m = /^C(\d+)$/.exec(nos[c].sigla); if (LIGA[c] === 'Liga' || (m && (+m[1] >= 900 || COPAS[m[1]] || COPAS_FC[m[1]]))) delete LIGA[c]; }
    const ehLiga = i => !!LIGA[i];
    const jogos = [], porComp = {};
    for (let k = 0; k < fx.n; k++) { const o = fx.p + RJ * k; if (u[o + M] !== 1) continue; const comp = u16(o + 3); if (comp === 0xffff) continue;
      const d = u32(o + 6); if (d < 19900101 || d > 20601231) continue; const hm = u16(o + 10), h = vaga[u16(o + 12)], a = vaga[u16(o + 16)]; if (h == null || a == null) continue;
      const gh = u[o + 14], ga = u[o + 18], c = compDe[comp] >= 0 ? compDe[comp] : comp;
      const j = { data: `${String(d).slice(0, 4)}-${String(d).slice(4, 6)}-${String(d).slice(6, 8)}`, hora: hm ? `${String(Math.floor(hm / 100)).padStart(2, '0')}:${String(hm % 100).padStart(2, '0')}` : '', comp: nomeComp(c), compId: c, rodada: u[o + 5], casaId: h, foraId: a, casa: teams[h]?.nome || '', fora: teams[a]?.nome || '', gc: gh === 255 ? null : gh, gf: ga === 255 ? null : ga };
      if (fc && u[o + 15] !== 255 && u[o + 19] !== 255) { j.pc = u[o + 15]; j.pf = u[o + 19]; }
      (porComp[c] = porComp[c] || []).push(j); if (h === clubId || a === clubId) jogos.push(j); }
    jogos.sort((x, y) => (x.data + x.hora).localeCompare(y.data + y.hora));
    // campeões: competição com todos os jogos feitos
    const campeoes = [];
    for (const [c, js] of Object.entries(porComp)) { if (!js.length || js.some(j => j.gc == null)) continue; const nm = nomeComp(+c); if (/Amistoso/.test(nm)) continue;
      let w = null;
      if (ehLiga(+c)) { const gs = Object.keys(tab).filter(g => compDe[g] === +c); if (gs.length === 1) { const t = tab[gs[0]].slice().sort((x, y) => y.pts - x.pts || (y.gp - y.gc) - (x.gp - x.gc) || y.gp - x.gp)[0]; if (t && t.j) w = t.id; } }
      else { const f = js.slice().sort((x, y) => (y.data + y.hora).localeCompare(x.data + x.hora))[0]; if (f.gc !== f.gf) w = f.gc > f.gf ? f.casaId : f.foraId; else if (f.pc != null && f.pc !== f.pf) w = f.pc > f.pf ? f.casaId : f.foraId; }
      if (w) campeoes.push({ comp: nm, compId: +c, timeId: w, time: teams[w]?.nome || '', data: js.reduce((m, j) => j.data > m ? j.data : m, '') }); }
    // tabela da liga do clube
    let tabela = null; { const g = Object.keys(tab).find(g => ehLiga(compDe[g]) && tab[g].some(t => t.id === clubId)); if (g) tabela = { comp: nomeComp(compDe[g]), linhas: tab[g].slice().sort((x, y) => y.pts - x.pts || (y.gp - y.gc) - (x.gp - x.gc) || y.gp - x.gp).map(t => ({ ...t, nome: teams[t.id]?.nome || '' })) }; }
    return { jogos, campeoes, tabela };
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
