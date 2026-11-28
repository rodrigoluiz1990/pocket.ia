(function registerMissionEngine() {
  const MISSION_TYPES = ["tematica", "secreta"];
  // Categorias de recompensa reconhecidas no texto (ex.: "Ampulheta de Pacote x12, Emblema Articuno").
  const REWARD_TYPES = [
    { value: "ampulheta-misteriosa", label: "Ampulheta de Escolha Misteriosa", pattern: /Ampulheta de Escolha Misteriosa/i },
    { value: "ampulheta-pacote", label: "Ampulheta de Pacote", pattern: /Ampulheta de Pacote/i },
    { value: "tiquete-loja", label: "Tíquete da Loja", pattern: /Tíquete da Loja/i },
    { value: "tiquete-emblema", label: "Tíquete de Emblema", pattern: /Tíquete de Emblema/i },
    { value: "emblema", label: "Emblema", pattern: /(^|,\s*)Emblema/i },
    { value: "icone", label: "Ícone", pattern: /(^|,\s*)Ícone/i },
    { value: "capa", label: "Capa", pattern: /(^|,\s*)Capa/i },
    { value: "carta", label: "Carta", pattern: /(^|,\s*)Carta/i },
    { value: "cosmeticos", label: "Outros cosméticos", pattern: /Tapete de Jogo|Protetores de Cartas|Moeda|Fundo/i }
  ];

  function rewardTypes(mission) {
    return REWARD_TYPES.filter((type) => type.pattern.test(mission.recompensa)).map((type) => type.value);
  }

  // "Ampulheta de Pacote x12, Emblema Articuno, Zapdos e Moltres" -> um item por recompensa.
  // So quebra na virgula seguida de um tipo conhecido, porque nomes tambem tem virgula.
  const REWARD_SPLIT = /,\s*(?=Ampulheta|Tíquete|Emblema|Ícone|Capa|Carta|Tapete|Protetores|Moeda|Fundo)/i;
  const REWARD_PREFIX = /^(Ampulheta de Escolha Misteriosa|Ampulheta de Pacote|Tíquete da Loja|Tíquete de Emblema|Emblemas?|Ícones?|Capas?|Cartas?)\s*/i;

  function parseReward(text) {
    return String(text || "").split(REWARD_SPLIT).map((part) => part.trim()).filter(Boolean).map((part) => {
      const type = REWARD_TYPES.find((item) => item.pattern.test(part));
      const quantity = part.match(/\s*x(\d+)$/i);
      const body = quantity ? part.slice(0, quantity.index) : part;
      return {
        type: type?.value || "",
        texto: part,
        quantidade: quantity ? Number(quantity[1]) : 0,
        // O que sobra depois do tipo: nome do emblema/icone/capa ou o set do tiquete, sem parenteses.
        nome: body.replace(REWARD_PREFIX, "").replace(/^\((.*)\)$/, "$1").trim()
      };
    });
  }

  function normalizeKey(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  }

  // Cada requisito e um grupo: o jogador precisa de `quantidade` cartas distintas dentre `cartas`.
  function normalizeMission(raw, index) {
    const requisitos = (Array.isArray(raw?.requisitos) ? raw.requisitos : [])
      .map((req) => {
        const cartas = [...new Set((Array.isArray(req?.cartas) ? req.cartas : []).map(String).filter(Boolean))];
        const pedidas = Math.max(1, Number(req?.quantidade) || 1);
        // A colecao so sabe se a carta e possuida, nao quantas copias: missoes que contam
        // repetidas ("colete 3 cartas de Salandit") exigem no maximo as cartas distintas do grupo.
        const quantidade = Math.min(cartas.length || 1, pedidas);
        return { quantidade, cartas, copias: req?.permiteRepetidas ? pedidas : 0 };
      })
      .filter((req) => req.cartas.length);
    const tipo = normalizeKey(raw?.tipo);
    return {
      id: String(raw?.id || `missao-${index + 1}`),
      expansao: String(raw?.expansao || ""),
      tipo: MISSION_TYPES.includes(tipo) ? tipo : "tematica",
      nome: String(raw?.nome || `Missão ${index + 1}`),
      nomeOriginal: String(raw?.nomeOriginal || ""),
      descricao: String(raw?.descricao || ""),
      recompensa: String(raw?.recompensa || ""),
      observacao: String(raw?.observacao || ""),
      // Imagens de cada item da recompensa (emblema, icone, capa, carta), pelo texto do item.
      // Itens duplos ("Ícones Solgaleo e Lunala") tem mais de uma imagem.
      recompensaImagens: Object.fromEntries(Object.entries(raw?.recompensaImagens || {})
        .map(([item, src]) => [String(item), (Array.isArray(src) ? src : [src]).filter((value) => typeof value === "string" && value)])
        .filter(([, srcs]) => srcs.length)),
      requisitos
    };
  }

  function normalizeMissions(data) {
    const list = Array.isArray(data) ? data : Array.isArray(data?.missoes) ? data.missoes : [];
    return list.map(normalizeMission);
  }

  // Colecao mais nova primeiro (ordem cronologica de data/expansions.json); dentro dela,
  // tematicas antes das secretas, mantendo a ordem original do arquivo entre missoes do mesmo grupo.
  function sortMissions(missions, expansionCodes) {
    const rank = new Map((expansionCodes || []).map((code, index) => [String(code).toUpperCase(), index]));
    const expansionRank = (mission) => rank.get(mission.expansao.toUpperCase()) ?? -1;
    return missions
      .map((mission, index) => ({ mission, index }))
      .sort((a, b) => expansionRank(b.mission) - expansionRank(a.mission)
        || MISSION_TYPES.indexOf(a.mission.tipo) - MISSION_TYPES.indexOf(b.mission.tipo)
        || a.index - b.index)
      .map(({ mission }) => mission);
  }

  function missionProgress(mission, ownedIds) {
    const owned = typeof ownedIds?.has === "function" ? ownedIds : new Set((ownedIds || []).map(String));
    let feitos = 0;
    let total = 0;
    const requisitos = mission.requisitos.map((req) => {
      const cartas = req.cartas.map((id) => ({ id, owned: owned.has(id) }));
      const obtidas = Math.min(req.quantidade, cartas.filter((card) => card.owned).length);
      feitos += obtidas;
      total += req.quantidade;
      return { ...req, cartas, obtidas, completo: obtidas >= req.quantidade };
    });
    // Cartas que ainda contam para a missao: as nao possuidas dos grupos incompletos.
    const faltantes = requisitos
      .filter((req) => !req.completo)
      .flatMap((req) => req.cartas.filter((card) => !card.owned).map((card) => card.id));
    return {
      requisitos,
      feitos,
      total,
      faltantes: [...new Set(faltantes)],
      completa: total > 0 && feitos >= total,
      status: total > 0 && feitos >= total ? "completa" : feitos > 0 ? "andamento" : "nao-iniciada"
    };
  }

  function filterMissions(missions, filters, ownedIds, cardsById) {
    const tipo = normalizeKey(filters?.tipo);
    // Filtros de multipla escolha: lista vazia (ou "todas") nao filtra; varias opcoes valem como "ou".
    const selected = (value) => new Set((Array.isArray(value) ? value : [value]).map(normalizeKey).filter((item) => item && item !== "todas"));
    const status = selected(filters?.status);
    const expansao = selected(filters?.expansao);
    const recompensa = selected(filters?.recompensa);
    const raridade = selected(filters?.raridade);
    const query = normalizeKey(filters?.query);
    // Como na tela inicial, "Promo" e "Metalizada" sao marcacoes da carta, nao a raridade dela.
    const cardMatchesRarity = (card) => card && (
      raridade.has(normalizeKey(card.raridade))
      || (raridade.has("promo") && Boolean(card.promo))
      || (raridade.has("metalizada") && Boolean(card.metalizada)));
    return missions.filter((mission) => {
      if (tipo && tipo !== "todas" && mission.tipo !== tipo) return false;
      if (expansao.size && !expansao.has(normalizeKey(mission.expansao))) return false;
      if (recompensa.size && !rewardTypes(mission).some((type) => recompensa.has(type))) return false;
      // Raridade: a missao exige ao menos uma carta de uma das raridades escolhidas.
      if (raridade.size && !mission.requisitos.some((req) => req.cartas.some((id) => cardMatchesRarity(cardsById?.get(id))))) return false;
      if (status.size && !status.has(missionProgress(mission, ownedIds).status)) return false;
      if (!query) return true;
      // A busca encontra a missao pelo nome (traduzido ou original), recompensa ou nome de uma carta exigida.
      const cardNames = mission.requisitos.flatMap((req) => req.cartas.map((id) => cardsById?.get(id)?.nome || id));
      return [mission.nome, mission.nomeOriginal, mission.descricao, mission.recompensa, ...cardNames].some((text) => normalizeKey(text).includes(query));
    });
  }

  window.PocketiaMissions = {
    REWARD_TYPES: REWARD_TYPES.map(({ value, label }) => ({ value, label })),
    normalizeMissions,
    sortMissions,
    missionProgress,
    rewardTypes,
    parseReward,
    filterMissions
  };
})();
