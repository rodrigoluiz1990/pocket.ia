const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const read = (path) => JSON.parse(fs.readFileSync(path, "utf8").replace(/^﻿/, ""));
const cards = read("data/consolidated/cards-adapted.json");
const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync("deck-generator.js", "utf8"), context);
const generator = context.window.PocketiaDeckGenerator;
const deckContext = {
  metaDecks: read("data/meta-decks.json"),
  evolutionFamilies: read("data/evolutions.json").families,
  suggestionRules: read("data/suggestion-rules.json").rules
};

const byId = new Map(cards.map((card) => [card.id, card]));
const norm = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
const evoKey = (name) => norm(String(name).replace(/^Mega\s+/i, "").replace(/\s+ex$/i, ""));
const familyOf = new Map();
for (const family of deckContext.evolutionFamilies) {
  for (const name of [...family.pokemon, ...(family.fossils || [])]) familyOf.set(evoKey(name), family.id);
}
const stageOf = (card) => (card.estagio === "2" ? 2 : card.estagio === "1" ? 1 : 0);
const typesOf = (card) => (card.tipos?.length ? card.tipos : [card.tipo]).map(norm);

// Pre-evolucao: ha outra carta da mesma familia com estagio maior no deck.
function isPreEvolution(card, deckCards) {
  const family = familyOf.get(evoKey(card.nome));
  return Boolean(family) && deckCards.some((other) => other !== card && familyOf.get(evoKey(other.nome)) === family && stageOf(other) > stageOf(card));
}

// O vm cria arrays de outro contexto; o JSON os converte para comparar com deepStrictEqual.
const run = (options) => JSON.parse(JSON.stringify(generator.generateDeck(cards, options, deckContext)));

function generate(label, options) {
  const result = run(options);
  const deckCards = result.ids.map((id) => byId.get(id));
  assert.ok(deckCards.every(Boolean), `${label}: todas as cartas devem existir no catalogo`);
  assert.ok(result.ids.length <= 20, `${label}: no maximo 20 cartas`);
  assert.ok(deckCards.every((card) => card.deckBuilderNr > 0), `${label}: toda carta precisa gerar QR Code`);
  const byName = {};
  deckCards.forEach((card) => { byName[card.nome] = (byName[card.nome] || 0) + 1; });
  assert.deepEqual(Object.entries(byName).filter(([, count]) => count > 2), [], `${label}: no maximo 2 copias por nome`);
  assert.ok(result.energies.length <= 3, `${label}: no maximo 3 energias`);
  assert.equal(
    result.cards.reduce((sum, item) => sum + item.count, 0),
    result.ids.length,
    `${label}: a lista explicada deve bater com o deck`
  );
  assert.ok(result.cards.every((item) => item.reason), `${label}: toda carta precisa de um motivo`);
  return { result, deckCards };
}

const pokemonOf = (deckCards) => deckCards.filter((card) => card.categoria === "Pokemon");

// Tipos respeitados (pre-evolucoes podem ser de outro tipo).
for (const types of [["Agua"], ["Fogo", "Luta"], ["Escuridao"], ["Planta"]]) {
  const label = `tipos ${types.join("+")}`;
  const { result, deckCards } = generate(label, { types });
  assert.equal(result.ids.length, 20, `${label}: deve completar 20 cartas`);
  const wanted = types.map(norm);
  const offType = pokemonOf(deckCards).filter((card) => !typesOf(card).some((type) => wanted.includes(type)) && !isPreEvolution(card, deckCards));
  assert.deepEqual(offType.map((card) => card.nome), [], `${label}: Pokemon fora dos tipos escolhidos`);
  if (types.length > 1) {
    for (const type of wanted) {
      assert.ok(pokemonOf(deckCards).some((card) => typesOf(card).includes(type)), `${label}: deve ter Pokemon do tipo ${type}`);
    }
  }
}

// Formato unico: so atacantes daquele formato.
for (const format of ["noex", "ex"]) {
  const { deckCards } = generate(`formato ${format}`, { types: ["Fogo"], formats: [format] });
  const offFormat = pokemonOf(deckCards).filter((card) => card.formato !== format && !isPreEvolution(card, deckCards));
  assert.deepEqual(offFormat.map((card) => card.nome), [], `formato ${format}: atacantes de outro formato`);
}

// Pedido de expansao: N cartas da expansao escolhida, contadas pela impressao usada no deck.
const setOf = (card) => (String(card.expansao).match(/\(([^()]+)\)\s*$/) || [])[1];
for (const [options, code, min] of [
  [{ types: ["Agua"] }, "C1", 12],
  [{ types: ["Fogo"], formats: ["ex"] }, "A1", 15],
  [{ mainPokemon: "Pikachu", trainers: { apoiador: "sim" } }, "B4A", 6]
]) {
  const label = `expansao ${code} x${min}`;
  const { result, deckCards } = generate(label, { ...options, expansion: { code, name: code, min } });
  const fromSet = deckCards.filter((card) => setOf(card) === code).length;
  assert.ok(fromSet >= min, `${label}: tem ${fromSet} cartas da expansao`);
  assert.equal(result.expansionCount, fromSet, `${label}: contagem informada deve bater`);
  assert.equal(result.ids.length, 20, `${label}: deve completar 20 cartas`);
}
{
  const { result } = generate("expansao impossivel", { types: ["Metal"], formats: ["mega"], expansion: { code: "A1", name: "A1", min: 20 } });
  assert.ok(result.warnings.some((warning) => warning.includes("A1")), "pedido impossivel deve gerar aviso");
}

// Categorias de treinador: "nao" exclui, "sim" garante.
{
  const { deckCards } = generate("sem apoiador nem estadio", { types: ["Psiquico"], trainers: { apoiador: "nao", estadio: "nao" } });
  assert.ok(!deckCards.some((card) => ["apoiador", "estadio"].includes(card.subtipo)), "categorias marcadas como nao nao podem aparecer");
}
{
  const { deckCards } = generate("ferramenta e estadio sim", { types: ["Agua"], trainers: { ferramenta: "sim", estadio: "sim" } });
  assert.ok(deckCards.some((card) => card.subtipo === "ferramenta"), "ferramenta pedida deve aparecer");
  assert.ok(deckCards.some((card) => card.subtipo === "estadio"), "estadio pedido deve aparecer");
}

// Pokemon principal com a linha evolutiva e cartas obrigatorias.
{
  const { deckCards } = generate("principal Greninja", { mainPokemon: "Greninja" });
  const names = deckCards.map((card) => card.nome);
  ["Froakie", "Frogadier", "Greninja"].forEach((name) => assert.ok(names.includes(name), `linha do Greninja deve ter ${name}`));
}
{
  const { deckCards } = generate("carta obrigatoria", { types: ["Metal"], requiredCardIds: ["a1-226"] });
  assert.ok(deckCards.some((card) => card.id === "a1-226"), "a carta obrigatoria deve entrar mesmo com o deck meta cheio");
}
{
  const { deckCards } = generate("principal sem tipo", { mainPokemon: "Pikachu" });
  const types = new Set(pokemonOf(deckCards).filter((card) => !isPreEvolution(card, deckCards)).flatMap(typesOf));
  types.delete("incolor");
  assert.deepEqual([...types], ["raio"], "sem tipo escolhido, o deck segue o tipo do Pokemon principal");
}

// Sem escolhas, energias coerentes: no maximo 2.
{
  const { result } = generate("sem escolhas", {});
  assert.ok(result.energies.length <= 2, "sem tipo escolhido, o deck usa no maximo 2 energias");
}

// Mesma semente, mesmo deck; outra semente pode variar.
{
  const a = run({ types: ["Escuridao"], seed: 3 });
  const b = run({ types: ["Escuridao"], seed: 3 });
  assert.deepEqual(a.ids, b.ids, "a mesma semente deve gerar o mesmo deck");
  const variations = new Set([0, 1, 2].map((seed) => run({ types: ["Escuridao"], seed }).ids.join(",")));
  assert.ok(variations.size > 1, "outras sementes devem gerar variacoes");
}

console.log("Gerador de deck: tipos, formatos, treinadores, cartas obrigatorias, expansao e variacoes validados com sucesso.");
