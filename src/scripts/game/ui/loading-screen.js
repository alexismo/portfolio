/**
 * Stepped monochrome PS1 asset loading screen with real-time progress bar,
 * tabular percentage readout, status label, and error/retry state.
 */
export function createLoadingScreen(container) {
  if (!container) {
    return {
      show: () => {},
      update: () => {},
      showError: () => {},
      hide: () => {},
    };
  }

  container.innerHTML = "";

  const card = document.createElement("div");
  card.className = "skate-loading-card";

  const titleEl = document.createElement("h1");
  titleEl.className = "skate-loading-title";
  titleEl.textContent = "Loading…";

  const trackEl = document.createElement("div");
  trackEl.className = "skate-progress-track";
  trackEl.setAttribute("role", "progressbar");
  trackEl.setAttribute("aria-valuemin", "0");
  trackEl.setAttribute("aria-valuemax", "100");
  trackEl.setAttribute("aria-valuenow", "0");

  const fillEl = document.createElement("div");
  fillEl.className = "skate-progress-fill";
  trackEl.appendChild(fillEl);

  const metaEl = document.createElement("div");
  metaEl.className = "skate-loading-meta";

  const labelEl = document.createElement("span");
  labelEl.textContent = "Preparing assets…";

  const pctEl = document.createElement("span");
  pctEl.className = "skate-loading-pct";
  pctEl.textContent = "0%";

  metaEl.append(labelEl, pctEl);

  const errorEl = document.createElement("p");
  errorEl.className = "skate-loading-error";
  errorEl.hidden = true;

  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = "skate-pill skate-pill--solid";
  retryBtn.dataset.loadingRetry = "true";
  retryBtn.textContent = "Retry";
  retryBtn.hidden = true;

  let activeRetry = null;
  retryBtn.addEventListener("click", () => {
    activeRetry?.();
  });

  card.append(titleEl, trackEl, metaEl, errorEl, retryBtn);
  container.appendChild(card);

  const show = (title = "Loading…") => {
    titleEl.textContent = title;
    errorEl.hidden = true;
    retryBtn.hidden = true;
    activeRetry = null;
    fillEl.style.width = "0%";
    pctEl.textContent = "0%";
    labelEl.textContent = "Preparing assets…";
    trackEl.setAttribute("aria-valuenow", "0");
    container.hidden = false;
  };

  const update = ({ percent = 0, loadedCount = 0, totalCount = 0, currentLabel = "" } = {}) => {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    fillEl.style.width = `${clamped}%`;
    pctEl.textContent = `${clamped}%`;
    trackEl.setAttribute("aria-valuenow", String(clamped));
    if (totalCount > 0) {
      labelEl.textContent = `${currentLabel || "Loading"} · ${loadedCount} / ${totalCount}`;
    } else if (currentLabel) {
      labelEl.textContent = currentLabel;
    }
  };

  const showError = (message, onRetry) => {
    titleEl.textContent = "Couldn't load assets";
    errorEl.textContent = message || "Network error while downloading game assets.";
    errorEl.hidden = false;
    activeRetry = typeof onRetry === "function" ? onRetry : null;
    retryBtn.hidden = !activeRetry;
    container.hidden = false;
  };

  const hide = () => {
    container.hidden = true;
    activeRetry = null;
  };

  return { show, update, showError, hide };
}
