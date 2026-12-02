(() => {
  const GITHUB_OWNER = "vinigm";
  const GITHUB_REPO = "discografias";
  const GITHUB_BRANCH = "main";
  const PROGRESS_PATH = "data/progress.json";

  const ALBUM_RATINGS_V2_KEY = "discografias:album-ratings:v2";
  const LEGACY_ALBUM_RATINGS_V1_KEY = "discografias:album-ratings:v1";
  const LEGACY_TRACK_RATINGS_KEY = "discografias:ratings:v1";
  const MIGRATED_100_KEY = "discografias:migrated-100:v1";
  const STATUS_STORAGE_KEY = "discografias:status:v1";
  const GH_TOKEN_STORAGE_KEY = "discografias:gh-token:v1";

  let albumsCatalog = [];
  let remoteProgress = { updatedAt: null, ratings: {}, statuses: {} };
  let savedAlbumRatings = loadStorageObject(ALBUM_RATINGS_V2_KEY);
  let savedStatuses = loadStorageObject(STATUS_STORAGE_KEY);
  let isSavingToGitHub = false;

  let currentFilter = "all";
  const selectedScoreBuckets = new Set();
  let currentQuery = "";
  let currentGenre = "all";
  let showEmptyDecades = true;
  const selectedBands = new Set();
  let bandSidebarQuery = "";

  const SCORE_BUCKETS = [
    { id: "0-10", label: "0–10", min: 0, max: 9 },
    { id: "10-20", label: "10–20", min: 10, max: 19 },
    { id: "20-30", label: "20–30", min: 20, max: 29 },
    { id: "30-40", label: "30–40", min: 30, max: 39 },
    { id: "40-50", label: "40–50", min: 40, max: 49 },
    { id: "50-60", label: "50–60", min: 50, max: 59 },
    { id: "60-70", label: "60–70", min: 60, max: 69 },
    { id: "70-80", label: "70–80", min: 70, max: 79 },
    { id: "80-90", label: "80–90", min: 80, max: 89 },
    { id: "90-100", label: "90–100", min: 90, max: 100 },
  ];

  const TIMELINE_START_YEAR = 1900;
  const TIMELINE_END_YEAR = 2026;

  function loadStorageObject(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveStorageObject(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  function getGitHubToken() {
    try {
      return (localStorage.getItem(GH_TOKEN_STORAGE_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function setGitHubToken(token) {
    try {
      const trimmed = String(token || "").trim();
      if (trimmed) {
        localStorage.setItem(GH_TOKEN_STORAGE_KEY, trimmed);
      } else {
        localStorage.removeItem(GH_TOKEN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function migrateOldRatingsTo100() {
    try {
      if (localStorage.getItem(MIGRATED_100_KEY) === "1") return;
    } catch {
      return;
    }

    const legacyAlbum = loadStorageObject(LEGACY_ALBUM_RATINGS_V1_KEY);
    const legacyTracks = loadStorageObject(LEGACY_TRACK_RATINGS_KEY);
    let changed = false;

    for (const album of albumsCatalog) {
      if (Object.prototype.hasOwnProperty.call(savedAlbumRatings, album.id)) continue;

      let oldScore = null;
      if (Object.prototype.hasOwnProperty.call(legacyAlbum, album.id)) {
        const v = legacyAlbum[album.id];
        if (typeof v === "number" && Number.isFinite(v)) oldScore = v;
      } else if (legacyTracks[album.id] && typeof legacyTracks[album.id] === "object") {
        let sum = 0;
        let count = 0;
        for (const val of Object.values(legacyTracks[album.id])) {
          if (typeof val === "number" && Number.isFinite(val)) {
            sum += val;
            count += 1;
          }
        }
        if (count > 0) oldScore = sum / count;
      }

      if (typeof oldScore === "number") {
        const scaled = oldScore <= 10 ? Math.round(oldScore * 10) : Math.round(oldScore);
        savedAlbumRatings[album.id] = Math.min(100, Math.max(0, scaled));
        changed = true;
      }
    }

    if (changed) {
      saveStorageObject(ALBUM_RATINGS_V2_KEY, savedAlbumRatings);
    }

    try {
      localStorage.setItem(MIGRATED_100_KEY, "1");
    } catch {
      // Ignore
    }
  }

  function getDefaultAlbumStatus(album) {
    if (album.status === "listening" || album.status === "want" || album.status === "listened") {
      return album.status;
    }
    return "listened";
  }

  function getAlbumStatus(album) {
    if (typeof getAlbumRating(album) === "number") {
      return "listened";
    }
    if (Object.prototype.hasOwnProperty.call(savedStatuses, album.id)) {
      const s = savedStatuses[album.id];
      if (s === "listened" || s === "listening" || s === "want") return s;
    }
    if (remoteProgress.statuses && Object.prototype.hasOwnProperty.call(remoteProgress.statuses, album.id)) {
      const s = remoteProgress.statuses[album.id];
      if (s === "listened" || s === "listening" || s === "want") return s;
    }
    return getDefaultAlbumStatus(album);
  }

  function getStatusLabel(status) {
    if (status === "listening") return "Ouvindo agora";
    if (status === "want") return "Quero ouvir";
    return "Escutado";
  }

  function setAlbumStatus(albumId, status) {
    savedStatuses[albumId] = status;
    saveStorageObject(STATUS_STORAGE_KEY, savedStatuses);
    updateDirtyIndicator();
  }

  function getAlbumRating(album) {
    if (Object.prototype.hasOwnProperty.call(savedAlbumRatings, album.id)) {
      const val = savedAlbumRatings[album.id];
      return typeof val === "number" ? val : null;
    }
    if (remoteProgress.ratings && Object.prototype.hasOwnProperty.call(remoteProgress.ratings, album.id)) {
      const val = remoteProgress.ratings[album.id];
      return typeof val === "number" ? val : null;
    }
    if (typeof album.rating === "number") {
      return album.rating <= 10 ? Math.round(album.rating * 10) : Math.round(album.rating);
    }
    return null;
  }

  function setAlbumRating(albumId, value) {
    savedAlbumRatings[albumId] = value;
    saveStorageObject(ALBUM_RATINGS_V2_KEY, savedAlbumRatings);
    if (typeof value === "number") {
      savedStatuses[albumId] = "listened";
      saveStorageObject(STATUS_STORAGE_KEY, savedStatuses);
    }
    updateDirtyIndicator();
  }

  function clearAlbumRating(albumId) {
    savedAlbumRatings[albumId] = null;
    saveStorageObject(ALBUM_RATINGS_V2_KEY, savedAlbumRatings);
    updateDirtyIndicator();
  }

  function parseRatingInput(raw) {
    const trimmed = String(raw).trim().replace(",", ".");
    if (trimmed === "") return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return undefined;
    const clamped = Math.min(100, Math.max(0, num));
    return Math.round(clamped);
  }

  function formatRating(value) {
    if (value === null || value === undefined) return "";
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  function getScoreBucketId(rating) {
    if (typeof rating !== "number" || !Number.isFinite(rating)) return null;
    for (const b of SCORE_BUCKETS) {
      if (rating >= b.min && rating <= b.max) return b.id;
    }
    return null;
  }

  function matchesScoreFilter(album) {
    if (selectedScoreBuckets.size === 0) return true;
    const bucketId = getScoreBucketId(getAlbumRating(album));
    return bucketId !== null && selectedScoreBuckets.has(bucketId);
  }

  function getScoreFilterLabel() {
    if (selectedScoreBuckets.size === 0) return "";
    const labels = SCORE_BUCKETS.filter((b) => selectedScoreBuckets.has(b.id)).map((b) => b.label);
    return `nota ${labels.join(", ")}`;
  }

  function renderScoreRuler(scopedAlbums, onChange) {
    const bar = document.getElementById("score-ruler");
    if (!bar) return;

    const counts = new Map();
    SCORE_BUCKETS.forEach((b) => counts.set(b.id, 0));
    for (const album of scopedAlbums) {
      const bucketId = getScoreBucketId(getAlbumRating(album));
      if (bucketId !== null) {
        counts.set(bucketId, (counts.get(bucketId) || 0) + 1);
      }
    }

    bar.innerHTML = '<span class="score-ruler-label">Nota</span>';

    SCORE_BUCKETS.forEach((bucket) => {
      const count = counts.get(bucket.id) || 0;
      const selected = selectedScoreBuckets.has(bucket.id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `score-chip${count > 0 ? " has-albums" : ""}${selected ? " is-selected" : ""}`;
      btn.setAttribute("aria-pressed", String(selected));
      btn.innerHTML = `${escapeHtml(bucket.label)}${
        count > 0 ? `<span class="score-chip-count">${count}</span>` : ""
      }`;
      btn.addEventListener("click", () => {
        if (selectedScoreBuckets.has(bucket.id)) {
          selectedScoreBuckets.delete(bucket.id);
        } else {
          selectedScoreBuckets.add(bucket.id);
        }
        onChange();
      });
      bar.appendChild(btn);
    });

    if (selectedScoreBuckets.size > 0) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "score-clear-btn";
      clearBtn.textContent = "Limpar notas";
      clearBtn.addEventListener("click", () => {
        selectedScoreBuckets.clear();
        onChange();
      });
      bar.appendChild(clearBtn);
    }
  }

  function computeAlbumScore(album) {
    const rating = getAlbumRating(album);
    return {
      average: rating,
      totalCount: (album.tracks || []).length,
    };
  }

  function buildProgressPayload() {
    const ratings = {};
    const statuses = {};
    for (const album of albumsCatalog) {
      const rating = getAlbumRating(album);
      if (typeof rating === "number") {
        ratings[album.id] = rating;
      }
      const status = getAlbumStatus(album);
      if (status !== getDefaultAlbumStatus(album)) {
        statuses[album.id] = status;
      }
    }
    return {
      updatedAt: new Date().toISOString(),
      ratings,
      statuses,
    };
  }

  function hasUnsavedChanges() {
    const remoteRatings = remoteProgress.ratings || {};
    const remoteStatuses = remoteProgress.statuses || {};
    for (const album of albumsCatalog) {
      const currentRating = getAlbumRating(album);
      const savedRemoteRating =
        Object.prototype.hasOwnProperty.call(remoteRatings, album.id) &&
        typeof remoteRatings[album.id] === "number"
          ? remoteRatings[album.id]
          : null;
      if (currentRating !== savedRemoteRating) return true;

      const currentStatus = getAlbumStatus(album);
      const savedRemoteStatus = Object.prototype.hasOwnProperty.call(remoteStatuses, album.id)
        ? remoteStatuses[album.id]
        : getDefaultAlbumStatus(album);
      if (currentStatus !== savedRemoteStatus) return true;
    }
    return false;
  }

  function updateDirtyIndicator() {
    const dot = document.getElementById("nav-save-dot");
    if (!dot) return;
    dot.hidden = !hasUnsavedChanges();
  }

  function toBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function ensureTokenModal() {
    let backdrop = document.getElementById("gh-token-modal");
    if (backdrop) return backdrop;

    backdrop = document.createElement("div");
    backdrop.id = "gh-token-modal";
    backdrop.className = "modal-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="gh-modal-title">
        <h2 id="gh-modal-title" class="modal-title">Salvar direto no GitHub</h2>
        <p class="modal-desc">
          Cole um Personal Access Token do GitHub com permissão de <strong>Contents (Read and write)</strong> no repositório <code>${GITHUB_OWNER}/${GITHUB_REPO}</code>. Ele fica salvo apenas neste navegador.
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Criar token &rarr;</a>
        </p>
        <input
          type="password"
          id="gh-token-input"
          class="modal-input"
          placeholder="github_pat_..."
          autocomplete="off"
        >
        <p id="gh-modal-error" class="modal-error" hidden></p>
        <div class="modal-actions">
          <button type="button" id="gh-token-remove" class="btn-subtle" hidden>Remover token</button>
          <div class="modal-actions-right">
            <button type="button" id="gh-modal-cancel" class="btn-subtle">Cancelar</button>
            <button type="button" id="gh-modal-confirm" class="btn-save">Salvar</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) backdrop.hidden = true;
    });

    backdrop.querySelector("#gh-modal-cancel").addEventListener("click", () => {
      backdrop.hidden = true;
    });

    backdrop.querySelector("#gh-token-remove").addEventListener("click", () => {
      setGitHubToken("");
      backdrop.querySelector("#gh-token-input").value = "";
      backdrop.querySelector("#gh-token-remove").hidden = true;
      backdrop.hidden = true;
    });

    return backdrop;
  }

  function openTokenModal({ errorMessage = "", triggerSaveAfter = false, triggerBtn = null } = {}) {
    const backdrop = ensureTokenModal();
    const input = backdrop.querySelector("#gh-token-input");
    const errEl = backdrop.querySelector("#gh-modal-error");
    const removeBtn = backdrop.querySelector("#gh-token-remove");
    const confirmBtn = backdrop.querySelector("#gh-modal-confirm");

    const existingToken = getGitHubToken();
    input.value = existingToken;
    removeBtn.hidden = !existingToken;

    if (errorMessage) {
      errEl.textContent = errorMessage;
      errEl.hidden = false;
    } else {
      errEl.hidden = true;
    }

    confirmBtn.onclick = async () => {
      const val = input.value.trim();
      if (!val) {
        errEl.textContent = "Cole um token válido do GitHub.";
        errEl.hidden = false;
        return;
      }
      setGitHubToken(val);
      backdrop.hidden = true;
      if (triggerSaveAfter) {
        await saveProgressToGitHub(triggerBtn);
      }
    };

    backdrop.hidden = false;
    input.focus();
    input.select();
  }

  async function saveProgressToGitHub(triggerBtn = null) {
    if (isSavingToGitHub) return;

    const token = getGitHubToken();
    if (!token) {
      openTokenModal({ triggerSaveAfter: true, triggerBtn });
      return;
    }

    const navBtn = document.getElementById("nav-save-btn");
    const buttons = [navBtn, triggerBtn].filter(Boolean);

    isSavingToGitHub = true;
    buttons.forEach((btn) => {
      btn.disabled = true;
      btn.dataset.originalLabel = btn.dataset.originalLabel || btn.textContent.trim();
      btn.textContent = "Salvando...";
    });

    const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${PROGRESS_PATH}`;
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    try {
      let sha = undefined;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(GITHUB_BRANCH)}`, {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });

      if (getRes.status === 401 || getRes.status === 403) {
        throw new Error("AUTH_ERROR");
      }
      if (getRes.ok) {
        const meta = await getRes.json();
        sha = meta.sha;
      }

      const payload = buildProgressPayload();
      const jsonText = JSON.stringify(payload, null, 2) + "\n";

      const putBody = {
        message: "Atualizar notas e status dos albuns",
        content: toBase64Utf8(jsonText),
        branch: GITHUB_BRANCH,
      };
      if (sha) putBody.sha = sha;

      const putRes = await fetch(apiUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify(putBody),
      });

      if (putRes.status === 401 || putRes.status === 403) {
        throw new Error("AUTH_ERROR");
      }
      if (!putRes.ok) {
        const errBody = await putRes.text();
        throw new Error(`HTTP ${putRes.status}: ${errBody}`);
      }

      remoteProgress = payload;
      updateDirtyIndicator();

      buttons.forEach((btn) => {
        btn.disabled = false;
        btn.classList.add("is-saved");
        btn.textContent = "Salvo!";
      });

      setTimeout(() => {
        restoreSaveButtons(buttons);
      }, 2200);
    } catch (error) {
      console.error(error);
      restoreSaveButtons(buttons);
      if (error && error.message === "AUTH_ERROR") {
        openTokenModal({
          errorMessage: "Token inválido ou sem permissão de escrita em Contents neste repositório.",
          triggerSaveAfter: true,
          triggerBtn,
        });
      } else {
        buttons.forEach((btn) => {
          btn.classList.add("is-error");
          btn.textContent = "Erro ao salvar";
        });
        setTimeout(() => {
          buttons.forEach((btn) => btn.classList.remove("is-error"));
          restoreSaveButtons(buttons);
        }, 2500);
      }
    } finally {
      isSavingToGitHub = false;
    }
  }

  function restoreSaveButtons(buttons) {
    buttons.forEach((btn) => {
      btn.disabled = false;
      btn.classList.remove("is-saved");
      if (btn.id === "nav-save-btn") {
        btn.innerHTML = `<span id="nav-save-dot" class="save-dot"${hasUnsavedChanges() ? "" : " hidden"}></span>Salvar`;
      } else {
        btn.textContent = "Salvar";
      }
    });
  }

  function setupGlobalSaveControls() {
    const nav = document.querySelector(".site-nav");
    if (nav && !document.getElementById("nav-save-btn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "nav-save-btn";
      btn.className = "nav-save-btn";
      btn.title = "Salvar notas e status no GitHub";
      btn.innerHTML = `<span id="nav-save-dot" class="save-dot"${hasUnsavedChanges() ? "" : " hidden"}></span>Salvar`;
      btn.addEventListener("click", () => saveProgressToGitHub(null));
      nav.appendChild(btn);
    }

    const footerInner = document.querySelector(".footer-inner");
    if (footerInner && !document.getElementById("footer-token-btn")) {
      const tokenBtn = document.createElement("button");
      tokenBtn.type = "button";
      tokenBtn.id = "footer-token-btn";
      tokenBtn.className = "footer-token-btn";
      tokenBtn.textContent = "Configurar token GitHub";
      tokenBtn.addEventListener("click", () => openTokenModal({ triggerSaveAfter: false }));
      footerInner.appendChild(tokenBtn);
    }
  }

  function computeTotalMinutes(tracks) {
    let totalSeconds = 0;
    for (const track of tracks) {
      const parts = String(track.duration || "").split(":").map(Number);
      if (parts.length === 2 && parts.every(Number.isFinite)) {
        totalSeconds += parts[0] * 60 + parts[1];
      }
    }
    return Math.round(totalSeconds / 60);
  }

  function getArtistLetter(artist) {
    const clean = String(artist || "")
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const first = clean.charAt(0).toUpperCase();
    return /^[A-Z]$/.test(first) ? first : "#";
  }

  function buildExportCatalog() {
    return albumsCatalog.map((album) => ({
      ...album,
      status: getAlbumStatus(album),
      rating: getAlbumRating(album),
    }));
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderAlbumCard(album) {
    const card = document.createElement("article");
    card.className = "album-card";
    card.dataset.albumId = album.id;

    const totalMinutes = computeTotalMinutes(album.tracks);
    const metaParts = [
      album.year,
      album.genre,
      `${album.tracks.length} faixas`,
      totalMinutes > 0 ? `${totalMinutes} min` : null,
    ].filter(Boolean);

    const status = getAlbumStatus(album);
    const currentRating = getAlbumRating(album);
    const formattedRating = formatRating(currentRating);

    const tracksMarkup = album.tracks
      .map(
        (track) => `
          <li class="track-row">
            <span class="track-num">${track.number}</span>
            <span class="track-title" title="${escapeHtml(track.title)}">${escapeHtml(track.title)}</span>
            <span class="track-duration">${escapeHtml(track.duration)}</span>
          </li>
        `
      )
      .join("");

    card.innerHTML = `
      <div class="album-sidebar">
        <div class="cover-wrap">
          <img
            src="${escapeHtml(album.cover)}"
            alt="Capa do álbum ${escapeHtml(album.title)} de ${escapeHtml(album.artist)}"
            class="album-cover"
            loading="lazy"
          >
        </div>

        <div class="album-meta">
          <h2 class="album-title">${escapeHtml(album.title)}</h2>
          <p class="album-artist">${escapeHtml(album.artist)}</p>
          <p class="album-details">${escapeHtml(metaParts.join(" · "))}</p>
        </div>

        <div class="status-toggle" role="group" aria-label="Status do álbum">
          <button type="button" class="status-btn${status === "listened" ? " active" : ""}" data-status-value="listened">Escutado</button>
          <button type="button" class="status-btn${status === "listening" ? " active" : ""}" data-status-value="listening">Ouvindo</button>
          <button type="button" class="status-btn${status === "want" ? " active" : ""}" data-status-value="want">Quero ouvir</button>
        </div>

        <div class="score-box">
          <div class="score-label-group">
            <label class="score-label" for="rating-${escapeHtml(album.id)}">Nota do álbum</label>
            <span class="score-progress">de 0 a 100</span>
          </div>
          <div class="score-value">
            <input
              id="rating-${escapeHtml(album.id)}"
              type="text"
              inputmode="numeric"
              class="album-rating-input${formattedRating !== "" ? " has-value" : ""}"
              value="${formattedRating}"
              placeholder="—"
              aria-label="Nota de 0 a 100 para o álbum ${escapeHtml(album.title)}"
            >
            <span class="score-scale">/ 100</span>
          </div>
        </div>
      </div>

      <div class="tracklist-panel">
        <div class="tracklist-header">
          <span class="col-num">#</span>
          <span class="col-title">Música</span>
          <span class="col-duration">Duração</span>
        </div>

        <ol class="tracklist">
          ${tracksMarkup}
        </ol>

        <div class="card-toolbar">
          <span class="save-hint" data-save-hint>Clique em Salvar para sincronizar no GitHub</span>
          <div class="toolbar-actions">
            <button type="button" class="btn-subtle" data-action="clear-ratings">Limpar nota</button>
            <button type="button" class="btn-save" data-action="save-github">Salvar</button>
          </div>
        </div>
      </div>
    `;

    const saveHintEl = card.querySelector("[data-save-hint]");
    let saveTimer = null;

    function flashSaved(msg = "Alteração pronta — clique em Salvar") {
      saveHintEl.textContent = msg;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveHintEl.textContent = "Clique em Salvar para sincronizar no GitHub";
      }, 2200);
    }

    function syncStatusButtons(statusValue) {
      card.querySelectorAll(".status-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.statusValue === statusValue);
      });
      const eyebrowEl = document.querySelector(".section-intro .eyebrow");
      const params = new URLSearchParams(window.location.search);
      if (eyebrowEl && params.get("album")) {
        eyebrowEl.textContent = getStatusLabel(statusValue);
      }
    }

    card.querySelectorAll(".status-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextStatus = btn.dataset.statusValue;
        if (typeof getAlbumRating(album) === "number" && nextStatus !== "listened") {
          flashSaved('Álbuns com nota ficam em "Escutado" — limpe a nota para alterar');
          return;
        }
        setAlbumStatus(album.id, nextStatus);
        syncStatusButtons(nextStatus);
        flashSaved(`Marcado como "${getStatusLabel(nextStatus)}"`);
      });
    });

    const ratingInput = card.querySelector(".album-rating-input");
    if (ratingInput) {
      ratingInput.addEventListener("input", () => {
        const parsed = parseRatingInput(ratingInput.value);
        if (parsed === undefined) return;
        setAlbumRating(album.id, parsed);
        ratingInput.classList.toggle("has-value", parsed !== null);
        if (typeof parsed === "number") {
          syncStatusButtons("listened");
        }
        flashSaved();
      });

      ratingInput.addEventListener("blur", () => {
        const parsed = parseRatingInput(ratingInput.value);
        if (parsed === undefined) {
          const current = getAlbumRating(album);
          ratingInput.value = formatRating(current);
          ratingInput.classList.toggle("has-value", current !== null);
          return;
        }
        setAlbumRating(album.id, parsed);
        ratingInput.value = formatRating(parsed);
        ratingInput.classList.toggle("has-value", parsed !== null);
        if (typeof parsed === "number") {
          syncStatusButtons("listened");
        }
      });

      ratingInput.addEventListener("keydown", (event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const parsed = parseRatingInput(ratingInput.value);
          const base = typeof parsed === "number" ? parsed : 0;
          const step = event.shiftKey ? 5 : 1;
          const delta = event.key === "ArrowUp" ? step : -step;
          const next = Math.min(100, Math.max(0, base + delta));
          ratingInput.value = formatRating(next);
          setAlbumRating(album.id, next);
          ratingInput.classList.add("has-value");
          syncStatusButtons("listened");
          flashSaved();
        } else if (event.key === "Enter") {
          ratingInput.blur();
        }
      });
    }

    const saveBtn = card.querySelector('[data-action="save-github"]');
    if (saveBtn) {
      saveBtn.addEventListener("click", () => saveProgressToGitHub(saveBtn));
    }

    const clearBtn = card.querySelector('[data-action="clear-ratings"]');
    clearBtn.addEventListener("click", () => {
      if (getAlbumRating(album) === null) return;
      if (!window.confirm(`Limpar a nota de "${album.title}"?`)) return;

      clearAlbumRating(album.id);
      if (ratingInput) {
        ratingInput.value = "";
        ratingInput.classList.remove("has-value");
      }
      saveHintEl.textContent = "Nota limpa";
    });

    return card;
  }

  function renderListeningPage() {
    const container = document.getElementById("featured-album");
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("album");
    const introSection = document.querySelector(".section-intro");

    if (requestedId) {
      const targetAlbum = albumsCatalog.find((a) => a.id === requestedId);
      if (!targetAlbum) {
        container.innerHTML = '<p class="empty-state">Álbum não encontrado.</p>';
        return;
      }

      if (introSection) {
        const statusLabel = getStatusLabel(getAlbumStatus(targetAlbum));
        introSection.innerHTML = `
          <div class="intro-top-row">
            <span class="eyebrow">${escapeHtml(statusLabel)}</span>
            <a href="albuns.html" class="back-link">&larr; Voltar para Álbuns</a>
          </div>
          <p class="section-subtitle">Dê uma nota de 0 a 100 para o álbum — marque como <strong>Ouvindo</strong> para manter na página Ouvindo agora.</p>
        `;
      }
      document.title = `${targetAlbum.title} — ${targetAlbum.artist} · Discografias`;
      container.innerHTML = "";
      container.appendChild(renderAlbumCard(targetAlbum));
      return;
    }

    const listeningAlbums = albumsCatalog.filter((a) => getAlbumStatus(a) === "listening");

    if (introSection) {
      const countText =
        listeningAlbums.length > 0
          ? `${listeningAlbums.length} ${
              listeningAlbums.length === 1 ? "álbum na fila" : "álbuns na fila"
            } · dê uma nota de 0 a 100 para o álbum e marque como Escutado ao finalizar.`
          : 'Nenhum álbum marcado como "Ouvindo agora".';
      introSection.innerHTML = `
        <span class="eyebrow">Ouvindo agora</span>
        <p class="section-subtitle">${countText}</p>
      `;
    }

    container.innerHTML = "";
    if (listeningAlbums.length === 0) {
      container.innerHTML = `
        <p class="empty-state">
          Nenhum álbum em "Ouvindo agora". Abra qualquer álbum em <a href="albuns.html" style="color: var(--accent); font-weight: 500; text-decoration: none;">Álbuns</a> e clique em <strong>Ouvindo</strong> para colocá-lo aqui.
        </p>
      `;
      return;
    }

    listeningAlbums.forEach((album) => {
      container.appendChild(renderAlbumCard(album));
    });
  }

  function renderDashboardPage() {
    const bigNumbersEl = document.getElementById("big-numbers");
    const subtitleEl = document.getElementById("dashboard-subtitle");
    const shortcutEl = document.getElementById("now-playing-shortcut");
    const genreListEl = document.getElementById("genre-rankings");
    const bandListEl = document.getElementById("band-rankings");
    const stylesBadgeEl = document.getElementById("styles-count-badge");
    const bandsBadgeEl = document.getElementById("bands-count-badge");
    const topAlbumsSection = document.getElementById("top-albums-section");
    const topAlbumsListEl = document.getElementById("top-albums-list");
    const topAlbumsMetaEl = document.getElementById("top-albums-meta");
    if (!bigNumbersEl || !genreListEl || !bandListEl) return;

    // Shortcut pill to "Ouvindo agora"
    const listeningQueue = albumsCatalog.filter((a) => getAlbumStatus(a) === "listening");
    const firstListening = listeningQueue[0] || albumsCatalog.find((a) => a.featured) || albumsCatalog[0];
    if (shortcutEl && firstListening) {
      const extraText = listeningQueue.length > 1 ? ` (+${listeningQueue.length - 1})` : "";
      const labelText =
        listeningQueue.length > 0
          ? `${firstListening.artist} — ${firstListening.title}${extraText} →`
          : "Escolher próximo álbum →";
      shortcutEl.innerHTML = `
        <a href="ouvindo-agora.html" class="now-playing-pill">
          <img src="${escapeHtml(firstListening.cover)}" alt="" class="now-playing-thumb">
          <span class="now-playing-text">
            <span class="now-playing-label">Ouvindo agora</span>
            <span class="now-playing-album">${escapeHtml(labelText)}</span>
          </span>
        </a>
      `;
    }

    // Consider ONLY rated albums in the dashboard
    const ratedAlbums = albumsCatalog
      .map((album) => ({
        album,
        ...computeAlbumScore(album),
      }))
      .filter((item) => item.average !== null);

    // Group rated albums by band
    const bandMap = new Map();
    for (const item of ratedAlbums) {
      const name = item.album.artist;
      if (!bandMap.has(name)) {
        bandMap.set(name, { name, rated: 0, sum: 0 });
      }
      const entry = bandMap.get(name);
      entry.rated += 1;
      entry.sum += item.average;
    }
    const bandStats = Array.from(bandMap.values())
      .map((b) => ({
        ...b,
        average: Math.round((b.sum / b.rated) * 10) / 10,
      }))
      .sort(
        (a, b) =>
          b.average - a.average ||
          b.rated - a.rated ||
          a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })
      );

    // Group rated albums by genre / style
    const genreMap = new Map();
    for (const item of ratedAlbums) {
      const name = (item.album.genre || "Sem gênero").trim();
      if (!genreMap.has(name)) {
        genreMap.set(name, { name, rated: 0, sum: 0 });
      }
      const entry = genreMap.get(name);
      entry.rated += 1;
      entry.sum += item.average;
    }
    const genreStats = Array.from(genreMap.values())
      .map((g) => ({
        ...g,
        average: Math.round((g.sum / g.rated) * 10) / 10,
      }))
      .sort(
        (a, b) =>
          b.average - a.average ||
          b.rated - a.rated ||
          a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })
      );

    // Top rated albums
    const sortedRatedAlbums = ratedAlbums.slice().sort(
      (a, b) =>
        b.average - a.average ||
        a.album.title.localeCompare(b.album.title, "pt-BR")
    );

    if (subtitleEl) {
      if (ratedAlbums.length === 0) {
        subtitleEl.textContent = "Nenhum álbum avaliado ainda";
      } else {
        subtitleEl.textContent = `${ratedAlbums.length} ${
          ratedAlbums.length === 1 ? "álbum avaliado" : "álbuns avaliados"
        } · ${bandStats.length} ${bandStats.length === 1 ? "banda" : "bandas"} · ${
          genreStats.length
        } ${genreStats.length === 1 ? "estilo" : "estilos"}`;
      }
    }

    const bestBand = bandStats[0] || null;
    const bestAlbum = sortedRatedAlbums[0] || null;
    const bestGenre = genreStats[0] || null;
    const overallAvg =
      ratedAlbums.length > 0
        ? Math.round(
            (ratedAlbums.reduce((acc, item) => acc + item.average, 0) / ratedAlbums.length) * 10
          ) / 10
        : null;

    // Render Big Numbers (only evaluated data)
    const bestBandHtml = bestBand
      ? `
        <a href="albuns.html?q=${encodeURIComponent(bestBand.name)}" class="big-number-card">
          <span class="big-number-label">Melhor banda</span>
          <div class="big-number-body">
            <div class="big-number-text">
              <span class="big-number-value">${escapeHtml(bestBand.name)}</span>
              <span class="big-number-sub">${bestBand.rated} ${bestBand.rated === 1 ? "álbum avaliado" : "álbuns avaliados"}</span>
            </div>
          </div>
          <div class="big-number-footer">
            <div>
              <span class="big-number-score">${formatRating(bestBand.average)}</span>
              <span class="big-number-score-scale">/ 100</span>
            </div>
            <span class="big-number-meta">média</span>
          </div>
        </a>
      `
      : `
        <div class="big-number-card">
          <span class="big-number-label">Melhor banda</span>
          <div class="big-number-body">
            <div class="big-number-text">
              <span class="big-number-value is-empty">—</span>
              <span class="big-number-sub">Nenhum álbum avaliado</span>
            </div>
          </div>
          <div class="big-number-footer">
            <div>
              <span class="big-number-score is-empty">—</span>
              <span class="big-number-score-scale">/ 100</span>
            </div>
            <span class="big-number-meta">média</span>
          </div>
        </div>
      `;

    const bestAlbumHtml = bestAlbum
      ? `
        <a href="ouvindo-agora.html?album=${encodeURIComponent(bestAlbum.album.id)}" class="big-number-card">
          <span class="big-number-label">Melhor álbum</span>
          <div class="big-number-body">
            <img src="${escapeHtml(bestAlbum.album.cover)}" alt="" class="big-number-cover">
            <div class="big-number-text">
              <span class="big-number-value">${escapeHtml(bestAlbum.album.title)}</span>
              <span class="big-number-sub">${escapeHtml(bestAlbum.album.artist)} · ${bestAlbum.album.year}</span>
            </div>
          </div>
          <div class="big-number-footer">
            <div>
              <span class="big-number-score">${formatRating(bestAlbum.average)}</span>
              <span class="big-number-score-scale">/ 100</span>
            </div>
            <span class="big-number-meta">nota do álbum</span>
          </div>
        </a>
      `
      : `
        <a href="ouvindo-agora.html" class="big-number-card">
          <span class="big-number-label">Melhor álbum</span>
          <div class="big-number-body">
            <div class="big-number-text">
              <span class="big-number-value is-empty">—</span>
              <span class="big-number-sub">Avalie em Ouvindo agora</span>
            </div>
          </div>
          <div class="big-number-footer">
            <div>
              <span class="big-number-score is-empty">—</span>
              <span class="big-number-score-scale">/ 100</span>
            </div>
            <span class="big-number-meta">nota final</span>
          </div>
        </a>
      `;

    const bestGenreHtml = bestGenre
      ? `
        <a href="linha-do-tempo.html?genre=${encodeURIComponent(bestGenre.name)}" class="big-number-card">
          <span class="big-number-label">Melhor estilo</span>
          <div class="big-number-body">
            <div class="big-number-text">
              <span class="big-number-value">${escapeHtml(bestGenre.name)}</span>
              <span class="big-number-sub">${bestGenre.rated} ${bestGenre.rated === 1 ? "álbum avaliado" : "álbuns avaliados"}</span>
            </div>
          </div>
          <div class="big-number-footer">
            <div>
              <span class="big-number-score">${formatRating(bestGenre.average)}</span>
              <span class="big-number-score-scale">/ 100</span>
            </div>
            <span class="big-number-meta">média</span>
          </div>
        </a>
      `
      : `
        <div class="big-number-card">
          <span class="big-number-label">Melhor estilo</span>
          <div class="big-number-body">
            <div class="big-number-text">
              <span class="big-number-value is-empty">—</span>
              <span class="big-number-sub">Nenhum estilo avaliado</span>
            </div>
          </div>
          <div class="big-number-footer">
            <div>
              <span class="big-number-score is-empty">—</span>
              <span class="big-number-score-scale">/ 100</span>
            </div>
            <span class="big-number-meta">média</span>
          </div>
        </div>
      `;

    const overallHtml = `
      <a href="albuns.html?status=listened" class="big-number-card">
        <span class="big-number-label">Média geral</span>
        <div class="big-number-body">
          <div class="big-number-text">
            <span class="big-number-value${ratedAlbums.length === 0 ? " is-empty" : ""}">${
              ratedAlbums.length === 0
                ? "—"
                : `${ratedAlbums.length} ${ratedAlbums.length === 1 ? "álbum" : "álbuns"}`
            }</span>
            <span class="big-number-sub">${
              ratedAlbums.length === 0
                ? "Nenhum álbum avaliado"
                : `${bandStats.length} ${bandStats.length === 1 ? "banda" : "bandas"} · ${genreStats.length} ${
                    genreStats.length === 1 ? "estilo" : "estilos"
                  }`
            }</span>
          </div>
        </div>
        <div class="big-number-footer">
          <div>
            <span class="big-number-score${overallAvg === null ? " is-empty" : ""}">${overallAvg === null ? "—" : formatRating(overallAvg)}</span>
            <span class="big-number-score-scale">/ 100</span>
          </div>
          <span class="big-number-meta">média</span>
        </div>
      </a>
    `;

    bigNumbersEl.innerHTML = bestBandHtml + bestAlbumHtml + bestGenreHtml + overallHtml;

    // Render Notas por estilo musical (only rated)
    if (stylesBadgeEl) {
      stylesBadgeEl.textContent = `${genreStats.length} ${genreStats.length === 1 ? "estilo" : "estilos"}`;
    }

    genreListEl.innerHTML = "";
    if (genreStats.length === 0) {
      genreListEl.innerHTML = `
        <p class="ranking-empty-note">
          Nenhum estilo avaliado ainda. Dê notas em <a href="ouvindo-agora.html">Ouvindo agora</a>.
        </p>
      `;
    } else {
      genreStats.forEach((genre, idx) => {
        const widthPct = Math.min(100, Math.max(0, genre.average));
        const row = document.createElement("a");
        row.className = "ranking-row";
        row.href = `linha-do-tempo.html?genre=${encodeURIComponent(genre.name)}`;
        row.innerHTML = `
          <span class="ranking-pos">${idx + 1}</span>
          <div class="ranking-main">
            <div class="ranking-name-row">
              <span class="ranking-name">${escapeHtml(genre.name)}</span>
              <span class="ranking-count">${genre.rated} ${genre.rated === 1 ? "álbum" : "álbuns"}</span>
            </div>
            <div class="ranking-bar-track">
              <div class="ranking-bar-fill" style="width: ${widthPct}%"></div>
            </div>
          </div>
          <span class="ranking-score">${formatRating(genre.average)}</span>
        `;
        genreListEl.appendChild(row);
      });
    }

    // Render Notas por banda (only rated)
    if (bandsBadgeEl) {
      bandsBadgeEl.textContent = `${bandStats.length} ${bandStats.length === 1 ? "banda" : "bandas"}`;
    }

    bandListEl.innerHTML = "";
    if (bandStats.length === 0) {
      bandListEl.innerHTML = `
        <p class="ranking-empty-note">
          Nenhuma banda avaliada ainda. Dê notas em <a href="ouvindo-agora.html">Ouvindo agora</a>.
        </p>
      `;
    } else {
      bandStats.forEach((band, idx) => {
        const widthPct = Math.min(100, Math.max(0, band.average));
        const row = document.createElement("a");
        row.className = "ranking-row";
        row.href = `albuns.html?q=${encodeURIComponent(band.name)}`;
        row.innerHTML = `
          <span class="ranking-pos">${idx + 1}</span>
          <div class="ranking-main">
            <div class="ranking-name-row">
              <span class="ranking-name">${escapeHtml(band.name)}</span>
              <span class="ranking-count">${band.rated} ${band.rated === 1 ? "álbum" : "álbuns"}</span>
            </div>
            <div class="ranking-bar-track">
              <div class="ranking-bar-fill" style="width: ${widthPct}%"></div>
            </div>
          </div>
          <span class="ranking-score">${formatRating(band.average)}</span>
        `;
        bandListEl.appendChild(row);
      });
    }

    // Render Evaluated Albums section in Timeline format (decade -> year -> compact chips)
    if (topAlbumsSection && topAlbumsListEl && topAlbumsMetaEl) {
      if (ratedAlbums.length === 0) {
        topAlbumsSection.hidden = true;
      } else {
        topAlbumsSection.hidden = false;
        const years = ratedAlbums
          .map((item) => Number(item.album.year))
          .filter(Number.isFinite);
        const spanText =
          years.length > 0 && Math.min(...years) !== Math.max(...years)
            ? ` · ${Math.min(...years)} — ${Math.max(...years)}`
            : years.length > 0
            ? ` · ${years[0]}`
            : "";
        topAlbumsMetaEl.textContent = `${ratedAlbums.length} ${
          ratedAlbums.length === 1 ? "álbum" : "álbuns"
        }${spanText}`;

        const decadeMap = new Map();
        ratedAlbums
          .map((item) => item.album)
          .sort(
            (a, b) =>
              Number(a.year || 0) - Number(b.year || 0) ||
              a.artist.localeCompare(b.artist, "pt-BR", { sensitivity: "base" }) ||
              a.title.localeCompare(b.title, "pt-BR", { sensitivity: "base" })
          )
          .forEach((album) => {
            const year = Number(album.year);
            const decStart = Number.isFinite(year) ? Math.floor(year / 10) * 10 : 0;
            if (!decadeMap.has(decStart)) decadeMap.set(decStart, []);
            decadeMap.get(decStart).push(album);
          });

        const sortedDecades = Array.from(decadeMap.keys()).sort((a, b) => a - b);
        topAlbumsListEl.innerHTML = "";

        sortedDecades.forEach((decStart) => {
          const decAlbums = decadeMap.get(decStart);
          const decEnd = Math.min(decStart + 9, TIMELINE_END_YEAR);
          const label = decStart > 0 ? `${decStart}–${decEnd}` : "Sem ano";

          const section = document.createElement("section");
          section.className = "timeline-decade has-albums";
          section.innerHTML = `
            <span class="decade-node" aria-hidden="true"></span>
            <div class="decade-header">
              <h3 class="decade-title">${escapeHtml(label)}</h3>
              <span class="decade-meta">${decAlbums.length} ${decAlbums.length === 1 ? "álbum" : "álbuns"}</span>
            </div>
          `;

          const yearMap = new Map();
          decAlbums.forEach((album) => {
            const y = Number(album.year) || "—";
            if (!yearMap.has(y)) yearMap.set(y, []);
            yearMap.get(y).push(album);
          });

          const yearsWrap = document.createElement("div");
          yearsWrap.className = "decade-years";

          for (const [year, yearAlbums] of yearMap.entries()) {
            const yearRow = document.createElement("div");
            yearRow.className = "timeline-year-row";

            const yearLabel = document.createElement("div");
            yearLabel.className = "timeline-year-label";
            yearLabel.textContent = String(year);
            yearRow.appendChild(yearLabel);

            const itemsWrap = document.createElement("div");
            itemsWrap.className = "timeline-year-items";
            yearAlbums.forEach((album) => {
              itemsWrap.appendChild(renderTimelineAlbumCard(album));
            });
            yearRow.appendChild(itemsWrap);
            yearsWrap.appendChild(yearRow);
          }

          section.appendChild(yearsWrap);
          topAlbumsListEl.appendChild(section);
        });
      }
    }
  }

  function updateFilterCounts() {
    const total = albumsCatalog.length;
    const listening = albumsCatalog.filter((a) => getAlbumStatus(a) === "listening").length;
    const listened = albumsCatalog.filter((a) => getAlbumStatus(a) === "listened").length;
    const want = albumsCatalog.filter((a) => getAlbumStatus(a) === "want").length;

    const allEl = document.querySelector('[data-count="all"]');
    const listeningEl = document.querySelector('[data-count="listening"]');
    const listenedEl = document.querySelector('[data-count="listened"]');
    const wantEl = document.querySelector('[data-count="want"]');

    if (allEl) allEl.textContent = String(total);
    if (listeningEl) listeningEl.textContent = String(listening);
    if (listenedEl) listenedEl.textContent = String(listened);
    if (wantEl) wantEl.textContent = String(want);
  }

  function renderAlbumTile(album) {
    const { average } = computeAlbumScore(album);
    const tile = document.createElement("a");
    tile.className = "album-tile";
    tile.href = `ouvindo-agora.html?album=${encodeURIComponent(album.id)}`;
    tile.title = `${album.title} — ${album.artist} (${album.year})`;
    tile.setAttribute(
      "aria-label",
      `${album.title} de ${album.artist} (${album.year}) — Nota final: ${average === null ? "sem nota" : `${formatRating(average)} de 100`}`
    );

    const scoreNum = average === null ? "—" : formatRating(average);
    const emptyClass = average === null ? " is-empty" : "";

    const caption = album.year ? `${album.year} - ${album.title}` : album.title;

    tile.innerHTML = `
      <span class="tile-caption">${escapeHtml(caption)}</span>
      <div class="tile-cover-wrap">
        <img
          src="${escapeHtml(album.cover)}"
          alt="${escapeHtml(album.title)} — ${escapeHtml(album.artist)}"
          class="tile-cover"
          loading="lazy"
        >
      </div>
      <div class="tile-score">
        <span class="tile-score-number${emptyClass}">${scoreNum}</span>
        <span class="tile-score-scale">/ 100</span>
      </div>
    `;

    return tile;
  }

  function renderBandsSidebar(scopedAlbums, onChange) {
    const listEl = document.getElementById("bands-filter-list");
    const badgeEl = document.getElementById("bands-selected-badge");
    const clearBtn = document.getElementById("bands-clear-btn");
    if (!listEl) return;

    const counts = new Map();
    for (const album of scopedAlbums) {
      counts.set(album.artist, (counts.get(album.artist) || 0) + 1);
    }
    // Keep any already-selected band visible so the user can uncheck it
    for (const artist of selectedBands) {
      if (!counts.has(artist)) counts.set(artist, 0);
    }

    const q = bandSidebarQuery.trim().toLowerCase();
    const sortedArtists = Array.from(counts.keys())
      .filter((name) => !q || name.toLowerCase().includes(q))
      .sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));

    if (badgeEl) {
      if (selectedBands.size > 0) {
        badgeEl.textContent = String(selectedBands.size);
        badgeEl.hidden = false;
      } else {
        badgeEl.hidden = true;
      }
    }

    if (clearBtn) {
      clearBtn.hidden = selectedBands.size === 0;
    }

    listEl.innerHTML = "";
    if (sortedArtists.length === 0) {
      listEl.innerHTML = '<p class="bands-empty-msg">Nenhuma banda encontrada.</p>';
      return;
    }

    sortedArtists.forEach((artist) => {
      const checked = selectedBands.has(artist);
      const count = counts.get(artist) || 0;

      const label = document.createElement("label");
      label.className = `band-option${checked ? " is-checked" : ""}`;
      label.innerHTML = `
        <input type="checkbox"${checked ? " checked" : ""}>
        <span class="band-option-name" title="${escapeHtml(artist)}">${escapeHtml(artist)}</span>
        <span class="band-option-count">${count}</span>
      `;

      const checkbox = label.querySelector("input");
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) {
          selectedBands.add(artist);
        } else {
          selectedBands.delete(artist);
        }
        onChange();
      });

      listEl.appendChild(label);
    });
  }

  function wireBandsSidebarControls(onChange) {
    const searchInput = document.getElementById("bands-sidebar-search");
    if (searchInput) {
      searchInput.addEventListener("input", (event) => {
        bandSidebarQuery = event.target.value;
        onChange();
      });
    }

    const clearBtn = document.getElementById("bands-clear-btn");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        selectedBands.clear();
        onChange();
      });
    }
  }

  function renderAlbumsPage() {
    const listEl = document.getElementById("albums-list");
    const countEl = document.getElementById("albums-count");
    if (!listEl || !countEl) return;

    updateFilterCounts();

    const statusScoped = albumsCatalog.filter((album) => {
      const status = getAlbumStatus(album);
      return currentFilter === "all" || status === currentFilter;
    });

    renderScoreRuler(statusScoped, renderAlbumsPage);

    const statusAndScoreScoped = statusScoped.filter((album) => matchesScoreFilter(album));

    renderBandsSidebar(statusAndScoreScoped, renderAlbumsPage);

    const normalized = currentQuery.trim().toLowerCase();

    const filtered = statusAndScoreScoped.filter((album) => {
      if (selectedBands.size > 0 && !selectedBands.has(album.artist)) return false;
      if (!normalized) return true;
      return (
        album.title.toLowerCase().includes(normalized) ||
        album.artist.toLowerCase().includes(normalized) ||
        String(album.year).includes(normalized)
      );
    });

    const filterLabel =
      currentFilter === "listening"
        ? "ouvindo agora"
        : currentFilter === "listened"
        ? "escutados"
        : currentFilter === "want"
        ? "para ouvir"
        : "registrados";

    const singularFilterLabel =
      currentFilter === "listening"
        ? "ouvindo agora"
        : currentFilter === "listened"
        ? "escutado"
        : currentFilter === "want"
        ? "para ouvir"
        : "registrado";

    const scoreSuffix = selectedScoreBuckets.size > 0 ? ` · ${getScoreFilterLabel()}` : "";
    const bandSuffix =
      selectedBands.size > 0
        ? ` · ${selectedBands.size} ${selectedBands.size === 1 ? "banda selecionada" : "bandas selecionadas"}`
        : "";

    countEl.textContent = `${filtered.length} ${
      filtered.length === 1 ? `álbum ${singularFilterLabel}` : `álbuns ${filterLabel}`
    }${scoreSuffix}${bandSuffix}`;

    const alphaRuler = document.getElementById("alpha-ruler");

    listEl.innerHTML = "";
    if (filtered.length === 0) {
      if (alphaRuler) alphaRuler.innerHTML = "";
      listEl.innerHTML = '<p class="empty-state">Nenhum álbum encontrado neste filtro.</p>';
      return;
    }

    // Group alphabetically by BAND NAME (first letter -> artist name -> chronological by year)
    const letterMap = new Map();
    for (const album of filtered) {
      const letter = getArtistLetter(album.artist);
      if (!letterMap.has(letter)) {
        letterMap.set(letter, new Map());
      }
      const artistMap = letterMap.get(letter);
      if (!artistMap.has(album.artist)) {
        artistMap.set(album.artist, []);
      }
      artistMap.get(album.artist).push(album);
    }

    const sortedLetters = Array.from(letterMap.keys()).sort((a, b) => {
      if (a === "#") return 1;
      if (b === "#") return -1;
      return a.localeCompare(b, "pt-BR");
    });

    if (alphaRuler) {
      alphaRuler.innerHTML = "";
      sortedLetters.forEach((letter) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "alpha-jump";
        btn.textContent = letter;
        btn.addEventListener("click", () => {
          const target = document.getElementById(`letter-${letter === "#" ? "num" : letter}`);
          if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        });
        alphaRuler.appendChild(btn);
      });
    }

    for (const letter of sortedLetters) {
      const letterSection = document.createElement("section");
      letterSection.className = "letter-group";
      letterSection.id = `letter-${letter === "#" ? "num" : letter}`;
      letterSection.setAttribute("aria-label", `Bandas com a letra ${letter}`);

      letterSection.innerHTML = `
        <div class="letter-header">
          <h2 class="letter-heading">${escapeHtml(letter)}</h2>
          <span class="letter-divider" aria-hidden="true"></span>
        </div>
      `;

      const artistMap = letterMap.get(letter);
      const sortedArtists = Array.from(artistMap.keys()).sort((a, b) =>
        a.localeCompare(b, "pt-BR", { sensitivity: "base" })
      );

      for (const artist of sortedArtists) {
        const albums = artistMap
          .get(artist)
          .slice()
          .sort((a, b) => (a.year || 0) - (b.year || 0) || a.title.localeCompare(b.title, "pt-BR"));

        const artistBlock = document.createElement("div");
        artistBlock.className = "artist-group";

        const artistTitle = document.createElement("h3");
        artistTitle.className = "artist-heading";
        artistTitle.textContent = artist;
        artistBlock.appendChild(artistTitle);

        const grid = document.createElement("div");
        grid.className = "album-grid";
        albums.forEach((album) => {
          grid.appendChild(renderAlbumTile(album));
        });
        artistBlock.appendChild(grid);

        letterSection.appendChild(artistBlock);
      }

      listEl.appendChild(letterSection);
    }
  }

  function buildTimelineDecades() {
    const decades = [];
    for (let start = TIMELINE_START_YEAR; start <= TIMELINE_END_YEAR; start += 10) {
      const end = Math.min(start + 9, TIMELINE_END_YEAR);
      decades.push({
        start,
        end,
        id: `decade-${start}`,
        label: `${start}–${end}`,
        shortLabel: start === 2020 ? "2020–26" : `${start}s`,
      });
    }
    return decades;
  }

  function renderTimelineGenreFilters(statusScopedAlbums) {
    const bar = document.getElementById("genre-filter-bar");
    if (!bar) return;

    const source = statusScopedAlbums || albumsCatalog;
    const genreArtists = new Map();
    const allArtists = new Set();

    for (const album of source) {
      const genre = (album.genre || "Sem gênero").trim();
      if (!genreArtists.has(genre)) {
        genreArtists.set(genre, new Set());
      }
      genreArtists.get(genre).add(album.artist);
      allArtists.add(album.artist);
    }
    if (currentGenre !== "all" && !genreArtists.has(currentGenre)) {
      genreArtists.set(currentGenre, new Set());
    }

    const sortedGenres = Array.from(genreArtists.keys()).sort((a, b) =>
      a.localeCompare(b, "pt-BR", { sensitivity: "base" })
    );

    const items = [
      { value: "all", label: "Todos os gêneros", count: allArtists.size },
      ...sortedGenres.map((genre) => ({
        value: genre,
        label: genre,
        count: genreArtists.get(genre).size,
      })),
    ];

    bar.innerHTML = "";
    items.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill${currentGenre === item.value ? " active" : ""}`;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(currentGenre === item.value));
      btn.title = `${item.label}: ${item.count} ${item.count === 1 ? "artista" : "artistas"}`;
      btn.innerHTML = `${escapeHtml(item.label)} <span class="filter-count">${item.count}</span>`;
      btn.addEventListener("click", () => {
        currentGenre = item.value;
        renderTimelinePage();
      });
      bar.appendChild(btn);
    });
  }

  function renderTimelineAlbumCard(album) {
    const { average } = computeAlbumScore(album);
    const scoreMarkup =
      average !== null ? `<span class="timeline-album-score">${formatRating(average)}</span>` : "";

    const link = document.createElement("a");
    link.className = "timeline-album-card";
    link.href = `ouvindo-agora.html?album=${encodeURIComponent(album.id)}`;
    link.title = `${album.artist} — ${album.title} (${album.year})`;
    link.innerHTML = `
      <img
        src="${escapeHtml(album.cover)}"
        alt="${escapeHtml(album.title)} — ${escapeHtml(album.artist)}"
        class="timeline-cover"
        loading="lazy"
      >
      <div class="timeline-album-info">
        <span class="timeline-album-artist">${escapeHtml(album.artist)}</span>
        <span class="timeline-album-title">${escapeHtml(album.title)}</span>
      </div>
      ${scoreMarkup}
    `;
    return link;
  }

  function renderTimelinePage() {
    const container = document.getElementById("timeline-container");
    const ruler = document.getElementById("decade-ruler");
    const summaryEl = document.getElementById("timeline-summary");
    if (!container || !ruler || !summaryEl) return;

    const inRange = albumsCatalog.filter((album) => {
      const year = Number(album.year);
      return Number.isFinite(year) && year >= TIMELINE_START_YEAR && year <= TIMELINE_END_YEAR;
    });

    updateFilterCounts();

    const statusOnly = inRange.filter(
      (album) => currentFilter === "all" || getAlbumStatus(album) === currentFilter
    );

    renderScoreRuler(statusOnly, renderTimelinePage);

    const statusScoped = statusOnly.filter((album) => matchesScoreFilter(album));

    renderTimelineGenreFilters(statusScoped);

    const genreScoped =
      currentGenre === "all"
        ? statusScoped
        : statusScoped.filter((album) => (album.genre || "Sem gênero").trim() === currentGenre);

    renderBandsSidebar(genreScoped, renderTimelinePage);

    const filtered =
      selectedBands.size > 0
        ? genreScoped.filter((album) => selectedBands.has(album.artist))
        : genreScoped;

    const statusSuffix =
      currentFilter === "all" ? "" : ` · ${getStatusLabel(currentFilter)}`;
    const scoreSuffix = selectedScoreBuckets.size === 0 ? "" : ` · ${getScoreFilterLabel()}`;
    const genreSuffix = currentGenre === "all" ? "" : ` · ${currentGenre}`;
    const bandSuffix =
      selectedBands.size > 0
        ? ` · ${selectedBands.size} ${selectedBands.size === 1 ? "banda" : "bandas"}`
        : "";
    summaryEl.textContent = `${TIMELINE_START_YEAR} — ${TIMELINE_END_YEAR}${statusSuffix}${scoreSuffix}${genreSuffix}${bandSuffix} · ${filtered.length} ${
      filtered.length === 1 ? "álbum" : "álbuns"
    }`;

    const decades = buildTimelineDecades();
    const decadeBuckets = new Map();
    decades.forEach((d) => decadeBuckets.set(d.start, []));

    for (const album of filtered) {
      const bucketStart = Math.floor(Number(album.year) / 10) * 10;
      if (decadeBuckets.has(bucketStart)) {
        decadeBuckets.get(bucketStart).push(album);
      }
    }

    // Render top decade jump ruler (1900 -> 2026)
    ruler.innerHTML = "";
    decades.forEach((decade) => {
      const count = decadeBuckets.get(decade.start).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `decade-jump${count > 0 ? " has-albums" : ""}`;
      btn.title = `${decade.label} (${count} ${count === 1 ? "álbum" : "álbuns"})`;
      btn.innerHTML = `${count > 0 ? '<span class="decade-jump-dot" aria-hidden="true"></span>' : ""}${escapeHtml(decade.shortLabel)}`;
      btn.addEventListener("click", () => {
        const target = document.getElementById(decade.id);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        } else if (!showEmptyDecades) {
          const toggle = document.getElementById("toggle-empty-decades");
          if (toggle) {
            toggle.checked = true;
            showEmptyDecades = true;
            renderTimelinePage();
            const newlyShown = document.getElementById(decade.id);
            if (newlyShown) newlyShown.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
      });
      ruler.appendChild(btn);
    });

    // Render vertical timeline from 1900 to 2026
    container.innerHTML = "";
    let renderedCount = 0;

    decades.forEach((decade) => {
      const albums = decadeBuckets.get(decade.start);
      const hasAlbums = albums.length > 0;

      if (!hasAlbums && !showEmptyDecades) return;
      renderedCount += 1;

      const section = document.createElement("section");
      section.className = `timeline-decade ${hasAlbums ? "has-albums" : "is-empty"}`;
      section.id = decade.id;

      const metaText = hasAlbums
        ? `${albums.length} ${albums.length === 1 ? "álbum" : "álbuns"}`
        : "—";

      section.innerHTML = `
        <span class="decade-node" aria-hidden="true"></span>
        <div class="decade-header">
          <h2 class="decade-title">${escapeHtml(decade.label)}</h2>
          <span class="decade-meta">${metaText}</span>
        </div>
      `;

      if (hasAlbums) {
        const yearMap = new Map();
        albums
          .slice()
          .sort(
            (a, b) =>
              Number(a.year) - Number(b.year) ||
              a.artist.localeCompare(b.artist, "pt-BR", { sensitivity: "base" }) ||
              a.title.localeCompare(b.title, "pt-BR", { sensitivity: "base" })
          )
          .forEach((album) => {
            const y = Number(album.year);
            if (!yearMap.has(y)) yearMap.set(y, []);
            yearMap.get(y).push(album);
          });

        const yearsWrap = document.createElement("div");
        yearsWrap.className = "decade-years";

        for (const [year, yearAlbums] of yearMap.entries()) {
          const yearRow = document.createElement("div");
          yearRow.className = "timeline-year-row";

          const yearLabel = document.createElement("div");
          yearLabel.className = "timeline-year-label";
          yearLabel.textContent = String(year);
          yearRow.appendChild(yearLabel);

          const itemsWrap = document.createElement("div");
          itemsWrap.className = "timeline-year-items";
          yearAlbums.forEach((album) => {
            itemsWrap.appendChild(renderTimelineAlbumCard(album));
          });
          yearRow.appendChild(itemsWrap);

          yearsWrap.appendChild(yearRow);
        }

        section.appendChild(yearsWrap);
      }

      container.appendChild(section);
    });

    if (renderedCount === 0) {
      container.innerHTML = '<p class="empty-state">Nenhum álbum encontrado para este gênero.</p>';
    }
  }

  async function init() {
    try {
      const [albumsRes, progressRes] = await Promise.all([
        fetch("data/albums.json", { cache: "no-store" }),
        fetch(PROGRESS_PATH, { cache: "no-store" }).catch(() => null),
      ]);
      if (!albumsRes.ok) throw new Error(`HTTP ${albumsRes.status}`);
      albumsCatalog = await albumsRes.json();

      if (progressRes && progressRes.ok) {
        const parsed = await progressRes.json();
        if (parsed && typeof parsed === "object") {
          remoteProgress = {
            updatedAt: parsed.updatedAt || null,
            ratings: parsed.ratings && typeof parsed.ratings === "object" ? parsed.ratings : {},
            statuses: parsed.statuses && typeof parsed.statuses === "object" ? parsed.statuses : {},
          };
        }
      }
    } catch (error) {
      const target =
        document.getElementById("featured-album") ||
        document.getElementById("albums-list") ||
        document.getElementById("timeline-container");
      if (target) {
        target.innerHTML =
          '<p class="empty-state">Não foi possível carregar os álbuns (data/albums.json).</p>';
      }
      console.error(error);
      return;
    }

    migrateOldRatingsTo100();
    setupGlobalSaveControls();

    const page = document.body.dataset.page;
    if (page === "dashboard") {
      renderDashboardPage();
    } else if (page === "listening") {
      renderListeningPage();
    } else if (page === "albums") {
      const params = new URLSearchParams(window.location.search);
      const urlStatus = params.get("status");
      if (
        urlStatus === "listening" ||
        urlStatus === "listened" ||
        urlStatus === "want" ||
        urlStatus === "all"
      ) {
        currentFilter = urlStatus;
      }
      const urlQuery = params.get("q");
      const searchInput = document.getElementById("album-search");
      if (urlQuery) {
        const exactArtist = albumsCatalog.find(
          (a) => a.artist.toLowerCase() === urlQuery.trim().toLowerCase()
        );
        if (exactArtist) {
          selectedBands.add(exactArtist.artist);
        } else {
          currentQuery = urlQuery;
          if (searchInput) searchInput.value = urlQuery;
        }
      }

      wireBandsSidebarControls(renderAlbumsPage);

      const pills = document.querySelectorAll(".filter-pill");
      pills.forEach((pill) => {
        const isActive = pill.dataset.filter === currentFilter;
        pill.classList.toggle("active", isActive);
        pill.setAttribute("aria-selected", String(isActive));

        pill.addEventListener("click", () => {
          currentFilter = pill.dataset.filter;
          pills.forEach((p) => {
            const active = p.dataset.filter === currentFilter;
            p.classList.toggle("active", active);
            p.setAttribute("aria-selected", String(active));
          });
          renderAlbumsPage();
        });
      });

      renderAlbumsPage();

      if (searchInput) {
        searchInput.addEventListener("input", (event) => {
          currentQuery = event.target.value;
          renderAlbumsPage();
        });
      }
    } else if (page === "timeline") {
      const params = new URLSearchParams(window.location.search);
      const urlStatus = params.get("status");
      if (
        urlStatus === "listening" ||
        urlStatus === "listened" ||
        urlStatus === "want" ||
        urlStatus === "all"
      ) {
        currentFilter = urlStatus;
      }
      const urlGenre = params.get("genre");
      if (urlGenre) {
        currentGenre = urlGenre;
      }

      const statusPills = document.querySelectorAll(".timeline-status-bar .filter-pill");
      statusPills.forEach((pill) => {
        const isActive = pill.dataset.filter === currentFilter;
        pill.classList.toggle("active", isActive);
        pill.setAttribute("aria-selected", String(isActive));

        pill.addEventListener("click", () => {
          currentFilter = pill.dataset.filter;
          statusPills.forEach((p) => {
            const active = p.dataset.filter === currentFilter;
            p.classList.toggle("active", active);
            p.setAttribute("aria-selected", String(active));
          });
          renderTimelinePage();
        });
      });

      const toggleEmpty = document.getElementById("toggle-empty-decades");
      if (toggleEmpty) {
        showEmptyDecades = toggleEmpty.checked;
        toggleEmpty.addEventListener("change", () => {
          showEmptyDecades = toggleEmpty.checked;
          renderTimelinePage();
        });
      }
      wireBandsSidebarControls(renderTimelinePage);
      renderTimelinePage();
    }
  }

  init();
})();
