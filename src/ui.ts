/**
 * Overlay panel. Everything is created from this module: no HTML files, no
 * dependencies, no host CSS assumptions.
 *
 * Layout rules that keep it out of the game's way:
 *  - the fixed root is pointer-events:none, only the panel itself accepts input
 *  - no element is ever focused and no click is synthesised
 *  - every selector is scoped under #moo-session-insights-root with a si- prefix
 */

import {
  damagePerSecond,
  goldPerMinute,
  lifeDurationMs,
} from "./state";
import type { FeedEntry, LifeSummary, SessionState } from "./types";
import {
  MAX_HEIGHT,
  MAX_WIDTH,
  MIN_HEIGHT,
  MIN_WIDTH,
  PANEL_CSS,
  ROOT_ID,
  STYLE_ID,
} from "./ui-css";
import type { PanelSettings, StorageLike } from "./ui-support";
import {
  STORAGE_KEY,
  defaultSettings,
  feedClass,
  feedLabel,
  fmtAgo,
  fmtDuration,
  fmtNumber,
  healHint,
  kdText,
  lifeLine,
  loadSettings,
  sessionExportJson,
  summaryText,
} from "./ui-support";


const SUMMARY_VISIBLE_MS = 15000;

export interface OverlayMeta {
  readonly connection: "waiting" | "active" | "closed" | "unsupported";
  readonly rx: number;
  readonly tx: number;
  readonly badFrames: number;
  readonly decoder: string;
}

export interface OverlayOptions {
  readonly document?: Document;
  readonly storage?: StorageLike | null;
  readonly onUnload?: () => void;
  readonly onResetSession?: () => void;
}

export interface Overlay {
  mount(): void;
  render(state: SessionState, meta: OverlayMeta, now: number): void;
  destroy(): void;
  show(): void;
  hide(): void;
  isVisible(): boolean;
  toggle(): void;
  toggleCompact(): void;
}

export function createOverlay(options: OverlayOptions = {}): Overlay {
  const doc = options.document ?? document;
  const storage =
    options.storage !== undefined
      ? options.storage
      : (() => {
          try {
            return doc.defaultView?.localStorage ?? null;
          } catch {
            return null;
          }
        })();

  let settings = loadSettings(storage, doc);
  let root: HTMLDivElement | null = null;
  let panel: HTMLDivElement | null = null;
  let body: HTMLDivElement | null = null;
  let chip: HTMLDivElement | null = null;
  let hit: HTMLDivElement | null = null;
  let summaryEl: HTMLDivElement | null = null;
  let summaryBody: HTMLDivElement | null = null;
  let summaryAt: number | null = null;
  let summaryTimer: ReturnType<typeof setTimeout> | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;
  let onViewportResize: (() => void) | null = null;

  const text = new Map<string, HTMLElement>();
  const cells = new Map<string, HTMLElement>();
  let hpFill: HTMLDivElement | null = null;
  let hpText: HTMLElement | null = null;
  let feedList: HTMLUListElement | null = null;
  let feedEmpty: HTMLElement | null = null;
  let footStatus: HTMLElement | null = null;
  let footCounts: HTMLElement | null = null;
  let dot: HTMLElement | null = null;
  let title: HTMLElement | null = null;
  let compactBtn: HTMLButtonElement | null = null;
  let miniHpFill: HTMLDivElement | null = null;
  let miniHp: HTMLElement | null = null;
  let miniGold: HTMLElement | null = null;
  let miniStreak: HTMLElement | null = null;
  let alertEl: HTMLDivElement | null = null;
  let sessionGold: HTMLElement | null = null;
  let livesList: HTMLUListElement | null = null;
  let livesEmpty: HTMLElement | null = null;
  let copyBtn: HTMLButtonElement | null = null;
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let lastState: SessionState | null = null;
  // The life the panel has already seen. A *new* life after this one expands the
  // compact bar; the first life of a page load does not, so a compact panel
  // survives a reload.
  let lastLifeStartedAt: number | null = null;

  function save(): void {
    if (!storage) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch {
        /* storage can be blocked in private mode; position is a nicety */
      }
    }, 150);
  }

  function copySession(): void {
    if (!lastState) return;
    const json = sessionExportJson(lastState, Date.now());
    const flash = (label: string): void => {
      if (!copyBtn) return;
      copyBtn.textContent = label;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copyTimer = null;
        if (copyBtn) copyBtn.textContent = "copy";
      }, 1600);
    };
    // Clipboard access can be refused; the console copy always works.
    const fallback = (): void => {
      console.info(json);
      flash("see console");
    };
    try {
      const clipboard = doc.defaultView?.navigator?.clipboard;
      if (clipboard && typeof clipboard.writeText === "function") {
        clipboard.writeText(json).then(() => flash("copied"), fallback);
        return;
      }
    } catch {
      /* fall through to the console */
    }
    fallback();
  }

  function clampPosition(): void {
    const view = doc.defaultView;
    if (!view) return;
    const width = panel?.offsetWidth || settings.w;
    const height = panel?.offsetHeight || settings.h;
    settings.x = Math.min(Math.max(0, settings.x), Math.max(0, view.innerWidth - Math.min(width, 120)));
    settings.y = Math.min(Math.max(0, settings.y), Math.max(0, view.innerHeight - 32));
    settings.y = Math.max(0, Math.min(settings.y, Math.max(0, view.innerHeight - 32)));
    if (settings.y + height > view.innerHeight) {
      settings.y = Math.max(0, view.innerHeight - height);
    }
  }

  function applyGeometry(): void {
    if (!panel) return;
    panel.classList.toggle("si-mini", settings.compact);
    panel.style.left = `${Math.round(settings.x)}px`;
    panel.style.top = `${Math.round(settings.y)}px`;
    if (settings.compact) {
      panel.style.width = "";
      panel.style.height = "";
    } else {
      panel.style.width = `${Math.round(settings.w)}px`;
      panel.style.height = settings.collapsed ? "auto" : `${Math.round(settings.h)}px`;
    }
    panel.classList.toggle("si-collapsed", settings.collapsed && !settings.compact);
    if (compactBtn) {
      compactBtn.textContent = settings.compact ? "full" : "min";
      compactBtn.title = settings.compact
        ? "Back to the full panel (Alt+Shift+C)"
        : "Compact one-line mode (Alt+Shift+C)";
    }
    if (hit) {
      hit.hidden = !settings.visible || settings.compact;
      hit.style.left = `${Math.round(settings.x)}px`;
      hit.style.top = `${Math.round(
        settings.y + (settings.compact ? 44 : panel.offsetHeight || settings.h) + 6,
      )}px`;
    }
    if (summaryEl) {
      // Keep the summary beside the panel instead of covering the live numbers.
      const view = doc.defaultView;
      const viewportW = view?.innerWidth ?? 1024;
      const viewportH = view?.innerHeight ?? 768;
      const width = Math.round(Math.max(220, settings.w));
      const panelWidth = panel?.offsetWidth ?? settings.w;
      let left = Math.round(settings.x + panelWidth + 8);
      if (left + width > viewportW - 8) left = Math.max(8, Math.round(settings.x - width - 8));
      summaryEl.style.left = `${left}px`;
      summaryEl.style.top = `${Math.max(8, Math.min(Math.round(settings.y), viewportH - 140))}px`;
      summaryEl.style.width = `${width}px`;
    }
  }

  function setVisible(visible: boolean): void {
    settings.visible = visible;
    if (panel) panel.hidden = !visible;
    if (hit) hit.hidden = !visible;
    if (summaryEl && !visible) summaryEl.hidden = true;
    if (chip) chip.hidden = visible;
    save();
  }

  function setCompact(compact: boolean): void {
    if (settings.compact === compact) return;
    settings.compact = compact;
    if (compact && alertEl) alertEl.hidden = true;
    applyGeometry();
    save();
  }

  function showSummary(summary: LifeSummary, now: number): void {
    if (!summaryEl || !summaryBody) return;
    summaryAt = summary.endedAt;
    summaryBody.textContent = `${summaryText(summary)} Age ${summary.age ?? "--"}. Kills in life: ${summary.kills}. Gold this life: ${Math.round(
      summary.goldEarned,
    )}.`;
    summaryEl.hidden = !settings.visible || settings.compact;
    applyGeometry();
    if (summaryTimer) clearTimeout(summaryTimer);
    summaryTimer = setTimeout(() => {
      summaryTimer = null;
      if (summaryEl) summaryEl.hidden = true;
    }, SUMMARY_VISIBLE_MS);
    void now;
  }

  function buildPanel(): void {
    root = doc.createElement("div");
    root.id = ROOT_ID;

    panel = doc.createElement("div");
    panel.className = "si-panel";
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "Session Insights telemetry");

    const head = doc.createElement("div");
    head.className = "si-head";

    dot = doc.createElement("span");
    dot.className = "si-dot";

    title = doc.createElement("span");
    title.className = "si-title";
    title.textContent = "Session Insights";

    const compactBtnLocal = doc.createElement("button");
    compactBtnLocal.className = "si-btn si-compact";
    compactBtnLocal.type = "button";
    compactBtnLocal.tabIndex = -1;
    compactBtnLocal.title = "Compact one-line mode (Alt+Shift+C)";
    compactBtnLocal.textContent = "min";
    compactBtnLocal.addEventListener("click", (event) => {
      event.stopPropagation();
      setCompact(!settings.compact);
    });
    compactBtn = compactBtnLocal;

    const collapse = doc.createElement("button");
    collapse.className = "si-btn si-collapse";
    collapse.type = "button";
    collapse.tabIndex = -1;
    collapse.title = "Collapse or expand the panel";
    collapse.textContent = "-";
    collapse.addEventListener("click", (event) => {
      event.stopPropagation();
      settings.collapsed = !settings.collapsed;
      applyGeometry();
      save();
    });

    const hide = doc.createElement("button");
    hide.className = "si-btn";
    hide.type = "button";
    hide.tabIndex = -1;
    hide.title = "Hide the panel (Alt+Shift+S)";
    hide.textContent = "x";
    hide.addEventListener("click", (event) => {
      event.stopPropagation();
      setVisible(false);
    });

    head.append(dot, title, compactBtnLocal, collapse, hide);
    panel.appendChild(head);

    // The one-line mode: health bar, health, gold, streak.
    const mini = doc.createElement("div");
    mini.className = "si-mini-bar";
    const miniTrack = doc.createElement("div");
    miniTrack.className = "si-hp-track";
    miniHpFill = doc.createElement("div");
    miniHpFill.className = "si-hp-fill";
    miniTrack.appendChild(miniHpFill);
    miniHp = doc.createElement("span");
    miniHp.className = "si-mini-value";
    miniHp.textContent = "--/--";
    miniGold = doc.createElement("span");
    miniGold.className = "si-mini-value si-dim";
    miniGold.textContent = "G --";
    miniStreak = doc.createElement("span");
    miniStreak.className = "si-mini-value si-dim";
    miniStreak.textContent = "--";
    mini.append(miniTrack, miniHp, miniGold, miniStreak);
    panel.appendChild(mini);

    body = doc.createElement("div");
    body.className = "si-body";
    panel.appendChild(body);

    const alert = doc.createElement("div");
    alert.className = "si-alert";
    alert.hidden = true;
    alertEl = alert;
    body.appendChild(alert);

    const hpRow = doc.createElement("div");
    hpRow.className = "si-row";
    const hpLabel = doc.createElement("span");
    hpLabel.className = "si-label";
    hpLabel.textContent = "HP";
    const track = doc.createElement("div");
    track.className = "si-hp-track";
    hpFill = doc.createElement("div");
    hpFill.className = "si-hp-fill";
    track.appendChild(hpFill);
    hpText = doc.createElement("span");
    hpText.className = "si-value";
    hpText.textContent = "--";
    hpRow.append(hpLabel, track, hpText);
    body.appendChild(hpRow);

    const resGrid = doc.createElement("div");
    resGrid.className = "si-res";
    for (const [key, label] of [
      ["food", "Food"],
      ["wood", "Wood"],
      ["stone", "Stone"],
      ["gold", "Gold"],
    ] as const) {
      const cell = doc.createElement("div");
      cell.className = "si-cell";
      const cellLabel = doc.createElement("span");
      cellLabel.className = "si-label";
      cellLabel.textContent = label;
      const value = doc.createElement("span");
      value.className = "si-value";
      value.textContent = "--";
      cell.append(cellLabel, value);
      cells.set(key, value);
      resGrid.appendChild(cell);
    }
    body.appendChild(resGrid);

    const stats = doc.createElement("div");
    stats.className = "si-stats";
    for (const [key, label] of [
      ["kills", "Kills"],
      ["streak", "Streak"],
      ["deaths", "Deaths"],
      ["gpm", "Gold/min"],
      ["life", "This life"],
      ["age", "Age"],
    ] as const) {
      const stat = doc.createElement("div");
      stat.className = "si-stat";
      const statLabel = doc.createElement("span");
      statLabel.className = "si-label";
      statLabel.textContent = label;
      const statValue = doc.createElement("span");
      statValue.className = "si-value";
      statValue.textContent = "--";
      stat.append(statLabel, statValue);
      text.set(key, statValue);
      stats.appendChild(stat);
    }
    body.appendChild(stats);

    const session = doc.createElement("div");
    session.className = "si-session";
    const sessionHead = doc.createElement("div");
    sessionHead.className = "si-session-head";
    const sessionTitle = doc.createElement("span");
    sessionTitle.className = "si-feed-title";
    sessionTitle.textContent = "Session";
    sessionGold = doc.createElement("span");
    sessionGold.className = "si-session-gold";
    sessionGold.textContent = "0g";
    const reset = doc.createElement("button");
    reset.className = "si-link";
    reset.type = "button";
    reset.tabIndex = -1;
    reset.title = "Clear the stored session totals and life history (this life keeps counting)";
    reset.textContent = "reset";
    reset.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onResetSession?.();
    });
    sessionHead.append(sessionTitle, sessionGold, reset);
    const sessionGrid = doc.createElement("div");
    sessionGrid.className = "si-res";
    for (const [key, label] of [
      ["sessionKills", "Kills"],
      ["sessionDeaths", "Deaths"],
      ["sessionKd", "K/D"],
      ["sessionBest", "Best"],
    ] as const) {
      const cell = doc.createElement("div");
      cell.className = "si-cell";
      const cellLabel = doc.createElement("span");
      cellLabel.className = "si-label";
      cellLabel.textContent = label;
      const value = doc.createElement("span");
      value.className = "si-value";
      value.textContent = "--";
      cell.append(cellLabel, value);
      text.set(key, value);
      sessionGrid.appendChild(cell);
    }
    session.append(sessionHead, sessionGrid);
    body.appendChild(session);

    const feed = doc.createElement("div");
    feed.className = "si-feed";
    const feedTitle = doc.createElement("div");
    feedTitle.className = "si-feed-title";
    feedTitle.textContent = "Damage and heals";
    feedList = doc.createElement("ul");
    feedList.className = "si-feed-list";
    feedEmpty = doc.createElement("div");
    feedEmpty.className = "si-feed-empty";
    feedEmpty.textContent = "No combat events yet.";
    feed.append(feedTitle, feedList, feedEmpty);
    body.appendChild(feed);

    const lives = doc.createElement("div");
    lives.className = "si-lives";
    const livesTitle = doc.createElement("div");
    livesTitle.className = "si-feed-title";
    livesTitle.textContent = "Recent lives";
    livesList = doc.createElement("ul");
    livesList.className = "si-feed-list";
    livesEmpty = doc.createElement("div");
    livesEmpty.className = "si-feed-empty";
    livesEmpty.textContent = "No finished lives yet.";
    lives.append(livesTitle, livesList, livesEmpty);
    body.appendChild(lives);

    const foot = doc.createElement("div");
    foot.className = "si-foot";
    footStatus = doc.createElement("span");
    footStatus.textContent = "starting";
    footCounts = doc.createElement("span");
    footCounts.textContent = "rx 0 tx 0";
    const unload = doc.createElement("button");
    unload.className = "si-link";
    unload.type = "button";
    unload.tabIndex = -1;
    unload.title = "Remove Session Insights (Alt+Shift+U)";
    unload.textContent = "unload";
    unload.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onUnload?.();
    });
    copyBtn = doc.createElement("button");
    copyBtn.className = "si-link";
    copyBtn.type = "button";
    copyBtn.tabIndex = -1;
    copyBtn.title = "Copy this session as JSON";
    copyBtn.textContent = "copy";
    copyBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      copySession();
    });
    foot.append(footStatus, footCounts, copyBtn, unload);
    body.appendChild(foot);

    const resize = doc.createElement("div");
    resize.className = "si-resize";
    resize.title = "Resize";
    panel.appendChild(resize);

    // Keep panel input away from the game's global handlers without ever
    // taking focus.
    panel.addEventListener("pointerdown", (event) => event.stopPropagation());
    panel.addEventListener("mousedown", (event) => event.stopPropagation());
    panel.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });

    let drag: { pointerId: number; startX: number; startY: number; originX: number; originY: number } | null = null;
    head.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if ((event.target as HTMLElement).closest(".si-btn")) return;
      event.preventDefault();
      event.stopPropagation();
      drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: settings.x,
        originY: settings.y,
      };
      head.setPointerCapture(event.pointerId);
      head.classList.add("si-dragging");
    });
    head.addEventListener("pointermove", (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      settings.x = drag.originX + (event.clientX - drag.startX);
      settings.y = drag.originY + (event.clientY - drag.startY);
      clampPosition();
      applyGeometry();
    });
    const endDrag = (event: PointerEvent): void => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      drag = null;
      head.classList.remove("si-dragging");
      try {
        head.releasePointerCapture(event.pointerId);
      } catch {
        /* pointer may already be gone */
      }
      save();
    };
    head.addEventListener("pointerup", endDrag);
    head.addEventListener("pointercancel", endDrag);

    let resizeState: { pointerId: number; startX: number; startY: number; originW: number; originH: number } | null =
      null;
    resize.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      resizeState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originW: panel?.offsetWidth ?? settings.w,
        originH: panel?.offsetHeight ?? settings.h,
      };
      resize.setPointerCapture(event.pointerId);
    });
    resize.addEventListener("pointermove", (event) => {
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;
      settings.w = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, resizeState.originW + (event.clientX - resizeState.startX)));
      settings.h = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, resizeState.originH + (event.clientY - resizeState.startY)));
      applyGeometry();
    });
    const endResize = (event: PointerEvent): void => {
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;
      resizeState = null;
      try {
        resize.releasePointerCapture(event.pointerId);
      } catch {
        /* pointer may already be gone */
      }
      save();
    };
    resize.addEventListener("pointerup", endResize);
    resize.addEventListener("pointercancel", endResize);

    hit = doc.createElement("div");
    hit.className = "si-hit si-quiet";
    hit.textContent = "last hit: none";

    chip = doc.createElement("div");
    chip.className = "si-chip";
    chip.textContent = "SI active";
    chip.hidden = true;

    summaryEl = doc.createElement("div");
    summaryEl.className = "si-summary";
    summaryEl.hidden = true;
    const summaryTitle = doc.createElement("h3");
    summaryTitle.textContent = "Life summary";
    summaryBody = doc.createElement("p");
    const summaryClose = doc.createElement("button");
    summaryClose.className = "si-btn";
    summaryClose.type = "button";
    summaryClose.tabIndex = -1;
    summaryClose.textContent = "close";
    summaryClose.title = "Dismiss";
    summaryClose.addEventListener("click", (event) => {
      event.stopPropagation();
      if (summaryEl) summaryEl.hidden = true;
    });
    const summaryFoot = doc.createElement("div");
    summaryFoot.className = "si-foot";
    summaryFoot.appendChild(summaryClose);
    summaryEl.append(summaryTitle, summaryBody, summaryFoot);

    root.append(panel, hit, chip, summaryEl);
    (doc.body || doc.documentElement).appendChild(root);
    applyGeometry();
    setVisible(settings.visible);
  }

  return {
    mount(): void {
      if (destroyed || root) return;
      const style = doc.getElementById(STYLE_ID) ?? doc.createElement("style");
      style.id = STYLE_ID;
      style.textContent = PANEL_CSS;
      (doc.head || doc.documentElement).appendChild(style);
      buildPanel();
      const view = doc.defaultView;
      onViewportResize = () => {
        clampPosition();
        applyGeometry();
      };
      view?.addEventListener("resize", onViewportResize);
    },

    render(state: SessionState, meta: OverlayMeta, now: number): void {
      if (!panel || destroyed) return;
      lastState = state;

      const dotOn = meta.connection === "active";
      if (dot) {
        dot.classList.toggle("si-on", dotOn);
        dot.classList.toggle("si-warn", meta.connection === "closed" || meta.badFrames > 0);
      }
      if (title) title.textContent = state.name ? `Session Insights - ${state.name}` : "Session Insights";

      const maxHealth = state.maxHealth ?? 100;
      const health = state.health;
      const healthPct = health === null ? 0 : Math.min(100, Math.max(0, (health / maxHealth) * 100));
      if (hpFill) {
        hpFill.style.width = `${healthPct.toFixed(1)}%`;
        hpFill.classList.toggle("si-low", healthPct <= 33);
      }
      if (miniHpFill) {
        miniHpFill.style.width = `${healthPct.toFixed(1)}%`;
        miniHpFill.classList.toggle("si-low", healthPct <= 33);
      }
      if (hpText) hpText.textContent = health === null ? "--" : `${Math.round(health)}/${Math.round(maxHealth)}`;
      if (miniHp) miniHp.textContent = health === null ? "--/--" : `${Math.round(health)}/${Math.round(maxHealth)}`;
      if (miniGold) miniGold.textContent = `G ${fmtNumber(state.gold)}`;
      if (miniStreak) miniStreak.textContent = state.streak > 0 ? `x${state.streak}` : "--";

      const hint = healHint(state);
      if (alertEl) {
        alertEl.textContent = hint ?? "";
        alertEl.hidden = hint === null || settings.compact;
      }
      panel.classList.toggle("si-low-hp", hint !== null);
      if (sessionGold) sessionGold.textContent = `${Math.round(state.totals.goldEarned)}g`;

      const values: Record<string, string> = {
        food: fmtNumber(state.food),
        wood: fmtNumber(state.wood),
        stone: fmtNumber(state.stone),
        gold: fmtNumber(state.gold),
        kills: String(state.kills),
        streak: state.streak > 0 ? `x${state.streak}` : "--",
        deaths: String(state.deaths),
        gpm: fmtNumber(goldPerMinute(state, now)),
        life: fmtDuration(lifeDurationMs(state, now)),
        age: state.age === null ? "--" : String(Math.round(state.age)),
        sessionKills: String(state.totals.kills),
        sessionDeaths: String(state.totals.deaths),
        sessionKd: kdText(state.totals),
        sessionBest: state.totals.bestStreak > 0 ? `x${state.totals.bestStreak}` : "--",
      };
      for (const [key, el] of cells) el.textContent = values[key] ?? "--";
      for (const [key, el] of text) el.textContent = values[key] ?? "--";

      if (feedList && feedEmpty) {
        feedList.replaceChildren();
        if (state.feed.length === 0) {
          feedEmpty.hidden = false;
        } else {
          feedEmpty.hidden = true;
          for (const entry of state.feed) {
            const item = doc.createElement("li");
            item.className = feedClass(entry);
            const amount = doc.createElement("span");
            amount.textContent = feedLabel(entry);
            const when = doc.createElement("span");
            when.textContent = fmtAgo(entry.at, now);
            item.append(amount, when);
            feedList.appendChild(item);
          }
        }
      }

      if (livesList && livesEmpty) {
        livesList.replaceChildren();
        const recent = state.history.slice(0, 3);
        livesEmpty.hidden = recent.length > 0;
        for (const summary of recent) {
          const item = doc.createElement("li");
          const label = doc.createElement("span");
          label.textContent = lifeLine(summary);
          const when = doc.createElement("span");
          when.textContent = fmtAgo(summary.endedAt, now);
          item.append(label, when);
          livesList.appendChild(item);
        }
      }

      if (footStatus) {
        const status =
          meta.connection === "waiting"
            ? "waiting for socket"
            : meta.connection === "unsupported"
              ? "WebSocket unavailable"
              : meta.connection === "closed"
                ? "socket closed"
                : "active";
        footStatus.textContent = `${status} | ${meta.decoder}`;
      }
      if (footCounts) {
        footCounts.textContent = `rx ${meta.rx} tx ${meta.tx}${meta.badFrames > 0 ? ` bad ${meta.badFrames}` : ""}`;
      }

      if (hit) {
        const dps = damagePerSecond(state, now);
        const dpsText = dps > 0 ? ` - ${dps}/s taken` : "";
        if (state.lastHit) {
          hit.classList.remove("si-quiet");
          hit.textContent = `last hit: -${state.lastHit.amount} (${fmtAgo(state.lastHit.at, now)})${
            state.lastHit.healthAfter !== null ? `, hp ${Math.round(state.lastHit.healthAfter)}` : ""
          }${dpsText}`;
        } else {
          hit.classList.add("si-quiet");
          hit.textContent = dpsText ? `no recent hit${dpsText}` : "last hit: none";
        }
        hit.hidden = !settings.visible || settings.compact;
      }

      // A new life after the one we have seen expands the one-line panel. The
      // first life of a page load is recorded without expanding.
      if (state.lifeStartedAt !== null) {
        if (lastLifeStartedAt !== null && state.lifeStartedAt !== lastLifeStartedAt) {
          setCompact(false);
        }
        lastLifeStartedAt = state.lifeStartedAt;
      }

      if (state.lastLife && state.summaryAt !== null && state.summaryAt !== summaryAt) {
        showSummary(state.lastLife, now);
      }
      applyGeometry();
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      if (summaryTimer) clearTimeout(summaryTimer);
      if (saveTimer) clearTimeout(saveTimer);
      if (onViewportResize) {
        doc.defaultView?.removeEventListener("resize", onViewportResize);
        onViewportResize = null;
      }
      doc.getElementById(STYLE_ID)?.remove();
      root?.remove();
      root = null;
      panel = null;
      body = null;
      chip = null;
      hit = null;
      summaryEl = null;
      summaryBody = null;
      feedList = null;
      feedEmpty = null;
      footStatus = null;
      footCounts = null;
      dot = null;
      title = null;
      hpFill = null;
      hpText = null;
      compactBtn = null;
      miniHpFill = null;
      miniHp = null;
      miniGold = null;
      miniStreak = null;
      alertEl = null;
      sessionGold = null;
      livesList = null;
      livesEmpty = null;
      copyBtn = null;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = null;
      lastState = null;
      lastLifeStartedAt = null;
      text.clear();
      cells.clear();
    },

    show(): void {
      setVisible(true);
    },

    hide(): void {
      setVisible(false);
    },

    isVisible(): boolean {
      return settings.visible;
    },

    toggle(): void {
      setVisible(!settings.visible);
    },

    toggleCompact(): void {
      setCompact(!settings.compact);
    },
  };
}
