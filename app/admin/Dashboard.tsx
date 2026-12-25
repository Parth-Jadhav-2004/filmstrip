"use client";
import { useState, useEffect } from "react";
import {
  ArrowLeft,
  RefreshCw,
  Users,
  Database,
  Clapperboard,
  Activity,
  Pause,
  Play,
} from "lucide-react";
import { Brand } from "../kit";
import type { Snapshot } from "../api/admin/report";
import styles from "./admin.module.css";

const periods = { today: "Today", week: "This week", month: "This month" };
const n = (v: number) => v.toLocaleString("en-IN");
const stamp = (ms: number, full = false) =>
  new Date(ms).toLocaleString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    ...(full ? { day: "numeric", month: "short" } : { second: "2-digit" }),
  });
function storage(value: number | null) {
  if (value === null) return "Unavailable";
  const i = Math.min(
    4,
    Math.floor(Math.log(Math.max(1, value)) / Math.log(1024)),
  );
  return (
    (value / 1024 ** i).toFixed(i ? 1 : 0) +
    " " +
    ["B", "KiB", "MiB", "GiB", "TiB"][i]
  );
}
function Rows({ rows }: { rows: [string, string | number][] }) {
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{typeof value === "number" ? n(value) : value}</dd>
        </div>
      ))}
    </dl>
  );
}
function Traffic({ data }: { data: Snapshot["live"] }) {
  const { series, end, rate } = data;
  const peak = Math.max(...series);
  const max = Math.max(rate, peak);
  const [hover, setHover] = useState<number>();
  const i = hover ?? 59;
  return (
    <section className={styles.traffic}>
      <div className={styles.title}>
        <h2>
          <Activity />
          TMDB traffic
        </h2>
        <span>Peak {peak}/s</span>
      </div>
      <div className={styles.current}>
        <b>{n(series[i])}</b> requests/s{" "}
        <time>{stamp(end - (60 - i) * 1000)} IST</time>
      </div>
      <div
        className={styles.plot}
        role="img"
        aria-label={`TMDB calls over 60 seconds. Latest ${series[59]}, peak ${peak}, target ${rate} per second.`}
        onPointerLeave={() => setHover(undefined)}
      >
        <span style={{ bottom: (rate / max) * 100 + "%" }}>
          Target {rate}/s
        </span>
        {series.map((v, index) => (
          <div
            key={index}
            onPointerEnter={() => setHover(index)}
            data-current={i === index}
          >
            <i style={{ height: (100 * v) / max + "%" }} data-over={v > rate} />
          </div>
        ))}
      </div>
      <div className={styles.axis}>
        <span>60s ago</span>
        <span>45s</span>
        <span>30s</span>
        <span>15s</span>
        <span>Now</span>
      </div>
    </section>
  );
}

export default function Dashboard() {
  const [live, setLive] = useState<Snapshot["live"]>();
  const [summary, setSummary] = useState<Snapshot["summary"]>();
  const [period, select] = useState<keyof typeof periods>("today");
  const [paused, pause] = useState(false);
  const [refresh, reload] = useState(0);
  const [error, fail] = useState(false);
  const [busy, loading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let last = 0,
      active = false;
    async function read() {
      clearTimeout(timer);
      if (active || document.hidden || controller.signal.aborted) return;
      active = true;
      const quick = Date.now() - last < 30000;
      if (!quick) loading(true);
      try {
        const r = await fetch(quick ? "/api/admin?live=1" : "/api/admin", {
          cache: "no-store",
          signal: controller.signal,
        });
        if ([401, 403, 404].includes(r.status)) {
          location.replace("/dashboard");
          return;
        }
        if (!r.ok) throw Error();
        const result: Snapshot = await r.json();
        if (controller.signal.aborted) return;
        setLive(result.live);
        if (result.summary) {
          setSummary(result.summary);
          last = Date.now();
        }
        fail(false);
      } catch {
        if (!controller.signal.aborted) fail(true);
      } finally {
        active = false;
        if (!controller.signal.aborted) {
          loading(false);
          if (!paused) timer = setTimeout(read, 3000);
        }
      }
    }
    function visible() {
      if (!paused) void read();
    }
    document.addEventListener("visibilitychange", visible);
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [paused, refresh]);
  const stats = summary?.[period];
  const sync = summary?.sync;
  const health = !sync
    ? ""
    : sync.failed
      ? "Needs attention"
      : !sync.linked
        ? "No linked profiles"
        : sync.done === sync.linked
          ? "Up to date"
          : summary && summary.at % 86400000 >= 77 * 60000
            ? "Overdue"
            : "Pending";
  return (
    <div className={styles.shell}>
      <header>
        <Brand />
        <a href="/dashboard">
          <ArrowLeft />
          Back to studio
        </a>
      </header>
      <main>
        <div className={styles.heading}>
          <h1>Admin dashboard</h1>
          <div className={styles.tools}>
            <button
              onClick={() => pause(!paused)}
              aria-label={paused ? "Resume live updates" : "Pause live updates"}
            >
              {paused ? <Play /> : <Pause />}
              {paused ? "Paused" : error ? "Retrying" : "Live"}
            </button>
            <button
              aria-label="Refresh dashboard"
              disabled={busy}
              onClick={() => reload(refresh + 1)}
            >
              <RefreshCw />
            </button>
          </div>
        </div>
        {error && (
          <p role="alert">
            Couldn’t refresh the dashboard.{" "}
            {live ? "Showing the last available readings. " : ""}Use refresh to
            try again.
          </p>
        )}
        {!summary && !error && <p role="status">Loading Filmstrip activity…</p>}
        {live && stats && summary && sync && (
          <>
            <div className={styles.deck}>
              <Traffic data={live} />
              <section className={styles.volume}>
                <h2>TMDB requests</h2>
                {Object.entries(periods).map(([key, label]) => (
                  <div key={key}>
                    <span>{label}</span>
                    <b>{n(summary[key as keyof typeof periods].requests)}</b>
                  </div>
                ))}
                <small>India time · Weeks start Monday</small>
              </section>
            </div>
            <div className={styles.heading}>
              <h2>Catalogue performance</h2>
              <div
                className={styles.tabs}
                role="group"
                aria-label="Reporting period"
              >
                {(Object.keys(periods) as (keyof typeof periods)[]).map((p) => (
                  <button
                    key={p}
                    aria-pressed={period === p}
                    onClick={() => select(p)}
                  >
                    {periods[p]}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.stats}>
              <section>
                <h3>TMDB calls</h3>
                <Rows
                  rows={[
                    ["Searches", stats.search],
                    ["Film and TV details", stats.details],
                    ["Artwork galleries", stats.images],
                    ["Total requests", stats.requests],
                  ]}
                />
              </section>
              <section>
                <h3>
                  Cache hit rate{" "}
                  <strong>
                    {stats.hit + stats.miss
                      ? ((100 * stats.hit) / (stats.hit + stats.miss)).toFixed(
                          1,
                        ) + "%"
                      : "—"}
                  </strong>
                </h3>
                <Rows
                  rows={[
                    ["Cache hits", stats.hit],
                    ["Cache misses", stats.miss],
                    ["Older results served", stats.stale],
                    ["Duplicate calls avoided", stats.joined],
                  ]}
                />
              </section>
              <section>
                <h3>Reliability</h3>
                <Rows
                  rows={[
                    ["TMDB failures", stats.failed],
                    ["Of those, HTTP 429", stats.throttled],
                    ["Held back by Filmstrip", stats.limited],
                    ["Cinemeta fallbacks", stats.fallback],
                  ]}
                />
              </section>
            </div>
            <div className={styles.stats}>
              <section>
                <h2>
                  <Users />
                  Accounts
                </h2>
                <Rows
                  rows={[
                    ["Registered in Filmstrip", summary.registered],
                    ["Active today", summary.active],
                    ["Linked to Letterboxd", sync.linked],
                  ]}
                />
              </section>
              <section>
                <h2>
                  <Clapperboard />
                  Diary sync
                </h2>
                <Rows
                  rows={[
                    ["Status", health],
                    ["Synced today (UTC)", sync.done + " of " + sync.linked],
                    [
                      "Last check",
                      sync.checked || sync.latest
                        ? stamp(sync.checked || sync.latest, true)
                        : "Awaiting first run",
                    ],
                  ]}
                />
                <small>
                  Scheduled daily at 5:47 am IST
                  {sync.failed > 0
                    ? " · " + sync.failed + " failed in last batch"
                    : ""}
                </small>
              </section>
              <section>
                <h2>
                  <Database />
                  Storage
                </h2>
                <Rows
                  rows={[
                    ["Database size", storage(summary.bytes)],
                    ["Cloud projects and drafts", summary.projects],
                    ["Archived watches", summary.entries],
                  ]}
                />
              </section>
            </div>
            <footer>
              Totals updated {stamp(summary.at)} IST. Traffic refreshes every 3
              seconds, totals every 30 seconds. Counts start when monitoring was
              enabled.
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
