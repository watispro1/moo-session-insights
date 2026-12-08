/**
 * Namespaced stylesheet for the Session Insights overlay.
 *
 * Every selector is scoped under the root id and every class uses the si-
 * prefix so game CSS cannot collide with the panel, and the panel cannot leak
 * styles into the game.
 */

export const ROOT_ID = "moo-session-insights-root";
export const STYLE_ID = "moo-session-insights-style";
export const MIN_WIDTH = 210;
export const MAX_WIDTH = 460;
export const MIN_HEIGHT = 150;
export const MAX_HEIGHT = 560;

export const PANEL_CSS = `
#${ROOT_ID} {
  position: fixed;
  inset: 0;
  z-index: 999999;
  pointer-events: none;
  font-family: "Trebuchet MS", "Segoe UI", system-ui, sans-serif;
  font-size: 12px;
  line-height: 1.3;
  color: #e8f2e2;
  text-align: left;
  letter-spacing: 0;
  text-shadow: none;
  box-sizing: border-box;
}
#${ROOT_ID} *, #${ROOT_ID} *::before, #${ROOT_ID} *::after { box-sizing: border-box; }
#${ROOT_ID} .si-panel {
  position: fixed;
  pointer-events: auto;
  width: 248px;
  min-width: ${MIN_WIDTH}px;
  max-width: ${MAX_WIDTH}px;
  min-height: ${MIN_HEIGHT}px;
  max-height: ${MAX_HEIGHT}px;
  display: flex;
  flex-direction: column;
  background: #0b110d;
  border: 1px solid rgba(126, 229, 89, 0.45);
  border-radius: 6px;
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45);
  overflow: hidden;
  user-select: none;
}
#${ROOT_ID} .si-panel[hidden] { display: none; }
#${ROOT_ID} .si-panel.si-mini {
  width: auto;
  min-width: 0;
  max-width: none;
  min-height: 0;
  height: auto !important;
}
#${ROOT_ID} .si-panel.si-mini .si-body,
#${ROOT_ID} .si-panel.si-mini .si-resize,
#${ROOT_ID} .si-panel.si-mini .si-collapse,
#${ROOT_ID} .si-panel.si-mini .si-title { display: none; }
#${ROOT_ID} .si-mini-bar {
  display: none;
  align-items: center;
  gap: 6px;
  padding: 3px 8px 5px;
}
#${ROOT_ID} .si-panel.si-mini .si-mini-bar { display: flex; }
#${ROOT_ID} .si-mini-bar .si-hp-track { width: 64px; flex: 0 0 64px; }
#${ROOT_ID} .si-mini-value {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #ffffff;
  white-space: nowrap;
}
#${ROOT_ID} .si-mini-value.si-dim { color: #8fa88a; }
#${ROOT_ID} .si-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px 5px 8px;
  background: rgba(126, 229, 89, 0.12);
  border-bottom: 1px solid rgba(126, 229, 89, 0.25);
  cursor: grab;
  touch-action: none;
}
#${ROOT_ID} .si-head.si-dragging { cursor: grabbing; }
#${ROOT_ID} .si-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #6b6b6b;
  flex: 0 0 auto;
}
#${ROOT_ID} .si-dot.si-on { background: #7ee559; box-shadow: 0 0 6px rgba(126, 229, 89, 0.8); }
#${ROOT_ID} .si-dot.si-warn { background: #e5b559; }
#${ROOT_ID} .si-title {
  flex: 1 1 auto;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #cde8bf;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${ROOT_ID} .si-btn {
  pointer-events: auto;
  appearance: none;
  background: transparent;
  border: 1px solid rgba(126, 229, 89, 0.3);
  border-radius: 3px;
  color: #cde8bf;
  font: inherit;
  font-size: 11px;
  line-height: 1;
  padding: 3px 5px;
  cursor: pointer;
}
#${ROOT_ID} .si-btn:hover { background: rgba(126, 229, 89, 0.18); color: #ffffff; }
#${ROOT_ID} .si-body {
  flex: 1 1 auto;
  padding: 7px 8px 6px;
  overflow: auto;
  scrollbar-width: thin;
}
#${ROOT_ID} .si-panel.si-collapsed .si-body,
#${ROOT_ID} .si-panel.si-collapsed .si-resize { display: none; }
#${ROOT_ID} .si-panel.si-collapsed { min-height: 0; height: auto !important; }
#${ROOT_ID} .si-row { display: flex; align-items: baseline; gap: 6px; margin-bottom: 5px; }
#${ROOT_ID} .si-label {
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #8fa88a;
}
#${ROOT_ID} .si-value { font-variant-numeric: tabular-nums; color: #ffffff; }
#${ROOT_ID} .si-hp-track {
  position: relative;
  flex: 1 1 auto;
  height: 9px;
  background: rgba(255, 255, 255, 0.09);
  border-radius: 2px;
  overflow: hidden;
}
#${ROOT_ID} .si-hp-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  background: linear-gradient(90deg, #57923c, #7ee559);
  transition: width 120ms linear;
}
#${ROOT_ID} .si-hp-fill.si-low { background: linear-gradient(90deg, #8f2f2f, #e55959); }
#${ROOT_ID} .si-res {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  margin: 2px 0 6px;
}
#${ROOT_ID} .si-cell {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 3px;
  padding: 3px 4px;
}
#${ROOT_ID} .si-cell .si-label { display: block; font-size: 9px; }
#${ROOT_ID} .si-cell .si-value { display: block; font-size: 13px; }
#${ROOT_ID} .si-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 6px;
  margin-bottom: 6px;
}
#${ROOT_ID} .si-stat { display: flex; flex-direction: column; gap: 0; min-width: 0; }
#${ROOT_ID} .si-stat .si-label { font-size: 9px; white-space: nowrap; }
#${ROOT_ID} .si-stat .si-value { font-size: 12px; white-space: nowrap; }
#${ROOT_ID} .si-feed {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 5px;
  margin-top: 1px;
  min-height: 18px;
}
#${ROOT_ID} .si-feed-title {
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #8fa88a;
  margin-bottom: 3px;
}
#${ROOT_ID} .si-feed-list { list-style: none; margin: 0; padding: 0; }
#${ROOT_ID} .si-feed-list li {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  font-variant-numeric: tabular-nums;
  color: #d8e6d2;
}
#${ROOT_ID} .si-feed-list li.si-taken { color: #f0a2a2; }
#${ROOT_ID} .si-feed-list li.si-dealt { color: #e8e2a2; }
#${ROOT_ID} .si-feed-list li.si-heal { color: #9fe59f; }
#${ROOT_ID} .si-feed-empty { color: #6f816c; font-style: italic; }
#${ROOT_ID} .si-alert {
  margin-bottom: 6px;
  padding: 3px 6px;
  border: 1px solid rgba(229, 89, 89, 0.55);
  border-radius: 3px;
  background: rgba(60, 12, 12, 0.55);
  color: #ffc9c9;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
#${ROOT_ID} .si-alert[hidden] { display: none; }
#${ROOT_ID} .si-panel.si-low-hp {
  border-color: rgba(229, 89, 89, 0.85);
  animation: si-alert-pulse 1000ms ease-in-out infinite;
}
@keyframes si-alert-pulse {
  0%, 100% { box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45); }
  50% { box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45), 0 0 0 2px rgba(229, 89, 89, 0.55); }
}
@media (prefers-reduced-motion: reduce) {
  #${ROOT_ID} .si-panel.si-low-hp { animation: none; }
}
#${ROOT_ID} .si-session {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 5px;
  margin-bottom: 6px;
}
#${ROOT_ID} .si-session-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 3px;
}
#${ROOT_ID} .si-session-head .si-feed-title { margin-bottom: 0; }
#${ROOT_ID} .si-session-gold {
  margin-left: auto;
  font-size: 10px;
  color: #8fa88a;
  font-variant-numeric: tabular-nums;
}
#${ROOT_ID} .si-lives {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 5px;
  margin-bottom: 6px;
}
#${ROOT_ID} .si-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  margin-top: 6px;
  padding-top: 5px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 9px;
  color: #7f947a;
}
#${ROOT_ID} .si-foot .si-link,
#${ROOT_ID} .si-session-head .si-link {
  appearance: none;
  background: none;
  border: none;
  color: #a9c9a0;
  font: inherit;
  font-size: 9px;
  padding: 0;
  cursor: pointer;
  text-decoration: underline;
}
#${ROOT_ID} .si-resize {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
  touch-action: none;
  background: linear-gradient(135deg, transparent 50%, rgba(126, 229, 89, 0.5) 50%);
  border-bottom-right-radius: 5px;
}
#${ROOT_ID} .si-hit {
  position: fixed;
  pointer-events: none;
  padding: 3px 7px;
  border-radius: 3px;
  background: rgba(30, 12, 12, 0.86);
  border: 1px solid rgba(229, 89, 89, 0.55);
  color: #ffc9c9;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
#${ROOT_ID} .si-hit.si-quiet {
  background: rgba(12, 18, 14, 0.7);
  border-color: rgba(255, 255, 255, 0.14);
  color: #93a58d;
}
#${ROOT_ID} .si-summary {
  position: fixed;
  pointer-events: auto;
  width: 248px;
  padding: 8px 9px;
  border-radius: 6px;
  background: rgba(10, 15, 12, 0.95);
  border: 1px solid rgba(126, 229, 89, 0.45);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
#${ROOT_ID} .si-summary[hidden] { display: none; }
#${ROOT_ID} .si-summary h3 {
  margin: 0 0 5px;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #cde8bf;
}
#${ROOT_ID} .si-summary p { margin: 0 0 6px; color: #dfeada; }
#${ROOT_ID} .si-summary .si-sum-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px 8px;
  margin-bottom: 7px;
}
#${ROOT_ID} .si-chip {
  position: fixed;
  top: 8px;
  right: 8px;
  pointer-events: none;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(12, 18, 14, 0.8);
  border: 1px solid rgba(126, 229, 89, 0.4);
  color: #9fc793;
  font-size: 10px;
  letter-spacing: 0.08em;
}
#${ROOT_ID} .si-chip[hidden] { display: none; }
`;
