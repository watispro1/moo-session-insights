/**
 * Packet layer: turns a decoded wire frame into one semantic session event.
 *
 * Wire types below are the ones the sandbox client registers in
 * ./src/js/main.js (`io.connect(..., { "id": setInitData, "1": setupGame, ... })`)
 * and the payloads come from the shared player module (./src/js/data/player.js)
 * that the readable bundle ships. Notable verified sends:
 *
 *   server.send(this.id, "9", "kills", doer.kills, 1)
 *   server.send(this.id, "9", config.resourceTypes[type], this[...], 1)
 *   server.send(players[i].id, "h", this.sid, Math.round(this.health))
 *   server.send(doer.id, "t", x, y, Math.round(-amount), 1)
 *   server.send(this.id, "11")
 *   server.send(this.id, "15", this.XP, UTILS.fixTo(this.maxXP, 1), this.age)
 *   config.resourceTypes = ["wood", "food", "stone", "points"]
 *
 * "points" is the gold/score resource shown in the HUD, so it is surfaced as
 * gold here.
 */

import type { DecodedFrame } from "./decoder";
import type { ResourceKey } from "./types";

export type SessionEvent =
  | { readonly kind: "socket-open" }
  | { readonly kind: "socket-close" }
  | { readonly kind: "socket-id"; readonly socketId: number }
  | { readonly kind: "spawn"; readonly sid: number }
  | {
      readonly kind: "player";
      readonly id: number | null;
      readonly sid: number;
      readonly name: string | null;
      readonly health: number | null;
      readonly maxHealth: number | null;
      readonly isYou: boolean | null;
    }
  | { readonly kind: "resource"; readonly key: ResourceKey; readonly value: number }
  | { readonly kind: "kills"; readonly value: number }
  | { readonly kind: "health"; readonly sid: number; readonly value: number }
  | { readonly kind: "float-text"; readonly value: number }
  | { readonly kind: "death" }
  | { readonly kind: "age"; readonly age: number }
  | { readonly kind: "spawn-request" }
  | { readonly kind: "ignored"; readonly wireType: string };

const RESOURCE_KEYS: Record<string, ResourceKey> = {
  food: "food",
  wood: "wood",
  stone: "stone",
  points: "gold",
  gold: "gold",
};

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Map a decoded frame to a semantic event.
 * Returns `null` for outbound frames we do not model, so callers can count them
 * without touching session state.
 */
export function toSessionEvent(frame: DecodedFrame, direction: "in" | "out"): SessionEvent | null {
  if (direction === "out") {
    return frame.type === "M" ? { kind: "spawn-request" } : null;
  }

  const args = frame.args;

  switch (frame.type) {
    case "io-init": {
      const socketId = finiteNumber(args[0]);
      return socketId === null ? { kind: "ignored", wireType: frame.type } : { kind: "socket-id", socketId };
    }
    case "1": {
      const sid = finiteNumber(args[0]);
      return sid === null ? { kind: "ignored", wireType: frame.type } : { kind: "spawn", sid };
    }
    case "2": {
      // io-client calls events[type].apply(undefined, data), and addPlayer is
      // declared as addPlayer(data, isYou): so args[0] is the player array and
      // args[1] is the boolean, not a flat list.
      const player = args[0];
      if (!Array.isArray(player)) return { kind: "ignored", wireType: frame.type };
      const id = finiteNumber(player[0]);
      const sid = finiteNumber(player[1]);
      if (sid === null) return { kind: "ignored", wireType: frame.type };
      return {
        kind: "player",
        id,
        sid,
        name: optionalString(player[2]),
        health: finiteNumber(player[6]),
        maxHealth: finiteNumber(player[7]),
        isYou: typeof args[1] === "boolean" ? args[1] : null,
      };
    }
    case "9": {
      const key = optionalString(args[0]);
      const value = finiteNumber(args[1]);
      if (key === null || value === null) return { kind: "ignored", wireType: frame.type };
      if (key === "kills") return { kind: "kills", value };
      const resource = RESOURCE_KEYS[key];
      return resource ? { kind: "resource", key: resource, value } : { kind: "ignored", wireType: frame.type };
    }
    case "h": {
      const sid = finiteNumber(args[0]);
      const value = finiteNumber(args[1]);
      if (sid === null || value === null) return { kind: "ignored", wireType: frame.type };
      return { kind: "health", sid, value };
    }
    case "t": {
      // showText(x, y, value, type): positive value = damage dealt, negative = heal.
      const value = finiteNumber(args[2]);
      return value === null ? { kind: "ignored", wireType: frame.type } : { kind: "float-text", value };
    }
    case "11":
      return { kind: "death" };
    case "15": {
      const age = finiteNumber(args[2]);
      return age === null ? { kind: "ignored", wireType: frame.type } : { kind: "age", age };
    }
    default:
      // Position/object/chat/minimap frames are intentionally not stored.
      return { kind: "ignored", wireType: frame.type };
  }
}
