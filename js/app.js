(() => {
  const STORAGE_KEY = "discografias:ratings:v1";

  let albumsCatalog = [];
  let savedRatings = loadStoredRatings();

  function loadStoredRatings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveStoredRatings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedRatings));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  function getTrackRating(album, track) {
    const albumOverrides = savedRatings[album.id];
    if (albumOverrides && Object.prototype.hasOwnProperty.call(albumOverrides, track.number)) {
      return albumOverrides[track.number];
    }
    return typeof track.rating === "number" ? track.rating : null;
  }

  function setTrackRating(albumId, trackNumber, value) {
    if (!savedRatings[albumId]) {
      savedRatings[albumId] = {};
    }
    savedRatings[albumId][trackNumber] = value;
    saveStoredRatings();
  }

  function clearAlbumRatings(albumId) {
    delete savedRatings[albumId];
    saveStoredRatings();
  }

  function parseRatingInput(raw) {
    const trimmed = String(raw).trim().replace(",", ".");
    if (trimmed === "") return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return undefined;
    const clamped = Math.min(10, Math.max(0, num));
    return Math.round(clamped * 10) / 10;
  }

  function formatRating(value) {
    if (value === null || value === undefined) return "";
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  function computeAlbumScore(album) {
    let sum = 0;
    let count = 0;
    for (const track of album.tracks) {
      const rating = getTrackRating(album, track);
      if (typeof rating === "number") {
        sum += rating;
        count += 1;
      }
    }
    if (count === 0) {
      return { average: null, ratedCount: 0, totalCount: album.tracks.length };
    }
    return {
      average: Math.round((sum / count) * 10) / 10,
      ratedCount: count,
      totalCount: album.tracks.length,
    };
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

  function buildExportCatalog() {
    return albumsCatalog.map((album) => ({
      ...album,
      tracks: album.tracks.map((track) => ({
        ...track,
        rating: getTrackRating(album, track),
      })),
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

  function updateScoreUI(card, album) {
    const { average, ratedCount, totalCount } = computeAlbumScore(album);
    const numberEl = card.querySelector("[data-score-number]");
    const progressEl = card.querySelector("[data-score-progress]");

    if (average === null) {
      numberEl.textContent = "—";
      numberEl.classList.add("is-empty");
      progressEl.textContent = `0 de ${totalCount} faixas avaliadas`;
    } else {
      numberEl.textContent = average.toFixed(1);
      numberEl.classList.remove("is-empty");
      progressEl.textContent = `${ratedCount} de ${totalCount} ${ratedCount === 1 ? "faixa avaliada" : "faixas avaliadas"}`;
    }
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

    const tracksMarkup = album.tracks
      .map((track) => {
        const rating = getTrackRating(album, track);
        const formatted = formatRating(rating);
        const hasValClass = formatted !== "" ? " has-value" : "";

        return `
          <li class="track-row">
            <span class="track-num">${track.number}</span>
            <span class="track-title" title="${escapeHtml(track.title)}">${escapeHtml(track.title)}</span>
            <span class="track-duration">${escapeHtml(track.duration)}</span>
            <span class="track-rating-cell">
              <input
                type="text"
                inputmode="decimal"
                class="rating-input${hasValClass}"
                data-track-number="${track.number}"
                value="${formatted}"
                placeholder="—"
                aria-label="Nota de 0 a 10 para ${escapeHtml(track.title)}"
              >
            </span>
          </li>
        `;
      })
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

        <div class="score-box" aria-live="polite">
          <div class="score-label-group">
            <span class="score-label">Nota final</span>
            <span class="score-progress" data-score-progress></span>
          </div>
          <div class="score-value">
            <span class="score-number" data-score-number>—</span>
            <span class="score-scale">/ 10</span>
          </div>
        </div>
      </div>

      <div class="tracklist-panel">
        <div class="tracklist-header">
          <span class="col-num">#</span>
          <span class="col-title">Música</span>
          <span class="col-duration">Duração</span>
          <span class="col-rating">Nota</span>
        </div>

        <ol class="tracklist">
          ${tracksMarkup}
        </ol>

        <div class="card-toolbar">
          <span class="save-hint" data-save-hint>Notas salvas neste navegador</span>
          <div class="toolbar-actions">
            <button type="button" class="btn-subtle" data-action="copy-json">Copiar JSON</button>
            <button type="button" class="btn-subtle" data-action="clear-ratings">Limpar notas</button>
          </div>
        </div>
      </div>
    `;

    updateScoreUI(card, album);

    const saveHintEl = card.querySelector("[data-save-hint]");
    let saveTimer = null;

    function flashSaved() {
      saveHintEl.textContent = "Nota salva automaticamente";
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveHintEl.textContent = "Notas salvas neste navegador";
      }, 1800);
    }

    card.querySelectorAll(".rating-input").forEach((input) => {
      const trackNumber = Number(input.dataset.trackNumber);

      input.addEventListener("input", () => {
        const parsed = parseRatingInput(input.value);
        if (parsed === undefined) return;
        setTrackRating(album.id, trackNumber, parsed);
        input.classList.toggle("has-value", parsed !== null);
        updateScoreUI(card, album);
        flashSaved();
      });

      input.addEventListener("blur", () => {
        const parsed = parseRatingInput(input.value);
        if (parsed === undefined) {
          const current = getTrackRating(
            album,
            album.tracks.find((t) => t.number === trackNumber)
          );
          input.value = formatRating(current);
          input.classList.toggle("has-value", current !== null);
          return;
        }
        setTrackRating(album.id, trackNumber, parsed);
        input.value = formatRating(parsed);
        input.classList.toggle("has-value", parsed !== null);
        updateScoreUI(card, album);
      });

      input.addEventListener("keydown", (event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const parsed = parseRatingInput(input.value);
          const base = typeof parsed === "number" ? parsed : 0;
          const delta = event.key === "ArrowUp" ? 0.5 : -0.5;
          const next = Math.min(10, Math.max(0, Math.round((base + delta) * 10) / 10));
          input.value = formatRating(next);
          setTrackRating(album.id, trackNumber, next);
          input.classList.add("has-value");
          updateScoreUI(card, album);
          flashSaved();
        } else if (event.key === "Enter") {
          const inputs = Array.from(card.querySelectorAll(".rating-input"));
          const idx = inputs.indexOf(input);
          if (idx >= 0 && idx < inputs.length - 1) {
            inputs[idx + 1].focus();
            inputs[idx + 1].select();
          } else {
            input.blur();
          }
        }
      });
    });

    const copyBtn = card.querySelector('[data-action="copy-json"]');
    copyBtn.addEventListener("click", async () => {
      const payload = JSON.stringify(buildExportCatalog(), null, 2);
      try {
        await navigator.clipboard.writeText(payload);
        const original = copyBtn.textContent;
        copyBtn.textContent = "JSON copiado!";
        copyBtn.classList.add("is-copied");
        setTimeout(() => {
          copyBtn.textContent = original;
          copyBtn.classList.remove("is-copied");
        }, 2000);
      } catch {
        window.prompt("Copie o JSON atualizado para salvar em data/albums.json:", payload);
      }
    });

    const clearBtn = card.querySelector('[data-action="clear-ratings"]');
    clearBtn.addEventListener("click", () => {
      const hasAny = album.tracks.some((t) => getTrackRating(album, t) !== null);
      if (!hasAny) return;
      if (!window.confirm(`Limpar todas as notas de "${album.title}"?`)) return;

      clearAlbumRatings(album.id);
      card.querySelectorAll(".rating-input").forEach((input) => {
        const trackNum = Number(input.dataset.trackNumber);
        const track = album.tracks.find((t) => t.number === trackNum);
        const defaultRating = track && typeof track.rating === "number" ? track.rating : null;
        input.value = formatRating(defaultRating);
        input.classList.toggle("has-value", defaultRating !== null);
      });
      updateScoreUI(card, album);
      saveHintEl.textContent = "Notas locais limpas";
    });

    return card;
  }

  function renderHomePage() {
    const container = document.getElementById("featured-album");
    if (!container) return;

    const featured = albumsCatalog.find((a) => a.featured) || albumsCatalog[0];
    if (!featured) {
      container.innerHTML = '<p class="empty-state">Nenhum álbum cadastrado ainda.</p>';
      return;
    }

    container.innerHTML = "";
    container.appendChild(renderAlbumCard(featured));
  }

  function renderAlbumsPage(query = "") {
    const listEl = document.getElementById("albums-list");
    const countEl = document.getElementById("albums-count");
    if (!listEl || !countEl) return;

    const normalized = query.trim().toLowerCase();
    const filtered = normalized
      ? albumsCatalog.filter(
          (a) =>
            a.title.toLowerCase().includes(normalized) ||
            a.artist.toLowerCase().includes(normalized) ||
            String(a.year).includes(normalized)
        )
      : albumsCatalog;

    const total = albumsCatalog.length;
    if (normalized) {
      countEl.textContent = `${filtered.length} de ${total} ${total === 1 ? "álbum" : "álbuns"}`;
    } else {
      countEl.textContent = `${total} ${total === 1 ? "álbum registrado" : "álbuns registrados"}`;
    }

    listEl.innerHTML = "";
    if (filtered.length === 0) {
      listEl.innerHTML = '<p class="empty-state">Nenhum álbum encontrado para essa busca.</p>';
      return;
    }

    filtered.forEach((album) => {
      listEl.appendChild(renderAlbumCard(album));
    });
  }

  async function init() {
    try {
      const response = await fetch("data/albums.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      albumsCatalog = await response.json();
    } catch (error) {
      const target =
        document.getElementById("featured-album") || document.getElementById("albums-list");
      if (target) {
        target.innerHTML =
          '<p class="empty-state">Não foi possível carregar os álbuns (data/albums.json).</p>';
      }
      console.error(error);
      return;
    }

    const page = document.body.dataset.page;
    if (page === "home") {
      renderHomePage();
    } else if (page === "albums") {
      renderAlbumsPage();
      const searchInput = document.getElementById("album-search");
      if (searchInput) {
        searchInput.addEventListener("input", (event) => {
          renderAlbumsPage(event.target.value);
        });
      }
    }
  }

  init();
})();
