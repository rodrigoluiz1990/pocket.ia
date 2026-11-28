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
assert.deepEqual(filterMissions(missions, { tipo: "secreta" }, owned).map((m) => m.id), ["a1-secreta"]);
assert.deepEqual(filterMissions(missions, { status: "completa" }, owned).map((m) => m.id), ["a1-secreta"]);
assert.deepEqual(filterMissions(missions, { status: "nao-iniciada" }, owned).map((m) => m.id), ["a1-kanto", "a2-sem-dados"]);
assert.deepEqual(filterMissions(missions, { expansao: "a2" }, owned).map((m) => m.id), ["a2-sem-dados"]);
assert.deepEqual(filterMissions(missions, { query: "charmánder" }, owned, cardsById).map((m) => m.id), ["a1-kanto"]);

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
assert.deepEqual(filterMissions(rewarded, { recompensa: "emblema" }, []).map((m) => m.id), ["r2"]);
assert.deepEqual(filterMissions(rewarded, { raridade: "Super Raro" }, [], rarityCards).map((m) => m.id), ["r2"]);
assert.deepEqual(filterMissions(rewarded, { raridade: "Comum", recompensa: "ampulheta-misteriosa" }, [], rarityCards).map((m) => m.id), ["r1"]);
assert.deepEqual(filterMissions(rewarded, { raridade: ["Comum", "Super Raro"] }, [], rarityCards).map((m) => m.id), ["r1", "r2"]);
assert.deepEqual(filterMissions(rewarded, { recompensa: ["emblema", "capa"] }, []).map((m) => m.id), ["r2", "r3"]);
assert.deepEqual(filterMissions(rewarded, { raridade: ["Metalizada"] }, [], new Map([["a1-001", { raridade: "Comum", metalizada: true }]])).map((m) => m.id), ["r1"]);
assert.deepEqual(filterMissions(missions, { status: ["completa", "andamento"] }, ["a1-001", "a1-129", "a1-130"]).map((m) => m.id), ["a1-kanto", "a1-secreta"]);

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
