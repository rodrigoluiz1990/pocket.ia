(function registerMissionEngine() {
  const MISSION_TYPES = ["tematica", "secreta"];
  // Categorias de recompensa reconhecidas no texto (ex.: "Ampulheta de Pacote x12, Emblema Articuno").
  const REWARD_TYPES = [
    { value: "ampulheta-misteriosa", label: "Ampulheta de Escolha Misteriosa", pattern: /Ampulheta de Escolha Misteriosa/i },
    { value: "ampulheta-pacote", label: "Ampulheta de Pacote", pattern: /Ampulheta de Pacote/i },
    { value: "tiquete-loja", label: "Tíquete da Loja", pattern: /Tíquete da Loja/i },
    { value: "tiquete-emblema", label: "Tíquete de Emblema", pattern: /Tíquete de Emblema/i },
    // Desde abril de 2026 o jogo troca Tiquetes de Emblema por Po Cintilante (1 tiquete = 100).
    { value: "po-cintilante", label: "Pó Cintilante", pattern: /Pó Cintilante/i },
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
  const REWARD_SPLIT = /,\s*(?=Ampulheta|Tíquete|Pó Cintilante|Emblema|Ícone|Capa|Carta|Tapete|Protetores|Moeda|Fundo)/i;
  const REWARD_PREFIX = /^(Ampulheta de Escolha Misteriosa|Ampulheta de Pacote|Tíquete da Loja|Tíquete de Emblema|Pó Cintilante|Emblemas?|Ícones?|Capas?|Cartas?)\s*/i;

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

  // Cada requisito e um grupo: o jogador precisa de `quantidade` cartas distintas dentre `cartas`,
  // ou, quando repetidas contam (`copias`), de `quantidade` copias somadas entre elas.
  function normalizeMission(raw, index) {
    const requisitos = (Array.isArray(raw?.requisitos) ? raw.requisitos : [])
      .map((req) => {
        const cartas = [...new Set((Array.isArray(req?.cartas) ? req.cartas : []).map(String).filter(Boolean))];
        const pedidas = Math.max(1, Number(req?.quantidade) || 1);
        const copias = Boolean(req?.permiteRepetidas);
        return { quantidade: copias ? pedidas : Math.min(cartas.length || 1, pedidas), cartas, copias };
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

  // Colecao em qualquer formato -> quantas copias de uma carta: { id: copias }, Map, Set ou lista de ids.
  function copyCounter(owned) {
    if (typeof owned?.get === "function") return (id) => Number(owned.get(id)) || 0;
    if (typeof owned?.has === "function") return (id) => (owned.has(id) ? 1 : 0);
    if (Array.isArray(owned)) {
      const ids = new Set(owned.map(String));
      return (id) => (ids.has(id) ? 1 : 0);
    }
    return (id) => Number(owned?.[id]) || 0;
  }

  function missionProgress(mission, ownedIds) {
    const countOf = copyCounter(ownedIds);
    let feitos = 0;
    let total = 0;
    const requisitos = mission.requisitos.map((req) => {
      const cartas = req.cartas.map((id) => {
        const count = countOf(id);
        return { id, owned: count > 0, count };
      });
      // Repetidas contam: soma as copias do grupo; senao, conta cartas distintas.
      const obtidas = Math.min(req.quantidade, req.copias
        ? cartas.reduce((sum, card) => sum + card.count, 0)
        : cartas.filter((card) => card.owned).length);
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

  // Ordenacoes da tela. `missions` ja vem na ordem padrao (colecao mais recente primeiro).
  const SORT_MODES = ["recentes", "antigas", "maior-progresso", "menor-progresso", "nome"];

  function orderMissions(missions, mode, ownedIds, expansionCodes) {
    if (mode === "antigas") return sortMissions(missions, [...(expansionCodes || [])].reverse());
    if (mode === "nome") return [...missions].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    if (mode === "maior-progresso" || mode === "menor-progresso") {
      const direction = mode === "maior-progresso" ? -1 : 1;
      const ratio = new Map(missions.map((mission) => {
        const progress = missionProgress(mission, ownedIds);
        return [mission, progress.total ? progress.feitos / progress.total : -1];
      }));
      // Empate mantem a ordem padrao; missoes sem lista de cartas vao para o fim.
      return missions
        .map((mission, index) => ({ mission, index }))
        .sort((a, b) => (ratio.get(a.mission) < 0) - (ratio.get(b.mission) < 0)
          || (ratio.get(a.mission) - ratio.get(b.mission)) * direction
          || a.index - b.index)
        .map(({ mission }) => mission);
    }
    return [...missions];
  }

  function filterMissions(missions, filters, ownedIds, cardsById) {
    const tipo = normalizeKey(filters?.tipo);
    // Filtros de multipla escolha: lista vazia (ou "todas") nao filtra; varias opcoes valem como "ou".
    const selected = (value) => new Set((Array.isArray(value) ? value : [value]).map(normalizeKey).filter((item) => item && item !== "todas"));
    const status = selected(filters?.status);
    const expansao = selected(filters?.expansao);
    const recompensa = selected(filters?.recompensa);
    const raridade = selected(filters?.raridade);
    // Busca por palavras incompletas: "cole ex" acha "Coleção ex". Cada palavra digitada precisa ser
    // o inicio de alguma palavra da missao, em qualquer ordem.
    const queryWords = normalizeKey(filters?.query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    // Como na tela inicial, "Promo" e "Metalizada" sao marcacoes da carta, nao a raridade dela.
    const cardMatchesRarity = (card) => card && (
      raridade.has(normalizeKey(card.raridade))
      || (raridade.has("promo") && Boolean(card.promo))
      || (raridade.has("metalizada") && Boolean(card.metalizada)));
    const wordsOf = (texts) => new Set(texts.flatMap((text) => normalizeKey(text).split(/[^\p{L}\p{N}]+/u)).filter(Boolean));
    const matchesAll = (words) => queryWords.every((query) => [...words].some((word) => word.startsWith(query)));
    const found = missions.filter((mission) => {
      if (tipo && tipo !== "todas" && mission.tipo !== tipo) return false;
      if (expansao.size && !expansao.has(normalizeKey(mission.expansao))) return false;
      if (recompensa.size && !rewardTypes(mission).some((type) => recompensa.has(type))) return false;
      // Raridade: a missao exige ao menos uma carta de uma das raridades escolhidas.
      if (raridade.size && !mission.requisitos.some((req) => req.cartas.some((id) => cardMatchesRarity(cardsById?.get(id))))) return false;
      if (status.size && !status.has(missionProgress(mission, ownedIds).status)) return false;
      if (!queryWords.length) return true;
      // A busca encontra a missao pelo nome (traduzido ou original), recompensa ou nome de uma carta exigida.
      const cardNames = mission.requisitos.flatMap((req) => req.cartas.map((id) => cardsById?.get(id)?.nome || id));
      return matchesAll(wordsOf([mission.nome, mission.nomeOriginal, mission.descricao, mission.recompensa, ...cardNames]));
    });
    // Com uma ordenacao escolhida pelo usuario (nameFirst = false), a ordem dela vale sobre a busca.
    if (!queryWords.length || filters?.nameFirst === false) return found;
    // Missoes cujo nome bate com a busca vem primeiro; as que batem so pela descricao, recompensa ou cartas, depois.
    const byName = found.filter((mission) => matchesAll(wordsOf([mission.nome, mission.nomeOriginal])));
    const others = found.filter((mission) => !byName.includes(mission));
    return [...byName, ...others];
  }

  window.PocketiaMissions = {
    REWARD_TYPES: REWARD_TYPES.map(({ value, label }) => ({ value, label })),
    normalizeMissions,
    sortMissions,
    SORT_MODES,
    orderMissions,
    missionProgress,
    rewardTypes,
    parseReward,
    filterMissions
  };
})();
