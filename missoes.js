const CARD_BACK_SRC = "./assets/cards/pokemon_pocket_card_back.webp";
const MISSION_TYPE_LABELS = { tematica: "Temática", secreta: "Secreta" };
// Icones originais dos itens (Serebii); emblemas, icones, capas e cartas sao especificos e usam um simbolo.
const REWARD_ICON_DIR = "./assets/rewards";
const REWARD_ICONS = {
  "ampulheta-misteriosa": "wonderhourglass",
  "ampulheta-pacote": "packhourglass",
  "tiquete-loja": "shopticket",
  "tiquete-emblema": "emblemticket"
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

// "Colete: Espeon; Umbreon" -> rotulo em negrito, no mesmo estilo de "Recompensa:".
function descriptionHtml(text) {
  if (!text) return "";
  const match = text.match(/^([^:]{1,25}):\s*(.*)$/s);
  const body = match
    ? `<span class="mission-field-label">${escapeHtml(match[1])}:</span> ${escapeHtml(match[2])}`
    : escapeHtml(text);
  return `<p class="mission-description">${body}</p>`;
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
let expansionNames = new Map();
let collection = new Set(PocketiaWorkspace.getCollection());
const openMissionIds = new Set();
const filters = { tipo: "todas", status: [], expansao: [], recompensa: [], raridade: [], query: "" };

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

function cardThumbHtml(cardId, owned) {
  const card = cardsById.get(cardId);
  const name = card?.nome || cardId.toUpperCase();
  const label = `${name} [${cardId.toUpperCase()}] — ${owned ? "você possui" : "faltando"}`;
  return `
    <button type="button" class="mission-card${owned ? " owned" : ""}" data-toggle-card="${escapeHtml(cardId)}" aria-pressed="${owned}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
      <img src="${escapeHtml(card?.thumbLocal || card?.imageLocal || CARD_BACK_SRC)}" alt="" loading="lazy" onerror="this.onerror=null; this.src='${CARD_BACK_SRC}'" />
      <span class="mission-card-name">${escapeHtml(name)}</span>
    </button>`;
}

function requirementHtml(req, onlyMissing) {
  const cards = onlyMissing && req.completo ? [] : req.cartas.filter((card) => !onlyMissing || !card.owned);
  if (!cards.length) return "";
  // Grupos de "qualquer N dentre estas" ganham um titulo proprio; carta unica entra direto na grade.
  if (req.cartas.length === 1 && !req.copias) return cardThumbHtml(cards[0].id, cards[0].owned);
  const label = req.copias
    ? `${req.copias} cópia${req.copias === 1 ? "" : "s"} (repetidas valem; o app conta só se você tem a carta)`
    : req.quantidade === 1 ? "Qualquer uma destas" : `${req.quantidade} destas`;
  return `
    <div class="mission-group${req.completo ? " done" : ""}">
      <span class="mission-group-label">${label} · ${req.obtidas}/${req.quantidade}</span>
      <div class="mission-group-cards">${cards.map((card) => cardThumbHtml(card.id, card.owned)).join("")}</div>
    </div>`;
}

function missionHtml(mission) {
  const progress = PocketiaMissions.missionProgress(mission, collection);
  const onlyMissing = document.getElementById("missionOnlyMissing").checked;
  const percent = progress.total ? Math.round((progress.feitos / progress.total) * 100) : 0;
  const requirements = progress.requisitos.map((req) => requirementHtml(req, onlyMissing)).join("");
  const statusText = progress.completa
    ? "Completa"
    : progress.total
      ? `Faltam ${progress.total - progress.feitos} carta${progress.total - progress.feitos === 1 ? "" : "s"}`
      : "Sem lista de cartas";
  return `
    <details class="mission panel${progress.completa ? " complete" : ""}" data-mission-id="${escapeHtml(mission.id)}"${openMissionIds.has(mission.id) ? " open" : ""}>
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
        ${descriptionHtml(mission.descricao)}
        ${rewardHtml(mission)}
      </summary>
      ${mission.observacao ? `<p class="mission-note">${escapeHtml(mission.observacao)}</p>` : ""}
      <div class="mission-cards">${requirements || `<p class="mission-empty">${progress.completa ? "Todas as cartas desta missão já estão na sua coleção." : "Nenhuma carta para mostrar."}</p>`}</div>
    </details>`;
}

function renderSummary(visible) {
  const done = missions.filter((mission) => PocketiaMissions.missionProgress(mission, collection).completa).length;
  const visibleText = visible.length === missions.length ? "" : ` · ${visible.length} exibida${visible.length === 1 ? "" : "s"} com os filtros`;
  document.getElementById("missionSummary").textContent =
    `${done} de ${missions.length} missões completas · ${collection.size} carta${collection.size === 1 ? "" : "s"} na coleção${visibleText}`;
}

function renderMissions() {
  const visible = PocketiaMissions.filterMissions(missions, filters, collection, cardsById);
  const list = document.getElementById("missionList");
  list.innerHTML = visible.length
    ? visible.map(missionHtml).join("")
    : `<p class="panel mission-empty">Nenhuma missão encontrada com estes filtros.</p>`;
  renderSummary(visible);
}

function toggleCard(cardId) {
  if (collection.has(cardId)) collection.delete(cardId);
  else collection.add(cardId);
  if (!PocketiaWorkspace.saveCollection([...collection])) {
    alert("O navegador não permitiu salvar a coleção.");
  }
  renderMissions();
}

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
function populateRarityFilter(rarityOrder) {
  const catalogRarities = [...new Set([...cardsById.values()].map((card) => String(card.raridade || "").trim()).filter(Boolean))];
  const ordered = [...new Set([...rarityOrder, ...catalogRarities.sort((a, b) => a.localeCompare(b, "pt-BR"))])];
  document.getElementById("missionRarity").insertAdjacentHTML("beforeend", ordered
    .map((rarity) => `<option value="${escapeHtml(rarity)}">${escapeHtml(rarity)}</option>`)
    .join(""));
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
    const icon = iconsFor ? `<span class="dd-icon-col">${iconsFor(opt.value)}</span>` : "";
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
    document.querySelectorAll(".multi-dd-panel.open").forEach((open) => open.classList.remove("open"));
    panel.classList.toggle("open", willOpen);
  });

  wrapper.append(trigger, panel);
  select.insertAdjacentElement("beforebegin", wrapper);
  select.classList.add("multi-source-hidden");
  updateLabel();
}

document.addEventListener("click", (event) => {
  if (!event.target.closest(".multi-dd")) {
    document.querySelectorAll(".multi-dd-panel.open").forEach((panel) => panel.classList.remove("open"));
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") document.querySelectorAll(".multi-dd-panel.open").forEach((panel) => panel.classList.remove("open"));
});

const selectedValues = (select) => [...select.selectedOptions].map((opt) => opt.value);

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
  const cardButton = event.target.closest("[data-toggle-card]");
  if (cardButton) toggleCard(cardButton.dataset.toggleCard);
});

// Guarda quais missoes estao abertas para o re-render nao fecha-las.
document.getElementById("missionList").addEventListener("toggle", (event) => {
  const id = event.target.dataset?.missionId;
  if (!id) return;
  if (event.target.open) openMissionIds.add(id);
  else openMissionIds.delete(id);
}, true);

// Outra aba pode alterar a colecao (ex.: importacao de backup).
window.addEventListener("storage", () => {
  collection = new Set(PocketiaWorkspace.getCollection());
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
    expansionNames = new Map((data?.expansions || []).map((item) => [String(item.code).toUpperCase(), String(item.name)]));
    // Mais nova no topo; o filtro de expansao segue a mesma ordem.
    missions = PocketiaMissions.sortMissions(missions, (data?.expansions || []).map((item) => item.code));
  }
  const rarityOrder = raritiesResponse.ok ? (await raritiesResponse.json())?.rarities || [] : [];
  populateExpansionFilter();
  populateRewardFilter();
  populateRarityFilter(rarityOrder);
  bindMultiSelect(document.getElementById("missionExpansion"), { iconsFor: expansionCodeHtml });
  bindMultiSelect(document.getElementById("missionStatus"));
  bindMultiSelect(document.getElementById("missionReward"), { iconsFor: rewardIconHtml });
  bindMultiSelect(document.getElementById("missionRarity"), { iconsFor: rarityIconsHtml });
  renderMissions();
}

loadMissionsPage().catch((error) => {
  document.getElementById("missionSummary").textContent = error.message || "Nao foi possivel carregar as missoes.";
});
