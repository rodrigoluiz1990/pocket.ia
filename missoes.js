const CARD_BACK_SRC = "./assets/cards/pokemon_pocket_card_back.webp";
const MISSION_TYPE_LABELS = { tematica: "Temática", secreta: "Secreta" };
// Icones originais dos itens (Serebii); emblemas, icones, capas e cartas sao especificos e usam um simbolo.
const REWARD_ICON_DIR = "./assets/rewards";
const REWARD_ICONS = {
  "ampulheta-misteriosa": "wonderhourglass",
  "ampulheta-pacote": "packhourglass",
  "tiquete-loja": "shopticket",
  "tiquete-emblema": "emblemticket",
  "po-cintilante": "shinedust"
};
// Tipos sem icone generico no jogo usam o primeiro item lancado (Pikachu da Dominacao Genetica).
const REWARD_TYPE_IMAGES = {
  emblema: `${REWARD_ICON_DIR}/emblema/pikachu.webp`,
  icone: `${REWARD_ICON_DIR}/icone/pikachu-genetic-apex.webp`,
  capa: `${REWARD_ICON_DIR}/capa/genetic-apex-pikachu.webp`,
  carta: "./assets/cards/cartas_a1/thumbs/a1-096.webp",
  cosmeticos: `${REWARD_ICON_DIR}/cosmeticos/tapete-mew.webp`
};

function rewardIconHtml(type) {
  if (REWARD_ICONS[type]) return `<img class="reward-icon" src="${REWARD_ICON_DIR}/${REWARD_ICONS[type]}.webp" alt="" />`;
  return REWARD_TYPE_IMAGES[type] ? `<img class="reward-icon reward-icon-${type}" src="${REWARD_TYPE_IMAGES[type]}" alt="" />` : "";
}

// "Colete:" e montado com os nomes de todas as cartas exigidas, numa linha so: o navegador corta
// com reticencias onde a linha acabar, entao cada tela mostra quantos nomes couberem.
function collectListText(mission) {
  return mission.requisitos.map((req) => {
    const names = [...new Set(req.cartas.map((id) => cardsById.get(id)?.nome || id.toUpperCase()))].join("/");
    return req.quantidade > 1 && req.cartas.length > 1 ? `${req.quantidade}x ${names}` : names;
  }).join("; ");
}

// Observacao da missao (fonte, duvidas): icone "?" no fim da linha "Colete:", com o texto em balao.
function helpHtml(mission) {
  if (!mission.observacao) return "";
  return `
    <span class="mission-help">
      <button type="button" class="mission-help-btn" data-mission-help aria-label="Observação: ${escapeHtml(mission.observacao)}">?</button>
      <span class="mission-help-pop" role="tooltip">${escapeHtml(mission.observacao)}</span>
    </span>`;
}

// "Colete: Espeon; Umbreon" -> rotulo em negrito, no mesmo estilo de "Recompensa:".
function descriptionHtml(mission) {
  const text = mission.descricao;
  const help = helpHtml(mission);
  if (!text && !help) return "";
  const match = text.match(/^([^:]{1,25}):\s*(.*)$/s);
  let body = escapeHtml(text);
  let title = text;
  if (match) {
    const list = /^colete$/i.test(match[1]) && mission.requisitos.length ? collectListText(mission) : match[2];
    body = `<span class="mission-field-label">${escapeHtml(match[1])}:</span> ${escapeHtml(list)}`;
    title = list;
  }
  return `
    <div class="mission-description-row">
      ${text ? `<p class="mission-description mission-description-line" title="${escapeHtml(title)}">${body}</p>` : ""}
      ${help}
    </div>`;
}

function rewardHtml(mission) {
  const items = PocketiaMissions.parseReward(mission.recompensa);
  if (!items.length) return "";
  const chips = items.map((item) => {
    // Emblema, icone, capa e carta com imagem propria aparecem so como imagem (o nome fica no title).
    const images = mission.recompensaImagens[item.texto];
    if (images?.length) {
      const imgs = images.map((src, index) => `<img src="${escapeHtml(src)}" alt="${index ? "" : escapeHtml(item.texto)}" loading="lazy" />`).join("");
      return `<span class="reward-chip reward-chip-image reward-${escapeHtml(item.type)}" title="${escapeHtml(item.texto)}">${imgs}</span>`;
    }
    // Itens com icone proprio mostram so a quantidade; os demais precisam do nome (ex.: "Emblema Ribombee").
    const showName = !REWARD_ICONS[item.type] || item.type === "tiquete-emblema" && !item.quantidade;
    const text = [showName ? item.nome || item.texto : "", item.quantidade ? `x${item.quantidade}` : ""].filter(Boolean).join(" ");
    return `<span class="reward-chip" title="${escapeHtml(item.texto)}">${rewardIconHtml(item.type)}<span>${escapeHtml(text)}</span></span>`;
  }).join("");
  return `<div class="mission-reward" aria-label="Recompensa: ${escapeHtml(mission.recompensa)}"><span class="mission-field-label">Recompensa:</span>${chips}</div>`;
}

// Icones de raridade compartilhados com a tela inicial (workspace.js).
const rarityIconsHtml = PocketiaWorkspace.rarityIconsHtml;

let cardsById = new Map();
let missions = [];
let missionsById = new Map();
// Ordem exibida: so muda quando a ordenacao e escolhida, nunca ao marcar uma carta.
let orderedMissions = [];
let expansionCodes = [];
let expansionNames = new Map();
// Colecao: { "a1-001": copias }.
let collection = PocketiaWorkspace.getCollection();
const openMissionIds = new Set();
const filters = { tipo: "todas", status: [], expansao: [], recompensa: [], raridade: [], query: "" };
let sortMode = "recentes";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function expansionLabel(code) {
  const name = expansionNames.get(String(code).toUpperCase());
  return name ? `${name} (${code})` : String(code);
}

// ---------- colecao ----------
const countOf = (cardId) => collection[cardId] || 0;
const ownedCount = () => Object.keys(collection).length;

function setCopies(changes) {
  for (const [cardId, copies] of changes) {
    if (copies > 0) collection[cardId] = copies;
    else delete collection[cardId];
  }
  if (!PocketiaWorkspace.saveCollection(collection)) {
    alert("O navegador não permitiu salvar a coleção.");
  }
  renderMissions();
}

// ---------- cartas das missoes ----------
// Com centenas de imagens de uma vez o servidor pode recusar algumas: tenta de novo antes de mostrar o verso.
function retryCardImage(img) {
  if (img.dataset.retried) {
    img.onerror = null;
    img.src = CARD_BACK_SRC;
    return;
  }
  img.dataset.retried = "1";
  const src = img.getAttribute("src");
  setTimeout(() => { img.src = `${src}${src.includes("?") ? "&" : "?"}retry=1`; }, 500);
}

function cardThumbHtml(cardId, count, copies) {
  const card = cardsById.get(cardId);
  const name = card?.nome || cardId.toUpperCase();
  const owned = count > 0;
  const state = !owned ? "faltando" : copies ? `${count} cópia${count === 1 ? "" : "s"}` : "você possui";
  const label = `${name} [${cardId.toUpperCase()}] — ${state}`;
  const button = `
    <button type="button" class="mission-card${owned ? " owned" : ""}" data-${copies ? "card-inc" : "toggle-card"}="${escapeHtml(cardId)}" aria-pressed="${owned}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
      <img src="${escapeHtml(card?.thumbLocal || card?.imageLocal || CARD_BACK_SRC)}" alt="" loading="lazy" onerror="retryCardImage(this)" />
      ${count > 1 ? `<span class="mission-card-count">×${count}</span>` : ""}
      <span class="mission-card-name">${escapeHtml(name)}</span>
    </button>`;
  if (!copies) return button;
  // Grupos que contam repetidas: tocar na carta soma 1 copia; o − tira uma.
  return `
    <div class="mission-card-slot">
      ${button}
      <div class="mission-card-stepper">
        <button type="button" data-card-dec="${escapeHtml(cardId)}" aria-label="Tirar uma cópia de ${escapeHtml(name)}"${owned ? "" : " disabled"}>−</button>
        <span>${count}</span>
        <button type="button" data-card-inc="${escapeHtml(cardId)}" aria-label="Somar uma cópia de ${escapeHtml(name)}">+</button>
      </div>
    </div>`;
}

function requirementHtml(req, onlyMissing) {
  const cards = onlyMissing && req.completo ? [] : req.cartas.filter((card) => !onlyMissing || !card.owned || req.copias);
  if (!cards.length) return "";
  // Grupos de "qualquer N dentre estas" ganham um titulo proprio; carta unica entra direto na grade.
  if (req.cartas.length === 1 && !req.copias) return cardThumbHtml(cards[0].id, cards[0].count, false);
  const label = req.copias
    ? `${req.quantidade} cópia${req.quantidade === 1 ? "" : "s"} (repetidas valem)`
    : req.quantidade === req.cartas.length ? "Todas estas"
      : req.quantidade === 1 ? "Qualquer uma destas" : `${req.quantidade} destas`;
  return `
    <div class="mission-group${req.completo ? " done" : ""}">
      <span class="mission-group-label">${label} · ${req.obtidas}/${req.quantidade}</span>
      <div class="mission-group-cards">${cards.map((card) => cardThumbHtml(card.id, card.count, req.copias)).join("")}</div>
    </div>`;
}

const missionCardIds = (mission) => [...new Set(mission.requisitos.flatMap((req) => req.cartas))];

function missionCardsHtml(mission, progress) {
  if (!mission.requisitos.length) {
    // Missoes de abrir pacotes nao dependem de cartas; as demais ainda nao tem lista confirmada.
    const text = /pacotes/i.test(mission.nome)
      ? "Esta missão é de abrir pacotes e não depende das cartas da coleção."
      : "A lista de cartas desta missão ainda não foi confirmada.";
    return `<p class="mission-empty">${text}</p>`;
  }
  const onlyMissing = document.getElementById("missionOnlyMissing").checked;
  const requirements = progress.requisitos.map((req) => requirementHtml(req, onlyMissing)).join("");
  return requirements || `<p class="mission-empty">${progress.completa ? "Todas as cartas desta missão já estão na sua coleção." : "Nenhuma carta para mostrar."}</p>`;
}

// Botao logo abaixo do progresso: marca todas as cartas da missao ou, se ja tem todas, desmarca.
function missionActionHtml(mission) {
  if (!mission.requisitos.length) return "";
  const allOwned = missionCardIds(mission).every((id) => countOf(id) > 0);
  return `
    <div class="mission-actions">
      <button type="button" class="${allOwned ? "danger-button" : ""}" data-${allOwned ? "unmark" : "mark"}-mission="${escapeHtml(mission.id)}">${allOwned ? "Desmarcar todas" : "Marcar todas"}</button>
    </div>`;
}

// Recompensa e o botao "Marcar todas" dividem a mesma linha; sem nenhum dos dois, a linha nao existe.
function rewardRowHtml(mission) {
  const content = rewardHtml(mission) + missionActionHtml(mission);
  return content.trim() ? `<div class="mission-reward-row">${content}</div>` : "";
}

function missionHtml(mission) {
  const progress = PocketiaMissions.missionProgress(mission, collection);
  const open = openMissionIds.has(mission.id);
  const percent = progress.total ? Math.round((progress.feitos / progress.total) * 100) : 0;
  const statusText = progress.completa
    ? "Completa"
    : progress.total
      ? `Faltam ${progress.total - progress.feitos} carta${progress.total - progress.feitos === 1 ? "" : "s"}`
      : "Sem lista de cartas";
  // As cartas so sao montadas com a missao aberta: os Cardex tem centenas de cartas cada.
  return `
    <details class="mission panel${progress.completa ? " complete" : ""}" data-mission-id="${escapeHtml(mission.id)}"${open ? " open" : ""}>
      <summary>
        <div class="mission-heading">
          <h3>${escapeHtml(mission.nome)}</h3>
          <div class="mission-tags">
            <span class="mission-badge ${escapeHtml(mission.tipo)}">${MISSION_TYPE_LABELS[mission.tipo]}</span>
            ${mission.expansao ? `<span class="mission-badge">${escapeHtml(expansionLabel(mission.expansao))}</span>` : ""}
          </div>
        </div>
        <div class="mission-progress">
          <div class="mission-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${progress.total}" aria-valuenow="${progress.feitos}"><span style="width: ${percent}%"></span></div>
          <span class="mission-progress-text">${progress.feitos}/${progress.total} · ${statusText}</span>
        </div>
        ${descriptionHtml(mission)}
        ${rewardRowHtml(mission)}
      </summary>
      <div class="mission-cards">${open ? missionCardsHtml(mission, progress) : ""}</div>
    </details>`;
}

function renderSummary(visible) {
  const done = missions.filter((mission) => PocketiaMissions.missionProgress(mission, collection).completa).length;
  const visibleText = visible.length === missions.length ? "" : ` · ${visible.length} exibida${visible.length === 1 ? "" : "s"} com os filtros`;
  const owned = ownedCount();
  document.getElementById("missionSummary").textContent =
    `${done} de ${missions.length} missões completas · ${owned} carta${owned === 1 ? "" : "s"} na coleção${visibleText}`;
}

function renderMissions() {
  // Na ordem padrao a busca prioriza missoes pelo nome; com outra ordenacao escolhida, vale a ordenacao.
  const visible = PocketiaMissions.filterMissions(orderedMissions, { ...filters, nameFirst: sortMode === "recentes" }, collection, cardsById);
  const list = document.getElementById("missionList");
  list.innerHTML = visible.length
    ? visible.map(missionHtml).join("")
    : `<p class="panel mission-empty">Nenhuma missão encontrada com estes filtros.</p>`;
  renderSummary(visible);
}

function applySort() {
  orderedMissions = PocketiaMissions.orderMissions(missions, sortMode, collection, expansionCodes);
  renderMissions();
}

// ---------- filtros ----------
function populateExpansionFilter() {
  const select = document.getElementById("missionExpansion");
  const codes = [...new Set(missions.map((mission) => mission.expansao).filter(Boolean))];
  select.insertAdjacentHTML("beforeend", codes
    .map((code) => `<option value="${escapeHtml(code)}">${escapeHtml(expansionNames.get(code.toUpperCase()) || code)}</option>`)
    .join(""));
}

// No combo de expansao a sigla vem antes do nome, numa coluna fixa como os icones de recompensa e raridade.
function expansionCodeHtml(code) {
  return `<span class="expansion-code">${escapeHtml(code)}</span>`;
}

// So entram as recompensas que alguma missao realmente tem.
function populateRewardFilter() {
  const used = new Set(missions.flatMap(PocketiaMissions.rewardTypes));
  document.getElementById("missionReward").insertAdjacentHTML("beforeend", PocketiaMissions.REWARD_TYPES
    .filter((type) => used.has(type.value))
    .map((type) => `<option value="${escapeHtml(type.value)}">${escapeHtml(type.label)}</option>`)
    .join(""));
}

// Mesma lista de raridades da tela inicial (data/rarities.json), incluindo Promo e Metalizada.
function rarityOptionsHtml(rarityOrder) {
  const catalogRarities = [...new Set([...cardsById.values()].map((card) => String(card.raridade || "").trim()).filter(Boolean))];
  return [...new Set([...rarityOrder, ...catalogRarities.sort((a, b) => a.localeCompare(b, "pt-BR"))])]
    .map((rarity) => `<option value="${escapeHtml(rarity)}">${escapeHtml(rarity)}</option>`)
    .join("");
}

// Mesmo dropdown com checkboxes da tela inicial (classes multi-dd): o <select multiple> fica oculto.
function bindMultiSelect(select, { iconsFor } = {}) {
  const title = select.getAttribute("title") || "Filtro";
  const wrapper = document.createElement("div");
  wrapper.className = "multi-dd";
  wrapper.dataset.for = select.id;

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "multi-dd-trigger";
  trigger.innerHTML = "<span></span>";

  const panel = document.createElement("div");
  panel.className = "multi-dd-panel";

  const updateLabel = () => {
    const chosen = [...select.selectedOptions].map((opt) => opt.textContent);
    trigger.querySelector("span").textContent = !chosen.length
      ? `${title}: Todos`
      : chosen.length === 1 ? `${title}: ${chosen[0]}` : `${title}: ${chosen.length} selecionados`;
  };

  [...select.options].forEach((opt, index) => {
    const id = `${select.id}-opt-${index}`;
    const label = document.createElement("label");
    label.className = "multi-dd-item";
    label.setAttribute("for", id);
    // Texto completo no title: no combo ele encolhe com reticencias quando nao cabe.
    label.title = opt.textContent;
    const icon = iconsFor ? `<span class="dd-icon-col">${iconsFor(opt.value, opt)}</span>` : "";
    label.innerHTML = `<input id="${id}" type="checkbox"${opt.selected ? " checked" : ""} />${icon}<span>${escapeHtml(opt.textContent)}</span>`;
    label.querySelector("input").addEventListener("change", (event) => {
      opt.selected = event.currentTarget.checked;
      updateLabel();
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    panel.appendChild(label);
  });

  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    const willOpen = !panel.classList.contains("open");
    document.querySelectorAll(".multi-dd-panel.open, .single-dd-panel.open").forEach((open) => open.classList.remove("open"));
    panel.classList.toggle("open", willOpen);
  });

  wrapper.append(trigger, panel);
  select.insertAdjacentElement("beforebegin", wrapper);
  select.classList.add("multi-source-hidden");
  updateLabel();
}

// Combo de escolha unica no padrao do site (classes single-dd, como "Ordenar" na tela inicial).
function bindSingleSelect(select) {
  const wrapper = document.createElement("div");
  wrapper.className = "single-dd";
  wrapper.dataset.for = select.id;

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "single-dd-trigger strong-select";
  trigger.setAttribute("aria-label", select.getAttribute("aria-label") || "");
  trigger.innerHTML = "<span></span>";

  const panel = document.createElement("div");
  panel.className = "single-dd-panel";

  const updateLabel = () => {
    trigger.querySelector("span").textContent = select.options[select.selectedIndex]?.textContent || "";
  };

  [...select.options].forEach((opt) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `single-dd-item${opt.value === select.value ? " active" : ""}`;
    item.textContent = opt.textContent;
    item.title = opt.textContent;
    item.addEventListener("click", () => {
      select.value = opt.value;
      panel.querySelectorAll(".single-dd-item").forEach((x) => x.classList.toggle("active", x === item));
      updateLabel();
      panel.classList.remove("open");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    panel.appendChild(item);
  });

  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    const willOpen = !panel.classList.contains("open");
    document.querySelectorAll(".multi-dd-panel.open, .single-dd-panel.open").forEach((open) => open.classList.remove("open"));
    panel.classList.toggle("open", willOpen);
  });

  wrapper.append(trigger, panel);
  select.insertAdjacentElement("beforebegin", wrapper);
  select.classList.add("single-source-hidden");
  updateLabel();
}

const closeDropdowns = () => document.querySelectorAll(".multi-dd-panel.open, .single-dd-panel.open").forEach((panel) => panel.classList.remove("open"));

document.addEventListener("click", (event) => {
  if (!event.target.closest(".multi-dd, .single-dd")) closeDropdowns();
  if (!event.target.closest(".mission-help")) document.querySelectorAll(".mission-help.open").forEach((help) => help.classList.remove("open"));
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeDropdowns();
});

const selectedValues = (select) => [...select.selectedOptions].map((opt) => opt.value);

// ---------- eventos da lista ----------
document.querySelector(".mission-type-switch").addEventListener("click", (event) => {
  const button = event.target.closest("[data-mission-type]");
  if (!button) return;
  filters.tipo = button.dataset.missionType;
  document.querySelectorAll("[data-mission-type]").forEach((item) => {
    item.classList.toggle("active", item === button);
    item.setAttribute("aria-pressed", String(item === button));
  });
  renderMissions();
});

[
  ["missionStatus", "status"],
  ["missionExpansion", "expansao"],
  ["missionReward", "recompensa"],
  ["missionRarity", "raridade"]
].forEach(([id, key]) => {
  document.getElementById(id).addEventListener("change", (event) => {
    filters[key] = selectedValues(event.currentTarget);
    renderMissions();
  });
});

document.getElementById("missionSort").addEventListener("change", (event) => {
  sortMode = event.currentTarget.value;
  applySort();
});

let searchTimer = 0;
document.getElementById("missionSearch").addEventListener("input", (event) => {
  clearTimeout(searchTimer);
  const value = event.currentTarget.value;
  searchTimer = setTimeout(() => {
    filters.query = value;
    renderMissions();
  }, 140);
});

document.getElementById("missionOnlyMissing").addEventListener("change", renderMissions);

document.getElementById("missionList").addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-toggle-card]")?.dataset.toggleCard;
  const inc = event.target.closest("[data-card-inc]")?.dataset.cardInc;
  const dec = event.target.closest("[data-card-dec]")?.dataset.cardDec;
  const markMission = missionsById.get(event.target.closest("[data-mark-mission]")?.dataset.markMission);
  const unmarkMission = missionsById.get(event.target.closest("[data-unmark-mission]")?.dataset.unmarkMission);
  const help = event.target.closest("[data-mission-help]")?.parentElement;
  // Os botoes ficam dentro do <summary>: sem isso o clique tambem abriria/fecharia a missao.
  if (markMission || unmarkMission || help) event.preventDefault();
  // Balao da observacao: toque abre/fecha (no celular nao ha hover).
  document.querySelectorAll(".mission-help.open").forEach((open) => { if (open !== help) open.classList.remove("open"); });
  if (help) {
    help.classList.toggle("open");
    return;
  }
  if (toggle) setCopies([[toggle, countOf(toggle) > 0 ? 0 : 1]]);
  else if (inc) setCopies([[inc, countOf(inc) + 1]]);
  else if (dec) setCopies([[dec, countOf(dec) - 1]]);
  // Marcar nao apaga copias ja informadas: so quem tem 0 passa a ter 1.
  else if (markMission) setCopies(missionCardIds(markMission).map((id) => [id, Math.max(1, countOf(id))]));
  else if (unmarkMission) {
    const ids = missionCardIds(unmarkMission);
    const message = `Desmarcar as ${ids.length} cartas desta missão? Elas saem da sua coleção, inclusive das outras missões que as usam.`;
    if (window.confirm(message)) setCopies(ids.map((id) => [id, 0]));
  }
});

// Guarda quais missoes estao abertas para o re-render nao fecha-las e monta as cartas ao abrir.
document.getElementById("missionList").addEventListener("toggle", (event) => {
  const id = event.target.dataset?.missionId;
  if (!id) return;
  if (event.target.open) {
    openMissionIds.add(id);
    const mission = missionsById.get(id);
    const container = event.target.querySelector(".mission-cards");
    if (mission && container && !container.childElementCount) {
      container.innerHTML = missionCardsHtml(mission, PocketiaMissions.missionProgress(mission, collection));
    }
  } else {
    openMissionIds.delete(id);
  }
}, true);

// Outra aba pode alterar a colecao (ex.: importacao de backup).
window.addEventListener("storage", () => {
  collection = PocketiaWorkspace.getCollection();
  if (missions.length) renderMissions();
});

async function loadMissionsPage() {
  const [loadedCards, missionsResponse, expansionsResponse, raritiesResponse] = await Promise.all([
    PocketiaWorkspace.loadCards(),
    fetch("./data/missions.json", { cache: "no-cache" }),
    fetch("./data/expansions.json", { cache: "no-cache" }),
    fetch("./data/rarities.json", { cache: "no-cache" })
  ]);
  if (!missionsResponse.ok) throw new Error("Nao foi possivel carregar as missoes.");
  cardsById = new Map(loadedCards.map((card) => [String(card.id), card]));
  missions = PocketiaMissions.normalizeMissions(await missionsResponse.json());
  if (expansionsResponse.ok) {
    const data = await expansionsResponse.json();
    expansionCodes = (data?.expansions || []).map((item) => String(item.code));
    expansionNames = new Map((data?.expansions || []).map((item) => [String(item.code).toUpperCase(), String(item.name)]));
    // Missoes da serie inteira (expansao "A", "B", "C") entram logo depois da ultima colecao da serie.
    for (const serie of ["A", "B", "C"]) {
      const last = expansionCodes.map((code) => code.toUpperCase()).findLastIndex((code) => code.startsWith(serie) && code !== serie);
      if (last >= 0 && !expansionCodes.includes(serie)) expansionCodes.splice(last + 1, 0, serie);
      expansionNames.set(serie, `Série ${serie}`);
    }
    // Ordem padrao: mais nova no topo; o filtro de expansao segue a mesma ordem.
    missions = PocketiaMissions.sortMissions(missions, expansionCodes);
  }
  missionsById = new Map(missions.map((mission) => [mission.id, mission]));
  const rarityOrder = raritiesResponse.ok ? (await raritiesResponse.json())?.rarities || [] : [];
  populateExpansionFilter();
  populateRewardFilter();
  document.getElementById("missionRarity").innerHTML = rarityOptionsHtml(rarityOrder);
  bindMultiSelect(document.getElementById("missionExpansion"), { iconsFor: expansionCodeHtml });
  bindMultiSelect(document.getElementById("missionStatus"));
  bindMultiSelect(document.getElementById("missionReward"), { iconsFor: rewardIconHtml });
  bindMultiSelect(document.getElementById("missionRarity"), { iconsFor: rarityIconsHtml });
  bindSingleSelect(document.getElementById("missionSort"));
  applySort();
}

loadMissionsPage().catch((error) => {
  document.getElementById("missionSummary").textContent = error.message || "Nao foi possivel carregar as missoes.";
});
