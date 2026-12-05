import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const nowSec = () => Math.floor(Date.now() / 1000);
export const iso = (sec: number) => new Date(sec * 1000).toISOString().replace(".000Z", "Z");

export function log(msg: string): void {
  console.log(`${new Date().toISOString().slice(0, 19)}Z ${msg}`);
}

export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** Atomic write (tmp + rename) so a reader (web app, git) never sees half a file. */
export function writeFileAtomic(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path + ".tmp", body);
  renameSync(path + ".tmp", path);
}

export function writeJson(path: string, v: unknown): void {
  writeFileAtomic(path, JSON.stringify(v, null, 2) + "\n");
}

/** Single-instance lock. A lock older than `staleSec` is taken over (crashed run). */
export function acquireLock(path: string, staleSec = 45 * 60): (() => void) | null {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) {
    const held = readJson<{ pid: number; at: number }>(path, { pid: 0, at: 0 });
    if (nowSec() - held.at < staleSec) return null;
    log(`taking over stale lock from pid ${held.pid} (${iso(held.at)})`);
  }
  writeFileSync(path, JSON.stringify({ pid: process.pid, at: nowSec() }));
  return () => rmSync(path, { force: true });
}
