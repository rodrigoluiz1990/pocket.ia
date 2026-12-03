const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync("missions.js", "utf8"), context);
const { normalizeMissions, missionProgress, filterMissions } = context.window.PocketiaMissions;

const missions = normalizeMissions({
  missoes: [
    {
      id: "a1-kanto",
      expansao: "A1",
      tipo: "tematica",
      nome: "Iniciais de Kanto",
      requisitos: [
        { quantidade: 1, cartas: ["a1-001"] },
        { quantidade: 1, cartas: ["a1-033"] },
        { quantidade: 1, cartas: ["a1-053", "a1-053"] }
      ]
    },
    {
      id: "a1-secreta",
      expansao: "A1",
      tipo: "Secreta",
      nome: "Lendas",
      requisitos: [{ quantidade: 2, cartas: ["a1-129", "a1-130", "a1-131"] }]
    },
    { id: "a2-sem-dados", expansao: "A2", tipo: "outro", nome: "Sem lista", requisitos: [{ quantidade: 1, cartas: [] }] }
  ]
});

// Normalizacao: tipo desconhecido vira tematica, cartas repetidas e grupos vazios saem.
assert.equal(missions[1].tipo, "secreta");
assert.equal(missions[2].tipo, "tematica");
assert.equal(missions[2].requisitos.length, 0);
assert.deepEqual([...missions[0].requisitos[2].cartas], ["a1-053"]);

// Progresso: grupo "2 destas" conta no maximo 2, mesmo com 3 possuidas.
const empty = missionProgress(missions[0], []);
assert.equal(empty.status, "nao-iniciada");
assert.equal(empty.total, 3);
assert.deepEqual([...empty.faltantes], ["a1-001", "a1-033", "a1-053"]);

const partial = missionProgress(missions[0], new Set(["a1-001"]));
assert.equal(partial.status, "andamento");
assert.equal(partial.feitos, 1);
assert.deepEqual([...partial.faltantes], ["a1-033", "a1-053"]);

const legends = missionProgress(missions[1], ["a1-129", "a1-130", "a1-131"]);
assert.equal(legends.feitos, 2);
assert.equal(legends.completa, true);
assert.equal(legends.faltantes.length, 0);

const oneLegend = missionProgress(missions[1], ["a1-130"]);
assert.deepEqual([...oneLegend.faltantes], ["a1-129", "a1-131"]);

// Missao sem cartas nunca aparece como completa.
assert.equal(missionProgress(missions[2], []).completa, false);

// Filtros: tipo, status, expansao e busca pelo nome de carta exigida.
const owned = new Set(["a1-129", "a1-130"]);
const cardsById = new Map([["a1-033", { nome: "Charmander" }]]);
assert.deepEqual(Array.from(filterMissions(missions, { tipo: "secreta" }, owned), (m) => m.id), ["a1-secreta"]);
assert.deepEqual(Array.from(filterMissions(missions, { status: "completa" }, owned), (m) => m.id), ["a1-secreta"]);
assert.deepEqual(Array.from(filterMissions(missions, { status: "nao-iniciada" }, owned), (m) => m.id), ["a1-kanto", "a2-sem-dados"]);
assert.deepEqual(Array.from(filterMissions(missions, { expansao: "a2" }, owned), (m) => m.id), ["a2-sem-dados"]);
assert.deepEqual(Array.from(filterMissions(missions, { query: "charmánder" }, owned, cardsById), (m) => m.id), ["a1-kanto"]);

// Recompensa: "Emblema" nao confunde com "Tiquete de Emblema"; raridade usa as cartas exigidas.
const { rewardTypes } = context.window.PocketiaMissions;
const rewarded = normalizeMissions([
  { id: "r1", nome: "A", recompensa: "Ampulheta de Escolha Misteriosa x12, Tíquete de Emblema (Luz Triunfante) x1", requisitos: [{ cartas: ["a1-001"] }] },
  { id: "r2", nome: "B", recompensa: "Ampulheta de Pacote x12, Emblema Articuno, Zapdos e Moltres", requisitos: [{ cartas: ["a1-284"] }] },
  { id: "r3", nome: "C", recompensa: "Capa Mega Mewtwo, Fundo Rua Vintage", requisitos: [] }
]);
assert.deepEqual([...rewardTypes(rewarded[0])], ["ampulheta-misteriosa", "tiquete-emblema"]);
assert.deepEqual([...rewardTypes(rewarded[1])], ["ampulheta-pacote", "emblema"]);
assert.deepEqual([...rewardTypes(rewarded[2])], ["capa", "cosmeticos"]);
const rarityCards = new Map([["a1-001", { raridade: "Comum" }], ["a1-284", { raridade: "Super Raro" }]]);
assert.deepEqual(Array.from(filterMissions(rewarded, { recompensa: "emblema" }, []), (m) => m.id), ["r2"]);
assert.deepEqual(Array.from(filterMissions(rewarded, { raridade: "Super Raro" }, [], rarityCards), (m) => m.id), ["r2"]);
assert.deepEqual(Array.from(filterMissions(rewarded, { raridade: "Comum", recompensa: "ampulheta-misteriosa" }, [], rarityCards), (m) => m.id), ["r1"]);
assert.deepEqual(Array.from(filterMissions(rewarded, { raridade: ["Comum", "Super Raro"] }, [], rarityCards), (m) => m.id), ["r1", "r2"]);
assert.deepEqual(Array.from(filterMissions(rewarded, { recompensa: ["emblema", "capa"] }, []), (m) => m.id), ["r2", "r3"]);
assert.deepEqual(Array.from(filterMissions(rewarded, { raridade: ["Metalizada"] }, [], new Map([["a1-001", { raridade: "Comum", metalizada: true }]])), (m) => m.id), ["r1"]);
assert.deepEqual(Array.from(filterMissions(missions, { status: ["completa", "andamento"] }, ["a1-001", "a1-129", "a1-130"]), (m) => m.id), ["a1-kanto", "a1-secreta"]);

// Recompensa em itens: virgula dentro do nome nao quebra o item; quantidade e nome separados.
const items = context.window.PocketiaMissions.parseReward("Ampulheta de Pacote x12, Emblema Articuno, Zapdos e Moltres, Tíquete de Emblema (Luz Triunfante) x1");
assert.deepEqual(JSON.parse(JSON.stringify(items.map((item) => [item.type, item.nome, item.quantidade]))),[["ampulheta-pacote", "", 12], ["emblema", "Articuno, Zapdos e Moltres", 0], ["tiquete-emblema", "Luz Triunfante", 1]]);

// Ordem: colecao mais nova primeiro, tematicas antes de secretas, empate mantem a ordem do arquivo.
const sorted = context.window.PocketiaMissions.sortMissions(normalizeMissions([
  { id: "a1-s", expansao: "A1", tipo: "secreta" },
  { id: "c1-s", expansao: "C1", tipo: "secreta" },
  { id: "a1-t", expansao: "A1", tipo: "tematica" },
  { id: "c1-t1", expansao: "C1", tipo: "tematica" },
  { id: "b4a-t", expansao: "B4a", tipo: "tematica" },
  { id: "c1-t2", expansao: "C1", tipo: "tematica" }
]), ["A1", "B4A", "C1"]);
assert.deepEqual(sorted.map((m) => m.id), ["c1-t1", "c1-t2", "c1-s", "b4a-t", "a1-t", "a1-s"]);

// Copias: grupos que contam repetidas somam as copias; os demais contam cartas distintas.
const { orderMissions } = context.window.PocketiaMissions;
const copyMissions = normalizeMissions([
  { id: "salandit", expansao: "C1", nome: "Colete 3 Salandit", requisitos: [{ quantidade: 3, cartas: ["c1-010"], permiteRepetidas: true }] },
  { id: "dragoes", expansao: "B4", nome: "Dragões", requisitos: [{ quantidade: 5, cartas: ["b4-001", "b4-002"], permiteRepetidas: true }] },
  { id: "distintas", expansao: "A1", nome: "Duas distintas", requisitos: [{ quantidade: 2, cartas: ["a1-001", "a1-002", "a1-003"] }] }
]);
assert.equal(copyMissions[0].requisitos[0].quantidade, 3);
assert.equal(missionProgress(copyMissions[0], { "c1-010": 2 }).feitos, 2);
assert.equal(missionProgress(copyMissions[0], { "c1-010": 3 }).completa, true);
assert.equal(missionProgress(copyMissions[1], { "b4-001": 4, "b4-002": 3 }).feitos, 5);
// Sem repetidas, 3 copias da mesma carta ainda contam 1.
assert.equal(missionProgress(copyMissions[2], { "a1-001": 3 }).feitos, 1);
// Colecao em lista (formato antigo) continua aceita.
assert.equal(missionProgress(copyMissions[2], ["a1-001", "a1-002"]).completa, true);

// Ordenacao: progresso maior/menor (sem lista vai ao fim), nome, e colecao mais antiga.
const progressOwned = { "c1-010": 3, "b4-001": 1 };
const idsOf = (list) => Array.from(list, (m) => m.id);
const withEmpty = [...copyMissions, ...normalizeMissions([{ id: "vazia", expansao: "A1", nome: "Abrir pacotes" }])];
assert.deepEqual(idsOf(orderMissions(withEmpty, "maior-progresso", progressOwned, [])), ["salandit", "dragoes", "distintas", "vazia"]);
assert.deepEqual(idsOf(orderMissions(withEmpty, "menor-progresso", progressOwned, [])), ["distintas", "dragoes", "salandit", "vazia"]);
assert.deepEqual(idsOf(orderMissions(withEmpty, "nome", {}, [])), ["vazia", "salandit", "dragoes", "distintas"]);
assert.deepEqual(idsOf(orderMissions(copyMissions, "antigas", {}, ["A1", "B4", "C1"])), ["distintas", "dragoes", "salandit"]);

// Dados reais: toda carta exigida existe no catalogo.
const catalogIds = new Set(JSON.parse(fs.readFileSync("data/consolidated/cards-adapted.json", "utf8")).map((card) => String(card.id)));
const realMissions = normalizeMissions(JSON.parse(fs.readFileSync("data/missions.json", "utf8")));
const ids = new Set();
for (const mission of realMissions) {
  for (const src of Object.values(mission.recompensaImagens).flat()) assert.ok(fs.existsSync(src.replace(/^\.\//, "")), `${mission.id}: imagem de recompensa ausente: ${src}`);
  for (const item of context.window.PocketiaMissions.parseReward(mission.recompensa)) assert.ok(item.type, `${mission.id}: recompensa sem tipo: ${item.texto}`);
  assert.ok(!ids.has(mission.id), `id de missao repetido: ${mission.id}`);
  ids.add(mission.id);
  for (const req of mission.requisitos) {
    for (const cardId of req.cartas) assert.ok(catalogIds.has(cardId), `${mission.id}: carta ${cardId} fora do catalogo`);
  }
}

console.log(`Missões: progresso, filtros e dados validados com sucesso (${realMissions.length} missões).`);

// Cardex: a lista de cartas tem exatamente o numero do titulo e so raridades ◆ a ◆◆◆◆.
const diamond = new Set(["Comum", "Incomum", "Rara", "Duplamente Raro"]);
const catalogById = new Map(JSON.parse(fs.readFileSync("data/consolidated/cards-adapted.json", "utf8")).map((card) => [String(card.id), card]));
const cardex = realMissions.filter((mission) => /Cardex/.test(mission.nome));
assert.ok(cardex.length >= 14, "missoes de Cardex sem lista de cartas");
for (const mission of cardex) {
  const wanted = Number(mission.nome.match(/(\d+)/)[1]);
  const [req] = mission.requisitos;
  assert.equal(req.cartas.length, wanted, `${mission.id}: ${req.cartas.length} cartas`);
  assert.equal(req.quantidade, wanted);
  assert.ok(req.cartas.every((id) => diamond.has(catalogById.get(id).raridade)), `${mission.id}: carta fora de ◆ a ◆◆◆◆`);
}
console.log(`Missões: copias, ordenacao e ${cardex.length} Cardex validados com sucesso.`);

// Busca com palavras incompletas, em qualquer ordem e sem acento.
const searchable = normalizeMissions([
  { id: "colecao-ex", nome: "Coleção ex", requisitos: [] },
  { id: "dia-noite", nome: "Evoluções do Dia e da Noite", requisitos: [] },
  { id: "exeggcute", nome: "Ovos de Exeggcute", requisitos: [] }
]);
assert.deepEqual(Array.from(filterMissions(searchable, { query: "cole ex" }, {}), (m) => m.id), ["colecao-ex"]);
assert.deepEqual(Array.from(filterMissions(searchable, { query: "noite evolu" }, {}), (m) => m.id), ["dia-noite"]);
assert.deepEqual(Array.from(filterMissions(searchable, { query: "ex" }, {}), (m) => m.id), ["colecao-ex", "exeggcute"]);
// Nome bate primeiro: "ovos" so na descricao de outra missao fica depois.
const ranked = normalizeMissions([{ id: "desc", nome: "Outra", descricao: "Colete: ovos", requisitos: [] }, { id: "nome", nome: "Ovos raros", requisitos: [] }]);
assert.deepEqual(Array.from(filterMissions(ranked, { query: "ovos" }, {}), (m) => m.id), ["nome", "desc"]);
// Com ordenacao escolhida (nameFirst false), a ordem recebida e mantida.
assert.deepEqual(Array.from(filterMissions(ranked, { query: "ovos", nameFirst: false }, {}), (m) => m.id), ["desc", "nome"]);
assert.deepEqual(Array.from(filterMissions(searchable, { query: "colecao" }, {}), (m) => m.id), ["colecao-ex"]);
console.log("Missões: busca por palavras incompletas validada com sucesso.");
