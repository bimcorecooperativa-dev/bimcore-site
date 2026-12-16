/* BIMCORE — Orçamentos de serviços para clientes (área interna, coordenação)
   Preço ao cliente = horas × custo da hora para a cooperativa × (1 + softwares) ÷ (1 − Custo de Operação e Gestão)
   + despesas (carro, drone) ÷ (1 − Custo de Operação e Gestão).
   Custo da hora = valor-hora da categoria × (1 + INSS patronal + FIC da cooperativa + 1/12 de 13º + 1/12 de férias)
   + auxílio-alimentação proporcional (mesma fórmula do orçamento dos projetos).
   Os valores da cooperativa ficam em orc_base; cada orçamento guarda uma cópia dos valores que usou. */
(function () {
  "use strict";
  const UI = window.UI, API = window.API, Fin = window.Fin;
  const { $, esc, moeda, horas, data, acao, confirmar, toast } = UI;

  const FUNCOES = {
    projetista: { rot: "Projetista", cat: "Pleno", cons: "CREA" },
    modelador: { rot: "Modelador", cat: "Pleno", cons: "CFT" },
    senior: { rot: "Sênior (simulação, orçamento, planejamento)", cat: "Sênior", cons: "CREA" },
    coord: { rot: "Coordenação BIM", cat: "Coordenador", cons: "CREA" }
  };
  /* Valores de partida: os da planilha de preços de dez/2026 (composições próprias calibradas pela proposta de Maricá,
     levantamento da Casa Bianca e estudo de Manaus). A coordenação ajusta em "Valores da cooperativa". */
  const PADRAO = {
    sm: null, softwares_pct: 0.10,
    funcoes: JSON.parse(JSON.stringify(FUNCOES)),
    servicos: [
      { id: "arq", nome: "Projeto executivo de arquitetura", h: { projetista: 0.17488614, modelador: 0.34977228, senior: 0.08744307, coord: 0.034977228 }, origem: "Composição BIM03" },
      { id: "est", nome: "Projeto executivo estrutural", h: { projetista: 0.15955479, modelador: 0.15955479, senior: 0.05318495, coord: 0.03191096 }, origem: "BIM07 calibrado pela proposta de Maricá (fator 0,569)" },
      { id: "hid", nome: "Projeto de instalações hidráulicas", h: { projetista: 0.06042278, modelador: 0.06042278, senior: 0.0302115, coord: 0.0120846 }, origem: "BIM04 calibrado por Maricá (fator 2,103)" },
      { id: "esg", nome: "Projeto de esgoto e águas pluviais", h: { projetista: 0.04303242, modelador: 0.04303242, senior: 0.02151613, coord: 0.00860642 }, origem: "BIM06 calibrado por Maricá (fator 1,615)" },
      { id: "ele", nome: "Projeto de instalações elétricas", h: { projetista: 0.05786223, modelador: 0.05786223, senior: 0.02893111, coord: 0.01157245 }, origem: "BIM05 calibrado por Maricá (fator 0,495)" },
      { id: "hvac", nome: "Projeto de climatização (HVAC)", h: { projetista: 0.0634, modelador: 0.0634, senior: 0.01126, coord: 0.016234 }, origem: "BIM09 calibrado por Maricá: R$ 30,17 ÷ R$ 29,41 = fator 1,026" },
      { id: "aut", nome: "Projeto de automação e segurança", h: { projetista: 0, modelador: 0.175989, senior: 0.035198, coord: 0.013199 }, origem: "BIM11 calibrado por Maricá: R$ 31,47 ÷ R$ 22,11 = fator 1,424 (o arquivo tem a linha de cadista duas vezes e nenhuma de pleno)" },
      { id: "orc", nome: "Orçamento da obra", h: { projetista: 0.0304, modelador: 0.0025, senior: 0, coord: 0.0051 }, origem: "Fase 5 MCMV revista pelo tempo medido em BIM (UNEMAT, 2018)" },
      { id: "plan", nome: "Planejamento da obra (cronograma e 4D)", h: { projetista: 0.089054, modelador: 0.0074, senior: 0, coord: 0.014886 }, origem: "Preço da Fase 6 MCMV (R$ 27,00/m²) convertido em horas com a mesma proporção de funções da Fase 5; trocar pela composição analítica da Fase 6" }
    ],
    topo: { funcao: "modelador", escritorio_h_m2: 0.005819, prep_h: 1, drone_h_m2: 0.0000123, iphone_h_m2: 0.00116, proc_h: 1 },
    desloc: { gasolina: 6.99, consumo: 13, deprec_km: 0.25, velocidade: 50 },
    drone: { preco: 8999, vida_anos: 3, levantamentos_ano: 24 }
  };
  const ST = { rascunho: ["rascunho", ""], enviado: ["enviado ao cliente", "info"], aceito: ["aceito", "ok"], recusado: ["recusado", "err"] };
  let aba = "lista";

  /* campos numéricos: aceitam vírgula ou ponto como decimal, sem separador de milhar */
  const num = (v) => { if (v == null) return null; const t = String(v).trim().replace(/\s/g, "").replace(",", "."); if (t === "") return null; const n = Number(t); return isFinite(n) ? n : null; };
  const fmt = (n, d) => (n == null || n === "" ? "" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: d == null ? 8 : d, useGrouping: d != null }));
  const copia = (o) => JSON.parse(JSON.stringify(o));
  const mesclar = (b) => { const o = copia(PADRAO); if (!b) return o; ["sm", "softwares_pct"].forEach((k) => { if (b[k] !== undefined) o[k] = b[k]; });
    ["topo", "desloc", "drone"].forEach((k) => { o[k] = { ...o[k], ...(b[k] || {}) }; });
    if (b.funcoes) Object.keys(o.funcoes).forEach((k) => { o.funcoes[k] = { ...o.funcoes[k], ...(b.funcoes[k] || {}) }; });
    if (Array.isArray(b.servicos) && b.servicos.length) { const ids = b.servicos.map((x) => x.id); o.servicos = b.servicos.concat(PADRAO.servicos.filter((x) => !ids.includes(x.id)).map(copia)); }
    return o; };

  /* ---------- cálculo ---------- */
  function custos(finPar, v) {
    const par = Fin.params({ ...finPar, ...(v.sm ? { sm: v.sm } : {}) });
    const fator = 1 + Number(par.patronal_pct || 0) + Number(par.fic_coop_pct || 0) + 2 / 12;
    const alim = Number(par.alim_pct || 0) * Number(par.sm || 0) / Number(par.horas_dia || 6);
    const ch = {}; Object.entries(v.funcoes).forEach(([k, f]) => { ch[k] = Fin.valorHoraDe(f.cat, f.cons, par) * fator + alim; });
    return { par, ch, op: Number(par.custo_op_pct != null ? par.custo_op_pct : 0.2) };
  }
  function calcular(finPar, d) {
    const v = d.valores, { par, ch, op } = custos(finPar, v), soft = Number(v.softwares_pct || 0);
    const preco = (hs) => Object.entries(hs).reduce((t, [k, h]) => t + h * (ch[k] || 0), 0) * (1 + soft) / (1 - op);
    const linhas = [], A = Number(d.area_construida || 0), T = Number(d.area_terreno || 0), dist = Number(d.distancia_km || 0);
    const kmCusto = Number(v.desloc.gasolina || 0) / Math.max(0.1, Number(v.desloc.consumo || 0)) + Number(v.desloc.deprec_km || 0);
    const viagemH = dist > 0 ? 2 * dist / Math.max(1, Number(v.desloc.velocidade || 50)) : 0, viagemR = 2 * dist * kmCusto;
    v.servicos.forEach((s) => { if (!(d.servicos || {})[s.id]) return;
      const hs = {}; Object.keys(s.h).forEach((k) => { hs[k] = Number(s.h[k] || 0) * A; });
      const h = Object.values(hs).reduce((a, b) => a + b, 0); linhas.push({ nome: s.nome, det: `${fmt(A, 2)} m² construídos`, horas: h, desp: 0, preco: preco(hs) }); });
    const tf = v.topo.funcao || "modelador", avisos = [];
    if (d.topo_escritorio) { const h = Number(v.topo.escritorio_h_m2 || 0) * T; linhas.push({ nome: "Levantamento topográfico: modelagem do terreno no escritório", det: `${fmt(T, 2)} m² de terreno`, horas: h, desp: 0, preco: preco({ [tf]: h }) }); }
    if (d.topo_campo === "drone" || d.topo_campo === "iphone") {
      /* O iPhone é menos eficiente que o drone: o cliente nunca paga mais por isso.
         O preço com drone é o teto; o que passar dele fica por conta da cooperativa. */
      const n = Math.max(1, Number(d.visitas_campo || 1));
      const campo = (eq) => {
        const taxa = eq === "drone" ? v.topo.drone_h_m2 : v.topo.iphone_h_m2;
        const h = n * (viagemH + Number(v.topo.prep_h || 0) + Number(v.topo.proc_h || 0)) + Number(taxa || 0) * T;
        const drone = eq === "drone" ? n * Number(v.drone.preco || 0) / Math.max(1, Number(v.drone.vida_anos || 1) * Number(v.drone.levantamentos_ano || 1)) : 0;
        const desp = n * viagemR + drone;
        return { h, drone, desp, preco: preco({ [tf]: h }) + desp / (1 - op), semTaxa: taxa == null || taxa === "" };
      };
      const dr = campo("drone");
      if (d.topo_campo === "drone") linhas.push({ nome: "Levantamento de campo com drone", det: `${n} ida(s) ao local · viagem, preparação, voo e processamento · desgaste do drone ${moeda(dr.drone)}`, horas: dr.h, desp: dr.desp, preco: dr.preco });
      else {
        const ip = campo("iphone"); if (ip.semTaxa) avisos.push("Informe o tempo de varredura com o iPhone por m² (Valores deste orçamento). Até lá, a varredura entra com zero hora.");
        const teto = Math.min(ip.preco, dr.preco), absorve = ip.preco - teto;
        linhas.push({ nome: "Levantamento de campo com iPhone com LiDAR", det: `${n} ida(s) ao local · viagem, preparação, varredura e processamento${absorve > 0.005 ? ` · limitado ao preço com drone; a cooperativa absorve ${moeda(absorve)}` : ""}`, horas: ip.h, desp: ip.desp, preco: teto, absorve });
      }
    }
    const nr = Number(d.reunioes || 0);
    if (nr > 0) { const h = nr * (viagemH + Number(d.reuniao_h || 0)), desp = nr * viagemR, f = d.reuniao_funcao || "coord";
      linhas.push({ nome: "Reuniões e visitas presenciais", det: `${nr} ida(s) ao local · ${fmt(d.reuniao_h || 0, 2)} h no local cada · ${esc((v.funcoes[f] || {}).rot || f)}`, horas: h, desp, preco: preco({ [f]: h }) + desp / (1 - op) }); }
    const total = linhas.reduce((t, l) => t + l.preco, 0), th = linhas.reduce((t, l) => t + l.horas, 0);
    return { linhas, total, horas: th, porM2: A ? total / A : null, ch, par, op, soft, kmCusto, viagemH, viagemR, avisos };
  }

  /* ---------- tela ---------- */
  async function render(el, ctx) {
    const [base, finPar] = await Promise.all([API.orcamentos.base(), API.fin.parametros().catch(() => ({}))]);
    const valores = mesclar(base && base.dados && Object.keys(base.dados).length ? base.dados : null);
    const recarregar = () => render(el, ctx);
    const cab = `<div class="pag-cab"><div><p class="eyebrow">Captação</p><h1>Orçamentos de serviços</h1></div>${aba === "lista" ? '<button class="btn btn-primary" id="or-novo">Novo orçamento</button>' : ""}</div>
      <p class="muted">Preço com os valores da cooperativa: horas de cada função × custo da hora para a cooperativa (valor-hora da tabela + encargos e auxílio-alimentação) × (1 + softwares) ÷ (1 − ${fmt(custos(finPar, valores).op * 100, 1)}% do Custo de Operação e Gestão, que inclui a comissão de 5% das imobiliárias). Cada projeto já inclui, nas horas de sênior e de coordenação, as simulações de desempenho e a coordenação e compatibilização com os outros projetos, como dizem as composições próprias. Não inclui os impostos da nota (PIS, COFINS, ISS).</p>
      <nav class="subabas" role="tablist">${[["lista", "Orçamentos"], ["base", "Valores da cooperativa"]].map(([k, t]) => `<button role="tab" data-aba="${k}" aria-selected="${aba === k}">${t}</button>`).join("")}</nav>`;
    if (aba === "base") { el.innerHTML = cab + htmlBase(valores, finPar, base); ligarAbas(el, recarregar); ligarBase(el, valores, recarregar); return; }
    const lista = await API.orcamentos.listar();
    el.innerHTML = cab + (lista.length ? `<div class="tabela-wrap"><table class="tabela tabela-fichas"><thead><tr><th>Cliente</th><th>Local da obra</th><th class="num">Total</th><th>Situação</th><th>Atualizado</th><th></th></tr></thead><tbody>
      ${lista.map((o) => `<tr><td>${esc(o.cliente)}${o.dados && o.dados.area_construida ? `<span class="sub">${fmt(o.dados.area_construida, 2)} m² construídos</span>` : ""}</td><td>${esc(o.local_obra || "—")}</td><td class="num">${moeda(o.total)}</td>
        <td><span class="selo ${(ST[o.status] || ["", ""])[1]}">${(ST[o.status] || [o.status])[0]}</span></td><td>${data(o.atualizado_em)}</td>
        <td class="acoes-celula"><button class="btn btn-ghost btn-sm" data-abrir="${o.id}">Abrir</button><button class="btn btn-ghost btn-sm" data-dup="${o.id}">Duplicar</button><button class="btn btn-danger btn-sm" data-del="${o.id}">Excluir</button></td></tr>`).join("")}
      </tbody></table></div>` : '<p class="vazio">Nenhum orçamento ainda. Toque em Novo orçamento: os valores da cooperativa já vêm preenchidos, e você só informa o cliente, o local, as áreas e os serviços.</p>');
    ligarAbas(el, recarregar);
    $("#or-novo").onclick = () => editor(el, ctx, finPar, { cliente: "", local_obra: "", status: "rascunho", dados: novoDados(valores) }, recarregar);
    el.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b) return; const id = b.dataset.abrir || b.dataset.dup || b.dataset.del; const o = lista.find((x) => x.id === id); if (!o) return;
      if (b.dataset.abrir) return editor(el, ctx, finPar, copia(o), recarregar);
      if (b.dataset.dup) { const n = copia(o); delete n.id; n.cliente = o.cliente + " (cópia)"; n.status = "rascunho"; return editor(el, ctx, finPar, n, recarregar); }
      if (b.dataset.del) { if (!(await confirmar(`Excluir o orçamento de ${o.cliente}? Não dá para desfazer.`, "Excluir"))) return; if (await acao(b, () => API.orcamentos.excluir(id), "Orçamento excluído.")) recarregar(); }
    };
  }
  const novoDados = (valores) => ({ contato: "", distancia_km: "", area_construida: "", area_terreno: "", servicos: {}, topo_escritorio: false, topo_campo: "nenhum", visitas_campo: 1, reunioes: 0, reuniao_h: 1, reuniao_funcao: "coord", observacao: "", valores: copia(valores) });
  function ligarAbas(el, recarregar) { el.querySelectorAll("[data-aba]").forEach((b) => { b.onclick = () => { aba = b.dataset.aba; el.onclick = null; recarregar(); }; }); }

  const campo = (id, rot, val, dica, extra) => `<div class="field"><label for="${id}">${rot}</label><input class="input" id="${id}" inputmode="decimal" value="${esc(val == null ? "" : fmt(val))}" ${extra || ""}>${dica ? `<span class="hint">${dica}</span>` : ""}</div>`;

  /* campos compartilhados entre a base e o orçamento: SM, softwares, deslocamento, drone e topografia */
  function htmlValores(v, finPar, pre) {
    const sm = Fin.params(finPar).sm;
    return `<div class="form-grid">
        ${campo(pre + "sm", "Salário mínimo do cálculo (R$)", v.sm, `Vazio = o vigente na cooperativa (${moeda(sm)}). Para 2027, a previsão do PLOA é R$ 1.741.`)}
        ${campo(pre + "soft", "Softwares sobre a mão de obra (%)", v.softwares_pct * 100, "Como nas composições próprias")}
        ${campo(pre + "gas", "Gasolina (R$/litro)", v.desloc.gasolina)}
        ${campo(pre + "cons", "Consumo do carro (km/litro)", v.desloc.consumo, "Do carro de quem vai")}
        ${campo(pre + "dep", "Depreciação do carro (R$/km)", v.desloc.deprec_km, "NaPista 2026: 10% ao ano de um carro de R$ 50 mil rodando 20.000 km")}
        ${campo(pre + "vel", "Velocidade média na estrada (km/h)", v.desloc.velocidade)}
        ${campo(pre + "dpre", "Drone: preço (R$)", v.drone.preco, "DJI Mini 4 Pro, combo Fly More (até R$ 8.999 em 2026)")}
        ${campo(pre + "dvida", "Drone: vida útil (anos)", v.drone.vida_anos)}
        ${campo(pre + "dlev", "Drone: levantamentos por ano", v.drone.levantamentos_ano, "Ajustar com a demanda real")}
        ${campo(pre + "tesc", "Topografia no escritório (h por m² de terreno)", v.topo.escritorio_h_m2, "Casa Bianca: cerca de 6 h para 1.031 m²")}
        ${campo(pre + "tprep", "Preparação no local (h por ida)", v.topo.prep_h, "Estimativa: trocar pelo tempo medido no primeiro levantamento")}
        ${campo(pre + "tdro", "Voo do drone (h por m² de terreno)", v.topo.drone_h_m2, "Manaus: voo de 9 min para 12.223 m²")}
        ${campo(pre + "tiph", "Varredura com iPhone (h por m² de terreno)", v.topo.iphone_h_m2, "Treccani et al. (ISPRS, 2024): rua de 72 × 4 m em até 20 min; trocar pelo tempo medido. O preço nunca passa do preço com drone")}
        ${campo(pre + "tproc", "Processamento da nuvem (h por levantamento)", v.topo.proc_h, "Manaus: cerca de 1 h")}
      </div>`;
  }
  function lerValores(raiz, v, pre) {
    const g = (id) => num($("#" + pre + id, raiz).value);
    v.sm = g("sm"); const s = g("soft"); v.softwares_pct = s == null ? 0 : s / 100;
    v.desloc = { gasolina: g("gas"), consumo: g("cons"), deprec_km: g("dep"), velocidade: g("vel") };
    v.drone = { preco: g("dpre"), vida_anos: g("dvida"), levantamentos_ano: g("dlev") };
    v.topo = { ...v.topo, escritorio_h_m2: g("tesc"), prep_h: g("tprep"), drone_h_m2: g("tdro"), iphone_h_m2: g("tiph"), proc_h: g("tproc") };
    return v;
  }

  function htmlBase(v, finPar, base) {
    const { ch } = custos(finPar, v);
    return `<section class="painel"><h2>Custo da hora por função</h2>
        <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Função</th><th>Categoria</th><th>Conselho</th><th class="num">Custo da hora</th></tr></thead><tbody>
        ${Object.entries(v.funcoes).map(([k, f]) => `<tr><td>${esc(f.rot)}</td><td><select class="input" data-fcat="${k}">${Fin.CATEGORIAS_SAL.map(([c]) => `<option ${c === f.cat ? "selected" : ""}>${c}</option>`).join("")}</select></td>
          <td><select class="input" data-fcons="${k}">${Object.keys(Fin.PISO_CONSELHO).map((c) => `<option ${c === f.cons ? "selected" : ""}>${c}</option>`).join("")}</select></td><td class="num">${moeda(ch[k])}</td></tr>`).join("")}
        </tbody></table></div><p class="hint">O valor-hora vem da tabela salarial da cooperativa (Configurações do financeiro). Aqui só se escolhe a categoria e o conselho de cada função.</p></section>
      <section class="painel"><h2>Produtividade dos serviços (horas por m² construído)</h2>
        <div class="tabela-wrap"><table class="tabela"><thead><tr><th>Serviço</th>${Object.values(v.funcoes).map((f) => `<th class="num">${esc(f.rot.split(" (")[0])}</th>`).join("")}<th>Origem</th></tr></thead><tbody>
        ${v.servicos.map((s, i) => `<tr><td><input class="input" style="min-width:16rem" data-snome="${i}" value="${esc(s.nome)}"></td>${Object.keys(v.funcoes).map((k) => `<td class="num"><input class="input" style="width:6.5rem;text-align:right" inputmode="decimal" data-sh="${i}|${k}" value="${fmt(s.h[k] || 0)}"></td>`).join("")}<td><input class="input" style="min-width:16rem" data-sori="${i}" value="${esc(s.origem || "")}"></td></tr>`).join("")}
        </tbody></table></div></section>
      <section class="painel"><h2>Deslocamento, drone e levantamento topográfico</h2>${htmlValores(v, finPar, "b-")}</section>
      <div class="sol-acoes"><button class="btn btn-primary" id="b-salvar">Salvar valores da cooperativa</button><button class="btn btn-ghost" id="b-padrao">Voltar aos valores de partida</button>
        <span class="hint">${base && base.atualizado_em && base.dados && Object.keys(base.dados).length ? "Última alteração em " + data(base.atualizado_em) : "Ainda não salvos: são os valores de partida da planilha de preços."} Orçamentos já feitos guardam os valores que usaram e não mudam.</span></div>`;
  }
  function ligarBase(el, v, recarregar) {
    $("#b-salvar").onclick = async (e) => {
      const n = copia(v);
      el.querySelectorAll("[data-fcat]").forEach((s) => { n.funcoes[s.dataset.fcat].cat = s.value; });
      el.querySelectorAll("[data-fcons]").forEach((s) => { n.funcoes[s.dataset.fcons].cons = s.value; });
      el.querySelectorAll("[data-snome]").forEach((i) => { n.servicos[+i.dataset.snome].nome = i.value.trim(); });
      el.querySelectorAll("[data-sori]").forEach((i) => { n.servicos[+i.dataset.sori].origem = i.value.trim(); });
      el.querySelectorAll("[data-sh]").forEach((i) => { const [k, f] = i.dataset.sh.split("|"); n.servicos[+k].h[f] = num(i.value) || 0; });
      lerValores(el, n, "b-");
      if (await acao(e.currentTarget, () => API.orcamentos.salvarBase(n), "Valores da cooperativa salvos. Os próximos orçamentos já saem com eles.")) recarregar();
    };
    $("#b-padrao").onclick = async (e) => { if (!(await confirmar("Voltar todos os valores aos de partida da planilha de preços?", "Voltar"))) return; if (await acao(e.currentTarget, () => API.orcamentos.salvarBase(copia(PADRAO)), "Valores de partida restaurados.")) recarregar(); };
  }

  /* ---------- editor de um orçamento ---------- */
  function editor(el, ctx, finPar, o, aoSair) {
    const d = o.dados, v = d.valores = mesclar(d.valores);
    el.onclick = null;
    el.innerHTML = `<div class="pag-cab"><div><p class="eyebrow">Orçamento de serviços</p><h1>${o.id ? esc(o.cliente) : "Novo orçamento"}</h1></div><button class="btn btn-ghost" id="ed-voltar">Voltar à lista</button></div>
      <section class="painel"><h2>Cliente e obra</h2><div class="form-grid">
        <div class="field"><label for="ed-cli">Cliente</label><input class="input" id="ed-cli" maxlength="150" value="${esc(o.cliente)}"></div>
        <div class="field"><label for="ed-ctt">Contato (telefone ou e-mail)</label><input class="input" id="ed-ctt" value="${esc(d.contato || "")}"></div>
        <div class="field full"><label for="ed-loc">Local da obra (endereço, bairro, município)</label><input class="input" id="ed-loc" value="${esc(o.local_obra || "")}"></div>
        ${campo("ed-dist", "Distância até a obra, só ida (km)", d.distancia_km, "De onde sai o cooperado que vai")}
        ${campo("ed-ac", "Área construída (m²)", d.area_construida)}
        ${campo("ed-at", "Área do terreno (m²)", d.area_terreno)}
        <div class="field"><label for="ed-st">Situação</label><select class="input" id="ed-st">${Object.entries(ST).map(([k, [t]]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div></section>
      <section class="painel"><h2>Serviços</h2>
        <div class="form-grid">${v.servicos.map((s) => `<label class="ciente"><input type="checkbox" data-serv="${s.id}" ${(d.servicos || {})[s.id] ? "checked" : ""}> <span>${esc(s.nome)}</span></label>`).join("")}
          <label class="ciente"><input type="checkbox" id="ed-tesc" ${d.topo_escritorio ? "checked" : ""}> <span>Levantamento topográfico: modelagem do terreno no escritório</span></label></div>
        <div class="form-grid">
          <div class="field"><label for="ed-tc">Levantamento de campo</label><select class="input" id="ed-tc">${[["nenhum", "Não"], ["drone", "Com drone"], ["iphone", "Com iPhone com LiDAR"]].map(([k, t]) => `<option value="${k}" ${d.topo_campo === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
          ${campo("ed-vc", "Idas ao local para o levantamento", d.visitas_campo)}
          ${campo("ed-re", "Reuniões e visitas presenciais", d.reunioes, "Cada uma soma a viagem de ida e volta")}
          ${campo("ed-rh", "Horas no local por reunião", d.reuniao_h)}
          <div class="field"><label for="ed-rf">Quem vai às reuniões</label><select class="input" id="ed-rf">${Object.entries(v.funcoes).map(([k, f]) => `<option value="${k}" ${d.reuniao_funcao === k ? "selected" : ""}>${esc(f.rot)}</option>`).join("")}</select></div>
        </div></section>
      <details class="painel"><summary><b>Valores deste orçamento</b> <span class="hint">(vêm da cooperativa; mude só o que for diferente para este cliente, como a gasolina da região)</span></summary>${htmlValores(v, finPar, "ev-")}</details>
      <div class="field full"><label for="ed-obs">Observações</label><textarea class="input" id="ed-obs" rows="2">${esc(d.observacao || "")}</textarea></div>
      <section class="painel" id="ed-res"></section>
      <div class="sol-acoes"><button class="btn btn-primary" id="ed-salvar">Salvar orçamento</button><button class="btn btn-ghost" id="ed-copiar">Copiar resumo para enviar</button></div>`;

    const ler = () => {
      o.cliente = $("#ed-cli", el).value.trim(); o.local_obra = $("#ed-loc", el).value.trim(); o.status = $("#ed-st", el).value;
      Object.assign(d, { contato: $("#ed-ctt", el).value.trim(), distancia_km: num($("#ed-dist", el).value), area_construida: num($("#ed-ac", el).value), area_terreno: num($("#ed-at", el).value),
        topo_escritorio: $("#ed-tesc", el).checked, topo_campo: $("#ed-tc", el).value, visitas_campo: num($("#ed-vc", el).value) || 1, reunioes: num($("#ed-re", el).value) || 0,
        reuniao_h: num($("#ed-rh", el).value) || 0, reuniao_funcao: $("#ed-rf", el).value, observacao: $("#ed-obs", el).value.trim() });
      d.servicos = {}; el.querySelectorAll("[data-serv]").forEach((c) => { if (c.checked) d.servicos[c.dataset.serv] = true; });
      lerValores(el, v, "ev-");
    };
    const mostrar = () => {
      ler(); const r = calcular(finPar, d);
      $("#ed-res", el).innerHTML = `<h2>Resultado</h2>${r.avisos.map((a) => `<div class="notice warn">${esc(a)}</div>`).join("")}
        ${r.linhas.length ? `<div class="tabela-wrap"><table class="tabela tabela-fichas"><thead><tr><th>Item</th><th class="num">Horas</th><th class="num">Despesas</th><th class="num">Preço ao cliente</th></tr></thead><tbody>
          ${r.linhas.map((l) => `<tr><td>${esc(l.nome)}<span class="sub">${l.det}</span></td><td class="num">${horas(l.horas)}</td><td class="num">${l.desp ? moeda(l.desp) : "—"}</td><td class="num">${moeda(l.preco)}</td></tr>`).join("")}
          </tbody><tfoot><tr><td>Total</td><td class="num">${horas(r.horas)}</td><td class="num">${moeda(r.linhas.reduce((t, l) => t + l.desp, 0))}</td><td class="num">${moeda(r.total)}</td></tr></tfoot></table></div>
          <p class="hint">${r.porM2 ? `${moeda(r.porM2)} por m² construído. ` : ""}Carro: ${moeda(r.kmCusto)} por km; ida e volta ${horas(r.viagemH)} e ${moeda(r.viagemR)}. Custo da hora: ${Object.entries(r.ch).map(([k, c]) => `${esc(v.funcoes[k].rot.split(" (")[0])} ${moeda(c)}`).join(" · ")}. Salário mínimo usado: ${moeda(r.par.sm)}.</p>`
        : '<p class="vazio">Marque ao menos um serviço e informe as áreas.</p>'}`;
      return r;
    };
    el.querySelectorAll("input, select, textarea").forEach((i) => { i.addEventListener("input", mostrar); i.addEventListener("change", mostrar); });
    mostrar();
    $("#ed-voltar").onclick = () => aoSair();
    $("#ed-salvar").onclick = async (e) => {
      const r = mostrar(); if (o.cliente.length < 2) return toast("Informe o cliente.", "err");
      const salvo = await acao(e.currentTarget, () => API.orcamentos.salvar({ id: o.id, cliente: o.cliente, local_obra: o.local_obra, status: o.status, dados: d, total: Math.round(r.total * 100) / 100 }), "Orçamento salvo.");
      if (salvo && salvo.id) o.id = salvo.id;
    };
    $("#ed-copiar").onclick = async () => {
      const r = mostrar();
      const txt = [`Orçamento BIMCORE Cooperativa de Trabalho`, `Cliente: ${o.cliente || "—"}`, o.local_obra ? `Local da obra: ${o.local_obra}` : null, d.area_construida ? `Área construída: ${fmt(d.area_construida, 2)} m²` : null, "",
        ...r.linhas.map((l) => `• ${l.nome}: ${moeda(l.preco)}`), "", `Total: ${moeda(r.total)}`, d.observacao ? `\n${d.observacao}` : null].filter((x) => x !== null).join("\n");
      try { await navigator.clipboard.writeText(txt); toast("Resumo copiado. É só colar no WhatsApp ou no e-mail."); } catch (err) { UI.modal(`<h2>Resumo</h2><textarea class="input" rows="12" readonly>${esc(txt)}</textarea><div class="modal-acoes"><button class="btn btn-ghost btn-sm" data-fechar>Fechar</button></div>`); }
    };
  }

  window.Orcamentos = { titulo: "Orçamentos de serviços", render, calcular, PADRAO };
})();
