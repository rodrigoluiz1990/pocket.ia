(function registerDeckGenerator() {
  const DECK_SIZE = 20;
  const MAX_COPIES = 2;
  const TARGET_POKEMON = 9;
  const MAX_POKEMON = 12;
  const MIN_BASICS = 4;
  const TRAINER_LIMITS = { apoiador: 5, item: 7, ferramenta: 2, estadio: 2 };
  const ENERGY_CODE_BY_TYPE = { planta: 1, fogo: 2, agua: 3, raio: 4, psiquico: 5, luta: 6, escuridao: 7, metal: 8 };
  const RARITY_RANK = ["comum", "incomum", "rara", "duplamenteraro", "ilustracaorara", "rarobrilhante", "superraro"];

  function normalizeKey(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, "")
      .toLowerCase()
      .trim();
  }

  // Mesmo criterio das sugestoes: "Mega Charizard Y ex" pertence a familia pelo nome "Charizard Y".
  function evolutionNameKey(value) {
    return normalizeKey(String(value || "").replace(/^Mega\s+/i, "").replace(/\s+ex$/i, ""));
  }

  // Gerador deterministico: a mesma semente sempre produz o mesmo deck.
  function createRandom(seed) {
    let state = (Number(seed) || 0) >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function cardTypes(card) {
    const list = Array.isArray(card?.tipos) && card.tipos.length ? card.tipos : [card?.tipo];
    return list.map(normalizeKey).filter(Boolean);
  }

  function cardAttacks(card) {
    return Array.isArray(card?.ataqueLista) ? card.ataqueLista : Array.isArray(card?.ataque) ? card.ataque : [];
  }

  function attackDamage(attack) {
    const values = String(attack?.dano || "").match(/\d+/g);
    return values?.length ? Math.max(...values.map(Number)) : 0;
  }

  function stageIndex(card) {
    const stage = normalizeKey(card?.estagio);
    if (stage === "2") return 2;
    if (stage === "1") return 1;
    return 0;
  }

  function trainerCategory(card) {
    const sub = normalizeKey(card?.subtipo || card?.estagio);
    return sub === "fossil" ? "item" : sub;
  }

  // "Ambição da Equipe Rocket (B4A)" -> "b4a"; mesmo formato do codigo escolhido no formulario.
  function expansionKey(value) {
    const text = String(value || "");
    const match = text.match(/\(([^()]+)\)\s*$/);
    return normalizeKey(match ? match[1] : text);
  }

  function rarityRank(card) {
    const index = RARITY_RANK.indexOf(normalizeKey(card?.raridade));
    return (index === -1 ? RARITY_RANK.length : index) + (card?.metalizada ? 0.5 : 0);
  }

  // Uma entrada por carta do jogo (deckBuilderNr): reimpressoes viram uma so, com a impressao mais comum.
  function buildCatalog(cards, metaDecks, evolutionFamilies) {
    const byNr = new Map();
    const byId = new Map();
    // Impressao mais comum de cada carta em cada expansao (para pedidos do tipo "N cartas da expansao X").
    const printsByNr = new Map();
    const preferPrint = (card, current) => !current || rarityRank(card) < rarityRank(current)
      || (rarityRank(card) === rarityRank(current) && String(card.id) < String(current.id));
    for (const card of cards) {
      byId.set(String(card.id), card);
      const nr = Number(card.deckBuilderNr) || 0;
      if (nr <= 0) continue;
      const prints = printsByNr.get(nr) || new Map();
      const setKey = expansionKey(card.expansao);
      if (preferPrint(card, prints.get(setKey))) prints.set(setKey, card);
      printsByNr.set(nr, prints);
      const current = byNr.get(nr);
      if (preferPrint(card, current)) byNr.set(nr, card);
    }

    const entries = new Map();
    for (const [nr, card] of byNr) {
      const isPokemon = normalizeKey(card.categoria) === "pokemon";
      const attacks = cardAttacks(card);
      const best = attacks.reduce((acc, attack) => {
        const cost = Array.isArray(attack?.custoataque) ? attack.custoataque.filter((c) => normalizeKey(c) !== "empty").length : 0;
        const damage = attackDamage(attack);
        const ratio = damage / Math.max(1, cost);
        return ratio > acc.ratio ? { ratio, damage } : acc;
      }, { ratio: 0, damage: 0 });
      const energyNeeds = new Set();
      for (const attack of attacks) {
        for (const cost of Array.isArray(attack?.custoataque) ? attack.custoataque : []) {
          const code = ENERGY_CODE_BY_TYPE[normalizeKey(cost)];
          if (code) energyNeeds.add(code);
        }
      }
      entries.set(nr, {
        nr,
        card,
        id: String(card.id),
        name: String(card.nome || ""),
        nameKey: normalizeKey(card.nome),
        evoKey: evolutionNameKey(card.nome),
        isPokemon,
        isTrainer: !isPokemon,
        category: isPokemon ? "pokemon" : trainerCategory(card),
        isFossil: normalizeKey(card.subtipo) === "fossil",
        stage: isPokemon ? stageIndex(card) : 0,
        types: cardTypes(card),
        format: normalizeKey(card.formato) || "noex",
        energyNeeds,
        bestRatio: best.ratio,
        bestDamage: best.damage,
        hp: Number(card.hp) || 0,
        prints: printsByNr.get(nr) || new Map(),
        metaDecks: 0,
        metaTopDecks: 0,
        metaDeckIndexes: []
      });
    }

    const toEntry = (id) => {
      const card = byId.get(String(id));
      return card ? entries.get(Number(card.deckBuilderNr) || 0) : null;
    };

    const metaLists = (metaDecks || []).map((deck, index) => {
      const list = (deck?.cartas || []).map((ref) => toEntry(typeof ref === "string" ? ref : ref?.id)).filter(Boolean);
      for (const entry of new Set(list)) {
        entry.metaDecks++;
        entry.metaDeckIndexes.push(index);
      }
      return { name: String(deck?.nome || `Deck ${index + 1}`), index, entries: list };
    });

    const familyByKey = new Map();
    for (const family of evolutionFamilies || []) {
      for (const name of [...(family?.pokemon || []), ...(family?.fossils || [])]) {
        const key = evolutionNameKey(name);
        if (key && !familyByKey.has(key)) familyByKey.set(key, family);
      }
    }

    // Uso como atacante: decks meta em que o Pokemon e o topo da linha (nada da familia evolui dele ali).
    const familyId = (entry) => familyByKey.get(entry.evoKey)?.id || entry.evoKey;
    for (const meta of metaLists) {
      const pokemon = [...new Set(meta.entries.filter((entry) => entry.isPokemon))];
      for (const entry of pokemon) {
        const evolvesFurther = pokemon.some((other) => other !== entry && familyId(other) === familyId(entry) && other.stage > entry.stage);
        if (!evolvesFurther) entry.metaTopDecks++;
      }
    }

    return { entries, byId, toEntry, metaLists, familyByKey };
  }

  function normalizeOptions(raw) {
    const types = [...new Set((raw?.types || []).map(normalizeKey).filter(Boolean))];
    const formats = new Set((raw?.formats || []).map(normalizeKey).filter(Boolean));
    const trainers = {};
    for (const category of Object.keys(TRAINER_LIMITS)) {
      const value = normalizeKey(raw?.trainers?.[category]);
      trainers[category] = value === "sim" || value === "nao" ? value : "tantofaz";
    }
    return {
      types,
      energyCodes: types.map((type) => ENERGY_CODE_BY_TYPE[type]).filter(Boolean),
      formats: formats.size ? formats : new Set(["noex", "ex", "mega"]),
      mainPokemon: String(raw?.mainPokemon || "").trim(),
      requiredCardIds: [...new Set((raw?.requiredCardIds || []).map(String))],
      expansion: raw?.expansion?.code
        ? { key: expansionKey(raw.expansion.code), name: String(raw.expansion.name || raw.expansion.code), min: Math.max(1, Math.min(DECK_SIZE, Number(raw.expansion.min) || 1)) }
        : null,
      trainers,
      seed: Number(raw?.seed) || 0
    };
  }

  function generateDeck(cards, rawOptions = {}, context = {}) {
    const options = normalizeOptions(rawOptions);
    const catalog = buildCatalog(cards || [], context.metaDecks, context.evolutionFamilies);
    const random = createRandom(options.seed);
    // A primeira geracao fica com as melhores escolhas; as variacoes sorteiam com mais peso.
    const variety = options.seed > 0 ? 3.5 : 1;
    const warnings = [];

    const typeOk = (entry) => !options.types.length || entry.types.some((type) => options.types.includes(type));
    const energyOk = (entry) => !options.energyCodes.length || [...entry.energyNeeds].every((code) => options.energyCodes.includes(code));
    const formatOk = (entry) => options.formats.has(entry.format);
    const trainerAllowed = (entry) => options.trainers[entry.category] !== "nao";
    const isAttackerCandidate = (entry) => entry.isPokemon && typeOk(entry) && energyOk(entry) && formatOk(entry);
    // Pedido de expansao: a carta conta quando a impressao usada no deck e daquela expansao.
    const expansion = options.expansion;
    const inExpansion = (entry) => Boolean(expansion) && entry.prints.has(expansion.key);
    const expansionBonus = (entry) => (inExpansion(entry) ? 6 + expansion.min : 0);

    // ---------- linhas evolutivas ----------
    const coOccurrence = (a, b) => a.metaDeckIndexes.filter((index) => b.metaDeckIndexes.includes(index)).length;

    function predecessorOf(entry) {
      if (!entry.isPokemon || entry.stage === 0) return null;
      const family = catalog.familyByKey.get(entry.evoKey);
      if (!family) return null;
      const memberKeys = new Set((family.pokemon || []).map(evolutionNameKey));
      const fossilKeys = new Set((family.fossils || []).map(evolutionNameKey));
      const wantedStage = entry.stage - 1;
      const candidates = [...catalog.entries.values()].filter((candidate) => {
        if (candidate.nr === entry.nr) return false;
        if (wantedStage === 0 && candidate.isFossil && fossilKeys.has(candidate.evoKey)) return true;
        return candidate.isPokemon && candidate.stage === wantedStage && memberKeys.has(candidate.evoKey) && candidate.evoKey !== entry.evoKey;
      });
      // Pre-evolucao sem ex primeiro (a forma ex nao evolui) e a que mais aparece junto no meta.
      // Com pedido de expansao, a pre-evolucao daquela expansao vem antes.
      candidates.sort((a, b) =>
        (a.format === "noex" ? 0 : 1) - (b.format === "noex" ? 0 : 1)
        || Number(inExpansion(b)) - Number(inExpansion(a))
        || coOccurrence(b, entry) - coOccurrence(a, entry)
        || b.metaDecks - a.metaDecks
        || rarityRank(a.card) - rarityRank(b.card)
        || a.id.localeCompare(b.id));
      return candidates[0] || null;
    }

    function lineOf(entry) {
      const line = [];
      let current = entry;
      const seen = new Set();
      while (current && !seen.has(current.nr)) {
        seen.add(current.nr);
        line.unshift(current);
        current = predecessorOf(current);
      }
      return line;
    }

    // ---------- montagem ----------
    const picked = new Map();
    const countByName = new Map();
    const total = () => [...picked.values()].reduce((sum, item) => sum + item.count, 0);
    const pokemonTotal = () => [...picked.values()].filter((item) => item.entry.isPokemon || item.entry.isFossil).reduce((s, i) => s + i.count, 0);
    const categoryTotal = (category) => [...picked.values()].filter((item) => item.entry.category === category).reduce((s, i) => s + i.count, 0);

    function add(entry, count, reason, cardOverride = null) {
      let added = 0;
      for (let i = 0; i < count; i++) {
        if (total() >= DECK_SIZE) break;
        if ((countByName.get(entry.nameKey) || 0) >= MAX_COPIES) break;
        const card = cardOverride || (inExpansion(entry) ? entry.prints.get(expansion.key) : entry.card);
        const item = picked.get(entry.nr) || { entry, card, count: 0, reason };
        item.count++;
        picked.set(entry.nr, item);
        countByName.set(entry.nameKey, (countByName.get(entry.nameKey) || 0) + 1);
        added++;
      }
      return added;
    }

    function removeOne(item) {
      item.count--;
      countByName.set(item.entry.nameKey, countByName.get(item.entry.nameKey) - 1);
      if (!item.count) picked.delete(item.entry.nr);
    }

    function addLine(entry, copies, reason) {
      const line = lineOf(entry);
      if (line.length > 1 && total() + line.length > DECK_SIZE) return false;
      line.forEach((member, index) => {
        const isTop = index === line.length - 1;
        add(member, copies, isTop ? reason : `Evolui para ${entry.name}`);
      });
      if (line.length && line[0].stage !== 0 && !line[0].isFossil) {
        warnings.push(`Não encontrei a pré-evolução de ${line[0].name}.`);
      }
      return true;
    }

    // Energias travadas: com tipos escolhidos, as deles; sem tipos, no maximo 2 energias no deck todo.
    const energyLimit = options.energyCodes.length || 2;
    const deckEnergies = () => new Set([...picked.values()].flatMap((item) => item.entry.isPokemon ? [...item.entry.energyNeeds] : []));
    const fitsDeckEnergy = (entry) => new Set([...deckEnergies(), ...entry.energyNeeds]).size <= energyLimit;

    // Nas variacoes a pontuacao inteira e embaralhada, senao os mesmos atacantes sempre vencem.
    const vary = (score) => (variety > 1 ? score * (0.4 + random() * 1.2) : score);
    const attackerScore = (entry) => vary(
      entry.metaTopDecks * 6
      + entry.bestRatio * 0.35
      + entry.hp / 40
      + (entry.format === "mega" ? 6 : entry.format === "ex" ? 4 : 0)
      - entry.stage * 1.5
      + expansionBonus(entry))
      + random() * 4 * variety;

    // 1. Ponto de partida: o deck meta mais parecido com as escolhas.
    const main = options.mainPokemon
      ? [...catalog.entries.values()].filter((e) => e.isPokemon && normalizeKey(e.name) === normalizeKey(options.mainPokemon))
        .sort((a, b) => b.metaDecks - a.metaDecks || b.stage - a.stage || rarityRank(a.card) - rarityRank(b.card))[0]
      : null;
    if (options.mainPokemon && !main) warnings.push(`Pokémon "${options.mainPokemon}" não encontrado no catálogo.`);
    // Sem tipo escolhido, um deck "de Pikachu" segue o tipo do Pikachu.
    if (main && !options.types.length) {
      options.types = main.types.filter((type) => type !== "incolor");
      options.energyCodes = options.types.map((type) => ENERGY_CODE_BY_TYPE[type]).filter(Boolean);
    }

    const required = options.requiredCardIds.map((id) => ({ id, entry: catalog.toEntry(id), card: catalog.byId.get(id) })).filter((r) => r.entry);

    function metaDeckFits(meta) {
      const pokemon = meta.entries.filter((entry) => entry.isPokemon);
      if (!pokemon.length) return null;
      const predecessors = new Set();
      for (const entry of pokemon) lineOf(entry).slice(0, -1).forEach((member) => predecessors.add(member.nr));
      const violating = pokemon.filter((entry) => !predecessors.has(entry.nr) && !isAttackerCandidate(entry));
      if (violating.length) return null;
      const names = new Set(meta.entries.map((entry) => entry.nameKey));
      if (main && !names.has(main.nameKey)) return null;
      // Com mais de um tipo escolhido, o deck meta precisa ter Pokemon de todos eles.
      const metaTypes = new Set(pokemon.flatMap((entry) => entry.types));
      if (options.types.length > 1 && options.types.some((type) => !metaTypes.has(type))) return null;
      const requiredHits = required.filter((r) => names.has(r.entry.nameKey)).length;
      const expansionHits = expansion ? Math.min(expansion.min, meta.entries.filter(inExpansion).length) : 0;
      // Com pedido de expansao, um deck meta com poucas cartas dela atrapalha mais do que ajuda:
      // so serve de ponto de partida se ja tiver ao menos metade das cartas pedidas.
      if (expansion && expansionHits * 2 < expansion.min) return null;
      return { meta, score: requiredHits * 20 + expansionHits * 4 - meta.index * 0.25 };
    }

    const fittingMeta = catalog.metaLists.map(metaDeckFits).filter(Boolean).sort((a, b) => b.score - a.score);
    // Variacoes passam pelos decks meta compativeis mais populares e depois montam do zero.
    const metaSlots = Math.min(3, fittingMeta.length);
    const chosenMeta = options.seed < metaSlots ? fittingMeta[options.seed].meta : null;
    let source = { type: "scratch", name: "" };

    // 2. Cartas obrigatorias (com a linha evolutiva) e Pokemon principal entram antes de tudo.
    for (const { entry, card } of required) {
      if (picked.has(entry.nr)) continue;
      if (entry.isTrainer && !trainerAllowed(entry)) warnings.push(`${entry.name} foi escolhida mesmo sendo de uma categoria marcada como "Não".`);
      if (entry.isPokemon) {
        lineOf(entry).slice(0, -1).forEach((member) => add(member, 1, `Evolui para ${entry.name}`));
      }
      add(entry, 1, "Carta escolhida por você", card);
    }
    if (main && !picked.has(main.nr)) {
      if (!isAttackerCandidate(main)) warnings.push(`${main.name} não combina com os tipos ou formatos escolhidos, mas entrou por ser o Pokémon principal.`);
      addLine(main, MAX_COPIES, "Pokémon principal escolhido por você");
    }

    if (chosenMeta) {
      source = { type: "meta", name: chosenMeta.name };
      const vetoed = [];
      const counts = new Map();
      chosenMeta.entries.forEach((entry) => counts.set(entry.nr, (counts.get(entry.nr) || 0) + 1));
      // Pokemon primeiro, para treinadores vetados nao ocuparem espaco.
      const ordered = [...counts.entries()].map(([nr, count]) => ({ entry: catalog.entries.get(nr), count }))
        .sort((a, b) => Number(b.entry.isPokemon) - Number(a.entry.isPokemon));
      for (const { entry, count } of ordered) {
        if (entry.isTrainer && !trainerAllowed(entry)) {
          vetoed.push(entry.name);
          continue;
        }
        add(entry, count, `Do deck meta "${chosenMeta.name}"`);
      }
      if (vetoed.length) warnings.push(`Removidas do deck meta por escolha: ${[...new Set(vetoed)].join(", ")}.`);
    }

    // 3. Atacantes: os mais fortes e mais usados no meta dentro das escolhas.
    if (!chosenMeta) {
      const attackers = [...catalog.entries.values()].filter(isAttackerCandidate)
        .map((entry) => ({ entry, score: attackerScore(entry) }))
        .sort((a, b) => b.score - a.score);
      const coveredTypes = new Set([...picked.values()].flatMap((item) => item.entry.isPokemon ? item.entry.types : []));
      const usedFamilies = new Set([...picked.values()].map((item) => catalog.familyByKey.get(item.entry.evoKey)?.id || item.entry.evoKey));
      for (const { entry } of attackers) {
        if (pokemonTotal() >= TARGET_POKEMON) break;
        const familyId = catalog.familyByKey.get(entry.evoKey)?.id || entry.evoKey;
        if (usedFamilies.has(familyId)) continue;
        // Com dois tipos escolhidos, o segundo atacante cobre o tipo que ainda falta.
        if (options.types.length > 1 && coveredTypes.size && entry.types.every((type) => coveredTypes.has(type))
          && options.types.some((type) => !coveredTypes.has(type))) continue;
        if (pokemonTotal() && pokemonTotal() + lineOf(entry).length * MAX_COPIES > MAX_POKEMON) continue;
        if (!fitsDeckEnergy(entry)) continue;
        const reason = entry.metaTopDecks
          ? `Atacante: lidera ${entry.metaTopDecks} deck(s) meta`
          : `Atacante: ${entry.bestDamage} de dano`;
        if (addLine(entry, MAX_COPIES, reason)) {
          usedFamilies.add(familyId);
          entry.types.forEach((type) => coveredTypes.add(type));
        }
      }
      if (!pokemonTotal()) warnings.push("Nenhum Pokémon atende a todas as escolhas ao mesmo tempo.");
    }

    // 4. Treinadores: os mais usados em decks meta do mesmo tipo e os de apoio ao tipo.
    const deckTypes = new Set([...picked.values()].flatMap((item) => item.entry.isPokemon ? item.entry.types : []));
    const similarMeta = new Set(catalog.metaLists
      .filter((meta) => meta.entries.some((entry) => entry.isPokemon && entry.types.some((type) => deckTypes.has(type))))
      .map((meta) => meta.index));
    const supportIds = new Set();
    for (const rule of context.suggestionRules || []) {
      const ruleTypes = (rule?.when?.pokemonTypes || []).map(normalizeKey);
      if (ruleTypes.length && ruleTypes.some((type) => deckTypes.has(type))) {
        (rule.cardIds || []).forEach((id) => {
          const entry = catalog.toEntry(id);
          if (entry) supportIds.add(entry.nr);
        });
      }
    }
    const hasStage2 = [...picked.values()].some((item) => item.entry.stage === 2);
    const trainerScore = (entry) =>
      entry.metaDeckIndexes.filter((index) => similarMeta.has(index)).length * 3
      + entry.metaDecks
      + (supportIds.has(entry.nr) ? 12 : 0)
      + expansionBonus(entry)
      + random() * variety * 2;
    const trainers = [...catalog.entries.values()]
      .filter((entry) => entry.isTrainer && !entry.isFossil && trainerAllowed(entry) && TRAINER_LIMITS[entry.category] !== undefined)
      // Doce Raro so faz sentido com Estagio 2 no deck.
      .filter((entry) => hasStage2 || !/^(docerar|rarecandy)/.test(entry.nameKey))
      .map((entry) => ({ entry, score: trainerScore(entry) }))
      .filter((item) => item.score >= 1)
      .sort((a, b) => b.score - a.score);
    const trainerReason = (entry) => supportIds.has(entry.nr)
      ? "Apoio para o tipo do deck"
      : `Treinador usado em ${entry.metaDecks} deck(s) meta`;

    for (const category of Object.keys(TRAINER_LIMITS)) {
      if (options.trainers[category] !== "sim" || categoryTotal(category) > 0) continue;
      const best = trainers.find((item) => item.entry.category === category)
        || [...catalog.entries.values()].filter((entry) => entry.category === category).map((entry) => ({ entry }))[0];
      if (!best) continue;
      // Deck ja cheio (ex.: veio inteiro de um deck meta): sai um treinador de categoria nao pedida, da que tem mais cartas.
      if (total() >= DECK_SIZE) {
        const out = [...picked.values()]
          .filter((item) => item.entry.isTrainer && !item.entry.isFossil && options.trainers[item.entry.category] !== "sim")
          .sort((a, b) => categoryTotal(b.entry.category) - categoryTotal(a.entry.category) || a.entry.metaDecks - b.entry.metaDecks)[0];
        if (out) removeOne(out);
      }
      add(best.entry, 1, `${trainerReason(best.entry)} (você pediu ${category})`);
    }
    for (const { entry } of trainers) {
      if (total() >= DECK_SIZE) break;
      if (categoryTotal(entry.category) >= TRAINER_LIMITS[entry.category]) continue;
      const room = TRAINER_LIMITS[entry.category] - categoryTotal(entry.category);
      add(entry, Math.min(MAX_COPIES, room), trainerReason(entry));
    }

    // 5. Completa com segundas copias e Pokemon basicos das escolhas.
    const basicsCount = () => [...picked.values()].filter((item) => item.entry.isPokemon && item.entry.stage === 0 || item.entry.isFossil).reduce((s, i) => s + i.count, 0);
    const fillers = [...catalog.entries.values()]
      .filter((entry) => isAttackerCandidate(entry) && entry.stage === 0)
      .map((entry) => ({ entry, score: attackerScore(entry) }))
      .sort((a, b) => b.score - a.score);
    for (const { entry } of fillers) {
      if (basicsCount() >= MIN_BASICS || total() >= DECK_SIZE) break;
      if (!fitsDeckEnergy(entry)) continue;
      add(entry, 1, "Pokémon básico para não começar a partida sem Pokémon");
    }
    for (const item of [...picked.values()]) {
      if (total() >= DECK_SIZE) break;
      if (item.count < MAX_COPIES && (item.entry.isPokemon || trainerAllowed(item.entry))) {
        if (item.entry.isTrainer && categoryTotal(item.entry.category) >= TRAINER_LIMITS[item.entry.category]) continue;
        add(item.entry, 1, item.reason);
      }
    }
    for (const { entry } of fillers) {
      if (total() >= DECK_SIZE) break;
      if (!fitsDeckEnergy(entry)) continue;
      add(entry, 1, "Pokémon básico das escolhas para completar o deck");
    }
    for (const { entry } of trainers) {
      if (total() >= DECK_SIZE) break;
      if (categoryTotal(entry.category) >= TRAINER_LIMITS[entry.category]) continue;
      add(entry, 1, trainerReason(entry));
    }
    // Ultimo recurso: escolhas muito restritivas podem exigir passar dos limites por categoria.
    for (const { entry } of trainers) {
      if (total() >= DECK_SIZE) break;
      add(entry, MAX_COPIES, trainerReason(entry));
    }

    // 6. Pedido de expansao: troca copias de outras expansoes por cartas dela ate atingir o minimo.
    const expansionCount = () => [...picked.values()]
      .filter((item) => expansion && expansionKey(item.card.expansao) === expansion.key)
      .reduce((sum, item) => sum + item.count, 0);
    if (expansion) {
      const locked = new Set(required.map((r) => r.entry.nr));
      if (main) lineOf(main).forEach((member) => locked.add(member.nr));
      const evolvesInDeck = (entry) => [...picked.values()].some((item) =>
        item.entry !== entry && item.entry.stage > entry.stage
        && (catalog.familyByKey.get(item.entry.evoKey)?.id || item.entry.evoKey) === (catalog.familyByKey.get(entry.evoKey)?.id || entry.evoKey));
      // Sai primeiro um treinador (da mesma categoria, se ela estiver cheia) e depois um basico avulso.
      const removableFor = (candidate) => {
        const categoryFull = candidate.isTrainer && categoryTotal(candidate.category) >= TRAINER_LIMITS[candidate.category];
        return [...picked.values()]
          .filter((item) => !locked.has(item.entry.nr) && expansionKey(item.card.expansao) !== expansion.key)
          .filter((item) => !categoryFull || item.entry.category === candidate.category)
          .filter((item) => item.entry.isTrainer
            ? !(options.trainers[item.entry.category] === "sim" && categoryTotal(item.entry.category) <= 1 && candidate.category !== item.entry.category)
            : item.entry.stage === 0 && !item.entry.isFossil && !evolvesInDeck(item.entry)
              && (basicsCount() > MIN_BASICS || (candidate.isPokemon && candidate.stage === 0)))
          .sort((a, b) => Number(a.entry.isPokemon) - Number(b.entry.isPokemon) || a.entry.metaDecks - b.entry.metaDecks)[0] || null;
      };
      const canAdd = (entry, out) => (countByName.get(entry.nameKey) || 0) < MAX_COPIES
        && (!picked.has(entry.nr) || expansionKey(picked.get(entry.nr).card.expansao) === expansion.key)
        && (entry.isPokemon
          ? entry.stage === 0 && isAttackerCandidate(entry) && fitsDeckEnergy(entry)
          : !entry.isFossil && trainerAllowed(entry) && TRAINER_LIMITS[entry.category] !== undefined
            // Trocar por outra carta da mesma categoria nao aumenta o total (decks meta podem passar do limite).
            && (out?.entry.category === entry.category || categoryTotal(entry.category) < TRAINER_LIMITS[entry.category]));
      const expansionCandidates = [...catalog.entries.values()]
        .filter(inExpansion)
        .map((entry) => ({ entry, score: picked.has(entry.nr) ? 100 : entry.isPokemon ? attackerScore(entry) : trainerScore(entry) }))
        .sort((a, b) => b.score - a.score);
      let guard = DECK_SIZE * 2;
      while (expansionCount() < expansion.min && guard-- > 0) {
        let swap = null;
        for (const { entry } of expansionCandidates) {
          const out = total() >= DECK_SIZE ? removableFor(entry) : null;
          if (total() >= DECK_SIZE && !out) continue;
          if (canAdd(entry, out)) {
            swap = { entry, out };
            break;
          }
        }
        if (!swap) break;
        if (swap.out) removeOne(swap.out);
        const item = picked.get(swap.entry.nr);
        add(swap.entry, 1, item?.reason || `Carta de ${expansion.name} (pedido de expansão)`);
      }
      if (expansionCount() < expansion.min) {
        warnings.push(`O deck tem ${expansionCount()} carta(s) de ${expansion.name}; não foi possível chegar a ${expansion.min} com as outras escolhas.`);
      }
    }

    // ---------- validacao ----------
    if (total() < DECK_SIZE) warnings.push(`As escolhas só permitiram ${total()} cartas; complete o deck manualmente.`);
    if (!basicsCount()) warnings.push("O deck não tem Pokémon básico: não é possível iniciar a partida.");
    else if (basicsCount() < MIN_BASICS) warnings.push(`O deck tem só ${basicsCount()} Pokémon básico(s); o ideal é ao menos ${MIN_BASICS}.`);

    const energyCount = new Map();
    for (const item of picked.values()) {
      if (!item.entry.isPokemon) continue;
      item.entry.energyNeeds.forEach((code) => energyCount.set(code, (energyCount.get(code) || 0) + item.count));
    }
    let energies = [...energyCount.entries()].sort((a, b) => b[1] - a[1]).map(([code]) => code);
    if (!energies.length) energies = [...options.energyCodes];
    if (!energies.length && pokemonTotal()) warnings.push("Os ataques só usam energia Incolor: escolha qualquer energia no painel do deck.");
    if (energies.length > 3) {
      warnings.push("O deck usa mais de 3 tipos de energia; foram mantidos os 3 mais usados.");
      energies = energies.slice(0, 3);
    }

    const order = (item) => (item.entry.isPokemon || item.entry.isFossil ? 0 : 1) * 10 + item.entry.stage;
    const items = [...picked.values()].sort((a, b) => order(a) - order(b) || a.entry.name.localeCompare(b.entry.name, "pt-BR"));
    return {
      ids: items.flatMap((item) => Array.from({ length: item.count }, () => String(item.card.id))),
      cards: items.map((item) => ({ id: String(item.card.id), name: item.entry.name, count: item.count, reason: item.reason })),
      energies,
      source,
      expansionCount: expansion ? expansionCount() : null,
      warnings
    };
  }

  window.PocketiaDeckGenerator = { generateDeck };
})();
