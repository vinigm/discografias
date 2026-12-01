(() => {
  const RATINGS_STORAGE_KEY = "discografias:ratings:v1";
  const STATUS_STORAGE_KEY = "discografias:status:v1";

  let albumsCatalog = [];
  let savedRatings = loadStorageObject(RATINGS_STORAGE_KEY);
  let savedStatuses = loadStorageObject(STATUS_STORAGE_KEY);

  let currentFilter = "all";
  let currentQuery = "";
  let currentGenre = "all";
  let showEmptyDecades = true;
  const selectedBands = new Set();
  let bandSidebarQuery = "";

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

  function getAlbumStatus(album) {
    if (Object.prototype.hasOwnProperty.call(savedStatuses, album.id)) {
      const s = savedStatuses[album.id];
      if (s === "listened" || s === "listening" || s === "want") return s;
    }
    if (album.status === "listening" || album.status === "want" || album.status === "listened") {
      return album.status;
    }
    return "listened";
  }

  function getStatusLabel(status) {
    if (status === "listening") return "Ouvindo agora";
    if (status === "want") return "Quero ouvir";
    return "Escutado";
  }

  function setAlbumStatus(albumId, status) {
    savedStatuses[albumId] = status;
    saveStorageObject(STATUS_STORAGE_KEY, savedStatuses);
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
    saveStorageObject(RATINGS_STORAGE_KEY, savedRatings);
  }

  function clearAlbumRatings(albumId) {
    delete savedRatings[albumId];
    saveStorageObject(RATINGS_STORAGE_KEY, savedRatings);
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

    const status = getAlbumStatus(album);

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

        <div class="status-toggle" role="group" aria-label="Status do álbum">
          <button type="button" class="status-btn${status === "listened" ? " active" : ""}" data-status-value="listened">Escutado</button>
          <button type="button" class="status-btn${status === "listening" ? " active" : ""}" data-status-value="listening">Ouvindo</button>
          <button type="button" class="status-btn${status === "want" ? " active" : ""}" data-status-value="want">Quero ouvir</button>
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

    function flashSaved(msg = "Nota salva automaticamente") {
      saveHintEl.textContent = msg;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveHintEl.textContent = "Notas salvas neste navegador";
      }, 1800);
    }

    card.querySelectorAll(".status-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextStatus = btn.dataset.statusValue;
        setAlbumStatus(album.id, nextStatus);
        card.querySelectorAll(".status-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.statusValue === nextStatus);
        });
        flashSaved(`Marcado como "${getStatusLabel(nextStatus)}"`);

        // Update page eyebrow if viewing a single album on ouvindo-agora.html?album=...
        const eyebrowEl = document.querySelector(".section-intro .eyebrow");
        const params = new URLSearchParams(window.location.search);
        if (eyebrowEl && params.get("album")) {
          eyebrowEl.textContent = getStatusLabel(nextStatus);
        }
      });
    });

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
          <p class="section-subtitle">Dê uma nota de 0 a 10 para cada faixa — marque como <strong>Ouvindo</strong> para manter na página Ouvindo agora.</p>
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
            } · dê notas de 0 a 10 para cada faixa e marque como Escutado ao finalizar.`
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
        b.ratedCount - a.ratedCount ||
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
              <span class="big-number-score">${bestBand.average.toFixed(1)}</span>
              <span class="big-number-score-scale">/ 10</span>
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
              <span class="big-number-score-scale">/ 10</span>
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
              <span class="big-number-score">${bestAlbum.average.toFixed(1)}</span>
              <span class="big-number-score-scale">/ 10</span>
            </div>
            <span class="big-number-meta">${bestAlbum.ratedCount}/${bestAlbum.totalCount} faixas</span>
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
              <span class="big-number-score-scale">/ 10</span>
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
              <span class="big-number-score">${bestGenre.average.toFixed(1)}</span>
              <span class="big-number-score-scale">/ 10</span>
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
              <span class="big-number-score-scale">/ 10</span>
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
            <span class="big-number-score${overallAvg === null ? " is-empty" : ""}">${overallAvg === null ? "—" : overallAvg.toFixed(1)}</span>
            <span class="big-number-score-scale">/ 10</span>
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
        const widthPct = Math.min(100, Math.max(0, genre.average * 10));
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
          <span class="ranking-score">${genre.average.toFixed(1)}</span>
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
        const widthPct = Math.min(100, Math.max(0, band.average * 10));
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
          <span class="ranking-score">${band.average.toFixed(1)}</span>
        `;
        bandListEl.appendChild(row);
      });
    }

    // Render Top Rated Albums section (shown when >= 1 album has ratings)
    if (topAlbumsSection && topAlbumsListEl && topAlbumsMetaEl) {
      if (sortedRatedAlbums.length === 0) {
        topAlbumsSection.hidden = true;
      } else {
        topAlbumsSection.hidden = false;
        topAlbumsMetaEl.textContent = `${sortedRatedAlbums.length} ${
          sortedRatedAlbums.length === 1 ? "álbum" : "álbuns"
        } ordenados por nota`;
        topAlbumsListEl.innerHTML = "";
        sortedRatedAlbums.forEach((item, idx) => {
          const row = document.createElement("a");
          row.className = "top-album-row";
          row.href = `ouvindo-agora.html?album=${encodeURIComponent(item.album.id)}`;
          row.innerHTML = `
            <span class="top-album-rank">${idx + 1}</span>
            <img src="${escapeHtml(item.album.cover)}" alt="" class="top-album-cover" loading="lazy">
            <div class="top-album-info">
              <span class="top-album-title">${escapeHtml(item.album.title)}</span>
              <span class="top-album-artist">${escapeHtml(item.album.artist)} · ${item.album.year}</span>
            </div>
            <span class="top-album-score">${item.average.toFixed(1)}</span>
          `;
          topAlbumsListEl.appendChild(row);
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
      `${album.title} de ${album.artist} (${album.year}) — Nota final: ${average === null ? "sem nota" : `${average.toFixed(1)} de 10`}`
    );

    const scoreNum = average === null ? "—" : average.toFixed(1);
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
        <span class="tile-score-scale">/ 10</span>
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

    renderBandsSidebar(statusScoped, renderAlbumsPage);

    const normalized = currentQuery.trim().toLowerCase();

    const filtered = statusScoped.filter((album) => {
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

    const bandSuffix =
      selectedBands.size > 0
        ? ` · ${selectedBands.size} ${selectedBands.size === 1 ? "banda selecionada" : "bandas selecionadas"}`
        : "";

    countEl.textContent = `${filtered.length} ${
      filtered.length === 1 ? `álbum ${singularFilterLabel}` : `álbuns ${filterLabel}`
    }${bandSuffix}`;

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
      average !== null ? `<span class="timeline-album-score">${average.toFixed(1)}</span>` : "";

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

    const statusScoped =
      currentFilter === "all"
        ? inRange
        : inRange.filter((album) => getAlbumStatus(album) === currentFilter);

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
    const genreSuffix = currentGenre === "all" ? "" : ` · ${currentGenre}`;
    const bandSuffix =
      selectedBands.size > 0
        ? ` · ${selectedBands.size} ${selectedBands.size === 1 ? "banda" : "bandas"}`
        : "";
    summaryEl.textContent = `${TIMELINE_START_YEAR} — ${TIMELINE_END_YEAR}${statusSuffix}${genreSuffix}${bandSuffix} · ${filtered.length} ${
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
      const response = await fetch("data/albums.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      albumsCatalog = await response.json();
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
