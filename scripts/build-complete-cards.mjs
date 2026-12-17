import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const EXPANSIONS_PATH = resolve(process.cwd(), "data", "expansions.json");
const POKEMONGOHUB_INDEX_PATH = resolve(process.cwd(), "data", "raw", "pokemongohub", "index.json");
const FLIBUSTIER_DIR = resolve(process.cwd(), "data", "raw", "flibustier");
const OUT_ROOT = resolve(process.cwd(), "data", "complete");
const CARD_CORRECTIONS_PATH = resolve(process.cwd(), "data", "card-corrections.json");
const EVOLUTIONS_PATH = resolve(process.cwd(), "data", "evolutions.json");

const categoryMap = {
  pokemon: "Pokemon",
  trainer: "Treinador",
  energy: "Energia"
};

const tipoMap = {
  grass: "Planta",
  fire: "Fogo",
  water: "Agua",
  lightning: "Raio",
  electric: "Raio",
  psychic: "Psiquico",
  fighting: "Luta",
  darkness: "Escuridao",
  metal: "Metal",
  dragon: "Dragao",
  colorless: "Incolor"
};

const stageMap = {
  basic: "Basico",
  stage1: "Estagio 1",
  stage2: "Estagio 2",
  baby: "Baby",
  mega: "Mega",
  ex: "Ex"
};

const babyPokemonNames = new Set([
  "pichu", "cleffa", "igglybuff", "togepi", "tyrogue", "smoochum", "elekid", "magby",
  "azurill", "wynaut", "budew", "chingling", "bonsly", "mime jr.", "happiny", "munchlax",
  "riolu", "mantyke", "toxel"
]);

const rarityLabelPt = {
  C: "Comum",
  U: "Incomum",
  R: "Rara",
  RR: "Duplamente Raro",
  AR: "Ilustração Rara",
  SAR: "Arte Especial Raro",
  SR: "Super Raro",
  IM: "Raro Imersivo",
  S: "Raro Brilhante",
  SSR: "Duplo Brilhante Raro",
  UR: "Coroa Rara",
  // Versoes especiais coloridas (Mew do Special Pack: First Partners).
  AN: "Especial"
};

function normalizeKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function parseCardNumber(numero) {
  const match = String(numero || "").match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function safeNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function inferFormat(name, stage) {
  const nameKey = normalizeKey(name);
  const stageKey = normalizeKey(stage);
  if (stageKey.includes("mega") || /\bmega\b/.test(nameKey)) return "mega";
  if (stageKey === "ex" || stageKey.includes(" ex") || nameKey.endsWith(" ex") || nameKey.includes("-ex")) return "ex";
  return "noex";
}

function buildFilterTags(stage, formato, existingTags = []) {
  const tags = new Set(
    (Array.isArray(existingTags) ? existingTags : [])
      .map(normalizeKey)
      .filter(Boolean)
  );
  const rawStageKey = normalizeKey(stage);
  const stageKey = rawStageKey.includes("estagio 2") || rawStageKey.includes("stage 2")
    ? "2"
    : rawStageKey.includes("estagio 1") || rawStageKey.includes("stage 1")
      ? "1"
      : rawStageKey.includes("basico") || rawStageKey.includes("basic")
        ? "basic"
        : rawStageKey;
  if (stageKey) tags.add(stageKey);
  if (stageKey === "baby") tags.add("basic");
  if (formato === "mega" || formato === "ex") tags.add(formato);
  return [...tags];
}

function deckBuilderNrFromImage(image) {
  const match = String(image || "").match(/^(cPK|cTR)_[0-9]+_([0-9]+)_/);
  if (!match) return 0;
  const baseNr = Number(match[2]) / 10;
  if (!Number.isSafeInteger(baseNr) || baseNr <= 0) return 0;
  return match[1] === "cTR" ? baseNr + 1_000_000 : baseNr;
}

// Nos pacotes Deluxe cada carta ◊/◊◊/◊◊◊ sai duas vezes com a mesma arte e raridade:
// a segunda impressao (variante de imagem maior) e a versao metalizada.
// Fora dos Deluxe, repeticoes da mesma carta sao artes alternativas, nao metalizadas.
function findFoilKeys(minArray, deluxeCodes) {
  const groups = new Map();
  for (const card of minArray) {
    const code = String(card.set || "").toUpperCase();
    if (!deluxeCodes.has(code)) continue;
    const match = String(card.image || "").match(/^(c\w+?)_\d+_(\d+)_(\d+)_/);
    if (!match) continue;
    const groupKey = `${code}|${match[1]}${match[2]}|${card.rarity}`;
    const list = groups.get(groupKey) || [];
    list.push({ key: `${code}#${Number(card.number)}`, variant: Number(match[3]), number: Number(card.number) });
    groups.set(groupKey, list);
  }
  const foilKeys = new Set();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.variant - b.variant || a.number - b.number);
    list.slice(1).forEach((entry) => foilKeys.add(entry.key));
  }
  return foilKeys;
}

function normalizeStage(stage) {
  const key = normalizeKey(stage);
  return stageMap[key] || String(stage || "").trim();
}

function normalizeTrainerSubtype(value) {
  const key = normalizeKey(value);
  if (/ferramenta|pokemon tool|tool/.test(key)) return "ferramenta";
  if (/apoiador|supporter/.test(key)) return "apoiador";
  if (/estadio|stadium/.test(key)) return "estadio";
  if (/fossil/.test(key)) return "fossil";
  if (/item/.test(key)) return "item";
  return "";
}

function isBabyCard(card) {
  if (!babyPokemonNames.has(normalizeKey(card?.nome))) return false;
  const attacks = Array.isArray(card?.ataque) ? card.ataque : [];
  return attacks.length > 0 && attacks.every((attack) => {
    const costs = Array.isArray(attack?.custoataque) ? attack.custoataque : [];
    return costs.length > 0 && costs.every((cost) => normalizeKey(cost) === "empty");
  });
}

function isFossilCard(card) {
  const key = normalizeKey(`${card?.nome || ""} ${card?.sourceId || ""}`);
  return key.includes("fossil") || key.includes("ambar velho") || key.includes("old amber");
}

function mapWeakness(value) {
  const key = normalizeKey(String(value || "").replace(/\+\d+/g, ""));
  return tipoMap[key] || "";
}

function mapWeaknessFromRaw(value) {
  const key = normalizeKey(String(value || "").replace(/\+\d+/g, ""));
  return tipoMap[key] || String(value || "").trim();
}

function mapEnergyType(value) {
  return tipoMap[normalizeKey(value)] || String(value || "").trim();
}

function buildStableId(code, number) {
  return `${String(code).toLowerCase()}-${String(number).padStart(3, "0")}`;
}

function buildImageLocal(code, number) {
  const normalizedCode = String(code || "").trim().toUpperCase();
  const paddedNumber = String(number).padStart(3, "0");
  if (normalizedCode === "PROMO-A") {
    return `./assets/cards/cartas_pa/pa-${paddedNumber}.jpg`;
  }
  if (normalizedCode === "PROMO-B") {
    return `./assets/cards/cartas_pb/pb-${paddedNumber}.jpg`;
  }
  if (normalizedCode === "PROMO-C") {
    return `./assets/cards/cartas_pc/pc-${paddedNumber}.jpg`;
  }

  return `./assets/cards/cartas_${normalizedCode.toLowerCase()}/${buildStableId(code, number)}.jpg`;
}

function buildPackLabel(code, rawPack, packs) {
  const normalizedCode = String(code || "").trim().toUpperCase();
  if (/^PROMO-[A-Z]$/.test(normalizedCode)) {
    return normalizedCode;
  }

  return packs.join(" / ") || String(rawPack || "").trim();
}

async function readJson(path) {
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw.replace(/^\uFEFF/, ""));
}

async function run() {
  const [expansionsPayload, rawIndexPayload, cardsMin, cardsExtra, setsPayload, correctionsPayload, evolutionsPayload] = await Promise.all([
    readJson(EXPANSIONS_PATH),
    readJson(POKEMONGOHUB_INDEX_PATH),
    readJson(resolve(FLIBUSTIER_DIR, "cards.min.json")),
    readJson(resolve(FLIBUSTIER_DIR, "cards.extra.json")),
    readJson(resolve(FLIBUSTIER_DIR, "sets.json")),
    readJson(CARD_CORRECTIONS_PATH),
    readJson(EVOLUTIONS_PATH)
  ]);

  const expansions = Array.isArray(expansionsPayload) ? expansionsPayload : expansionsPayload.expansions || [];
  const rawFiles = Array.isArray(rawIndexPayload) ? rawIndexPayload : rawIndexPayload.files || [];
  const minArray = Array.isArray(cardsMin) ? cardsMin : [];
  const extraArray = Array.isArray(cardsExtra) ? cardsExtra : [];
  const setEntries = Object.values(setsPayload || {}).flat().filter(Boolean);
  const attackDamageCorrections = correctionsPayload?.attackDamage || {};
  const stageCorrections = correctionsPayload?.stage || {};
  const trainerSubtypeCorrections = correctionsPayload?.trainerSubtype || {};
  const flibustierNumberCorrections = correctionsPayload?.flibustierNumber || {};
  const evolutionStages = evolutionsPayload?.cardStages || {};

  const expansionByCode = new Map(
    expansions.map((entry) => [String(entry.code || "").toUpperCase(), String(entry.name || "").trim()])
  );
  const minMap = new Map(
    minArray.map((card) => [`${String(card.set || "").toUpperCase()}#${Number(card.number)}`, card])
  );
  const extraMap = new Map(
    extraArray.map((card) => [`${String(card.set || "").toUpperCase()}#${Number(card.number)}`, card])
  );
  const setMetaByCode = new Map(setEntries.map((entry) => [String(entry.code || "").toUpperCase(), entry]));
  const deluxeCodes = new Set(
    [...new Set([...expansionByCode.keys(), ...setMetaByCode.keys()])].filter((code) =>
      /deluxe/i.test(`${expansionByCode.get(code) || ""} ${setMetaByCode.get(code)?.name?.en || ""}`)
    )
  );
  const foilKeys = findFoilKeys(minArray, deluxeCodes);

  const outIndex = [];
  const allCards = [];

  for (const entry of rawFiles) {
    const code = String(entry.code || "").toUpperCase();
    const series = String(entry.series || "").trim();
    const rawPath = resolve(process.cwd(), String(entry.path || "").replace(/^\.\//, ""));
    const rawCards = await readJson(rawPath);
    if (!Array.isArray(rawCards)) continue;

    const expansionName =
      expansionByCode.get(code) ||
      String(setMetaByCode.get(code)?.name?.pt || setMetaByCode.get(code)?.name?.en || code).trim();
    const setMeta = setMetaByCode.get(code);

    let mergedCards = rawCards
      .map((rawCard) => {
        const number = parseCardNumber(rawCard.numero);
        const key = number == null ? "" : `${code}#${number}`;
        // Algumas cartas tem numeracao diferente na Limitless e no flibustier (ex.: Mew especiais da SP1).
        const flibustierNumber = flibustierNumberCorrections[key];
        const flibustierKey = flibustierNumber == null ? key : `${code}#${flibustierNumber}`;
        const min = minMap.get(flibustierKey);
        const extra = extraMap.get(flibustierKey);
        const packs = Array.isArray(min?.packs) ? min.packs : Array.isArray(setMeta?.packs) ? setMeta.packs : [];
        const damageCorrection = attackDamageCorrections[key] || [];
        const ataqueLista = Array.isArray(rawCard.ataque)
          ? rawCard.ataque.map((atk, index) => ({
              nomeataque: String(atk?.nomeataque || "").trim(),
              dano: String(damageCorrection[index] ?? atk?.dano ?? "").trim(),
              custoataque: Array.isArray(atk?.custoataque) ? atk.custoataque.map(mapEnergyType) : [],
              efeito: String(atk?.efeito || "").trim()
            }))
          : [];

        const tipo =
          mapEnergyType(extra?.element) ||
          mapEnergyType(rawCard.elemento) ||
          "";
        // Cartas de dois tipos: o tipo principal fica em `tipo` e tambem em primeiro na lista.
        const rawTipos = Array.isArray(rawCard.elementos) ? rawCard.elementos.map(mapEnergyType).filter(Boolean) : [];
        const tipos = [...new Set([tipo, ...rawTipos.slice(1)].filter(Boolean))];

        const categoria =
          categoryMap[normalizeKey(extra?.type)] ||
          (String(rawCard.tipo || "").trim() === "Pokemon" ? "Pokemon" : String(rawCard.tipo || "").trim());

        const trainerSubtype = categoria === "Treinador"
          ? isFossilCard(rawCard)
            ? "fossil"
            : normalizeTrainerSubtype(trainerSubtypeCorrections[key])
              || normalizeTrainerSubtype(extra?.type)
              || normalizeTrainerSubtype(rawCard.subtipo)
          : "";
        const stage = trainerSubtype
          || normalizeStage(stageCorrections[key])
          || (isBabyCard(rawCard) ? "Baby" : "")
          || normalizeStage(evolutionStages[key])
          || normalizeStage(extra?.stage)
          || String(rawCard.estagio || "").trim();
        const nome = String(rawCard.nome || min?.name || "").trim();
        const rarityCode = String(min?.rarity || extra?.rarity || "").trim().toUpperCase();
        const formato = inferFormat(nome, stage);
        const tags = buildFilterTags(stage, formato, rawCard.tags);

        return {
          id: buildStableId(code, number ?? 0),
          sourceId: String(rawCard.id || "").trim(),
          categoria,
          nome,
          estagio: stage,
          subtipo: trainerSubtype,
          evolucao: String(rawCard.evolucao || "").trim(),
          tipo,
          tipos,
          hp: safeNumber(rawCard.hp, safeNumber(extra?.health, 0)),
          ataque: ataqueLista,
          fraqueza: mapWeaknessFromRaw(rawCard.fraqueza) || mapWeakness(extra?.weakness),
          recuo: safeNumber(rawCard.recuo, safeNumber(extra?.retreatCost, 0)),
          raridade: rarityLabelPt[rarityCode] || String(rawCard.raridade || "").trim(),
          metalizada: foilKeys.has(key),
          habilidade: Boolean(rawCard.temHabilidade),
          promo: /^PROMO-/i.test(code) || normalizeKey(rawCard.raridade) === "promo",
          formato,
          mega: formato === "mega",
          tags,
          expansao: `${expansionName} (${code})`,
          numero: String(rawCard.numero || "").trim(),
          pacote: buildPackLabel(code, rawCard.pacote, packs),
          imageLocal: buildImageLocal(code, number ?? 0),
          imageUrl: String(rawCard.imageUrl || "").trim(),
          sourceUrl: String(rawCard.sourceUrl || "").trim(),
          custoDeck: safeNumber(rawCard.custoDeck, 0),
          deckBuilderNr: deckBuilderNrFromImage(min?.image || extra?.image),
          releaseDate: String(setMeta?.releaseDate || "").trim(),
          sourceMeta: {
            setCode: code,
            series,
            matchKey: key,
            flibustierMin: Boolean(min),
            flibustierExtra: Boolean(extra),
            pokemongohub: true
          }
        };
      })
      .sort((a, b) => {
        const aNumber = parseCardNumber(a.numero) ?? Number.MAX_SAFE_INTEGER;
        const bNumber = parseCardNumber(b.numero) ?? Number.MAX_SAFE_INTEGER;
        if (aNumber !== bNumber) return aNumber - bNumber;
        return String(a.nome).localeCompare(String(b.nome), "pt-BR");
      });

    // Variantes de arte compartilham o mesmo deckBuilderNr da carta-base.
    // Propaga correcoes de estagio para evitar manter as variantes como Basico.
    const correctedStageByDeckBuilder = new Map(
      mergedCards
        .filter((card) => stageCorrections[card.sourceMeta.matchKey] && card.deckBuilderNr > 0)
        .map((card) => [card.deckBuilderNr, card.estagio])
    );
    mergedCards = mergedCards.map((card) => {
      const correctedStage = correctedStageByDeckBuilder.get(card.deckBuilderNr);
      if (!correctedStage || correctedStage === card.estagio) return card;
      return {
        ...card,
        estagio: correctedStage,
        tags: buildFilterTags(correctedStage, card.formato, [])
      };
    });

    const outDir = resolve(OUT_ROOT, series);
    const outPath = resolve(outDir, `${String(code).toLowerCase()}.json`);
    await mkdir(outDir, { recursive: true });
    await writeFile(outPath, `${JSON.stringify(mergedCards, null, 2)}\n`, "utf8");

    outIndex.push({
      code,
      expansion: expansionName,
      series,
      path: `./data/complete/${series}/${String(code).toLowerCase()}.json`,
      count: mergedCards.length
    });
    allCards.push(...mergedCards);
  }

  outIndex.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  await mkdir(resolve(OUT_ROOT, "all"), { recursive: true });
  await writeFile(resolve(OUT_ROOT, "index.json"), `${JSON.stringify({ files: outIndex }, null, 2)}\n`, "utf8");
  await writeFile(resolve(OUT_ROOT, "all", "cards-complete.json"), `${JSON.stringify(allCards, null, 2)}\n`, "utf8");

  console.log(`Arquivos completos por set: ${outIndex.length}`);
  console.log(`Cartas completas: ${allCards.length}`);
  console.log(`Saida: ${OUT_ROOT}`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
