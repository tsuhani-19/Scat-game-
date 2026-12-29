import type { Room } from "trystero";
import {
  MAX_PLAYERS, leaderOf, packMove, readMove, readRider, readStart, type Move, type Rider, type Start,
} from "./race.ts";

/*
 * A room for a race, with no server of its own. Players' browsers find each
 * other through free public relays, which only ever see scrambled
 * introductions. After that they talk to each other directly.
 *
 * Tabs in one browser also talk through the browser itself, because two tabs
 * on one computer often cannot reach each other the long way round.
 */

/** Keeps this game's rooms apart from everyone else's on the same relays. */
const APP = "horn-ok-skate/race-1";

/**
 * Free public relays, run by different people. Players only need one in common,
 * so a few can go away without anyone noticing. Each of these introduced two
 * browsers within three seconds when tried in December 2026.
 */
const RELAYS = [
  "wss://nostr-01.yakihonne.com", "wss://nostr.hifish.org", "wss://bucket.coracle.social", "wss://nostr.sathoarder.com",
  "wss://nostr.data.haus", "wss://nostrelay.circum.space", "wss://relay.snort.social", "wss://relay.primal.net",
];

/** Milliseconds after meeting the others by which a full room would have said so. */
const SETTLED = 10_000;

/** What one tab says to the others in the same browser. */
interface Whisper {
  from: string;
  kind: "hello" | "full" | "rider" | "start" | "move" | "bye";
  data?: unknown;
}

export interface RoomView {
  code: string;
  /** `searching` until someone else turns up. */
  status: "searching" | "open" | "full" | "failed";
  me: string;
  leader: string | null;
  riders: ReadonlyMap<string, Rider>;
  /** Found another player but could not get through to them. */
  blocked: boolean;
}

export interface RoomEvents {
  onChange(view: RoomView): void;
  onStart(start: Start): void;
  onMove(id: string, move: Move): void;
}

export class RaceRoom {
  private room: Room | null = null;
  private me = "";
  private readonly riders = new Map<string, Rider>();
  private status: RoomView["status"] = "searching";
  private blocked = false;
  private left = false;
  private publish: (rider: Rider) => void = () => {};
  /** When this player first saw anyone else. */
  private metAt = 0;
  /** Players in other tabs of this browser. */
  private readonly near = new Set<string>();
  private tabs: BroadcastChannel | null = null;
  private tellStart: (start: Start) => void = () => {};
  private tellMove: (move: number[]) => void = () => {};
  readonly code: string;
  private rider: Rider;
  private readonly events: RoomEvents;

  constructor(code: string, rider: Rider, events: RoomEvents) {
    this.code = code;
    this.rider = rider;
    this.events = events;
  }

  /** Only browsers with encryption can join, and they only offer it on https and localhost. */
  static possible() {
    return typeof RTCPeerConnection !== "undefined" && Boolean(globalThis.crypto?.subtle);
  }

  async join() {
    try {
      const { joinRoom } = await import("trystero");
      if (this.left) return;
      // A fresh identity each time, so two tabs on one computer are two players.
      const room = joinRoom({ appId: APP, password: this.code, maxUsers: MAX_PLAYERS, identity: "none", relayConfig: { urls: RELAYS } }, this.code);
      this.room = room;
      room.onError((error) => {
        if (error.code === "room-full") return this.refused();
        if (error.code === "peer-connect-failed") this.blocked = true;
        else if (error.code === "relay-failed" || error.code === "identity-failed") {
          if (this.riders.size < 2) this.status = "failed";
        } else return;
        this.changed();
      });
      const slot = room.makeUserState<Record<string, string | number | boolean>>("rider");
      const start = room.makeAction<Record<string, string | number | string[]>>("start");
      const moves = room.makeAction<number[]>("move");
      this.me = (await room.getSelf()).userId;
      if (this.left) return;
      this.publish = (rider) => void slot.set({ ...rider }).catch(ignore);
      this.tellStart = (message) => void start.send({ ...message }).catch(ignore);
      this.tellMove = (move) => void moves.send(move).catch(ignore);

      slot.onChange((value, { userId, self, removed, online }) => {
        if (self || this.near.has(userId)) return;
        this.heardRider(userId, removed || !online ? null : value);
      });
      room.onUserLeave(({ userId }) => {
        if (!this.near.has(userId) && this.riders.delete(userId)) this.changed();
      });
      start.onMessage((message, { userId }) => {
        if (!this.near.has(userId)) this.heardStart(userId, message);
      });
      moves.onMessage((message, { userId }) => {
        if (!this.near.has(userId)) this.heardMove(userId, message);
      });
      this.riders.set(this.me, this.rider);
      this.publish(this.rider);
      this.listenToTabs();
      this.changed();
    } catch (error) {
      console.error(error);
      this.status = "failed";
      this.changed();
    }
  }

  /** Changes something about this player, and tells everyone. */
  update(change: Partial<Rider>) {
    const next = { ...this.rider, ...change };
    if (JSON.stringify(next) === JSON.stringify(this.rider)) return;
    this.rider = next;
    if (!this.me || this.left) return;
    this.riders.set(this.me, next);
    this.publish(next);
    this.whisper("rider", next);
    this.changed();
  }

  start(start: Start) {
    this.tellStart(start);
    this.whisper("start", start);
    this.events.onStart(start);
  }

  move(move: Move) {
    if (this.riders.size < 2) return;
    const packed = packMove(move);
    // Nobody is listening the long way round if every other player is in a tab here.
    if (this.riders.size - 1 > this.near.size) this.tellMove(packed);
    if (this.near.size) this.whisper("move", packed);
  }

  leave() {
    if (this.left) return Promise.resolve();
    this.whisper("bye");
    this.tabs?.close();
    this.left = true;
    return this.room?.leave().catch(ignore) ?? Promise.resolve();
  }

  /** The room had no space left, though some of the others may have answered already. */
  private refused() {
    // Someone already settled hears this too, when a newcomer has met enough people. It is not about them.
    if (this.rider.host || (this.metAt && performance.now() - this.metAt > SETTLED)) return;
    this.status = "full";
    this.riders.clear();
    this.changed();
    void this.leave();
  }

  private heardRider(id: string, value: unknown) {
    const rider = readRider(value);
    if (rider) this.riders.set(id, rider);
    else this.riders.delete(id);
    this.changed();
  }

  private heardStart(id: string, message: unknown) {
    const start = readStart(message);
    // Only whoever runs the room may start a race.
    if (start && id === leaderOf(this.riders)) this.events.onStart(start);
  }

  private heardMove(id: string, message: unknown) {
    const move = readMove(message);
    if (move && this.riders.has(id)) this.events.onMove(id, move);
  }

  private listenToTabs() {
    if (typeof BroadcastChannel === "undefined") return;
    this.tabs = new BroadcastChannel(`${APP}/${this.code}`);
    this.tabs.onmessage = ({ data: { from, kind, data } }: MessageEvent<Whisper>) => {
      if (this.left || from === this.me) return;
      if (kind === "bye") {
        this.near.delete(from);
        if (this.riders.delete(from)) this.changed();
        return;
      }
      if (kind === "full") {
        if (data === this.me) this.refused();
        return;
      }
      if (kind === "hello") this.whisper("rider", this.rider);
      if (kind === "hello" || kind === "rider") {
        // Rooms hold only so many, however people got in.
        if (!this.riders.has(from) && this.riders.size >= MAX_PLAYERS) {
          if (kind === "hello") this.whisper("full", from);
          return;
        }
        this.near.add(from);
        this.heardRider(from, data);
      } else if (kind === "start") this.heardStart(from, data);
      else this.heardMove(from, data);
    };
    this.whisper("hello", this.rider);
  }

  private whisper(kind: Whisper["kind"], data?: unknown) {
    if (!this.left) this.tabs?.postMessage({ from: this.me, kind, data } satisfies Whisper);
  }

  private changed() {
    if (this.left) return;
    if (this.status !== "full") {
      if (this.riders.size > 1) {
        this.metAt ||= performance.now();
        this.status = "open";
        this.blocked = false;
      } else if (this.status === "open") this.status = "searching";
    }
    this.events.onChange({
      code: this.code, status: this.status, me: this.me, leader: leaderOf(this.riders), riders: new Map(this.riders), blocked: this.blocked,
    });
  }
}

/** Someone leaving mid-message is not a fault. */
const ignore = () => {};
