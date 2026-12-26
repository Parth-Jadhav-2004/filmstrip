"use client";
import { SectionLink } from "./navigation";
import { useState } from "react";
import { Button } from "./ui/button";
import { ArrowLeft, ArrowRight } from "lucide-react";
export function Brand({ section }: { section?: "guest" | "workspace" }) {
  const Logo = section ? SectionLink : "a";
  return (
    <Logo
      className="wordmark"
      href={section === "workspace" ? "/dashboard" : "/"}
    >
      <img width={30} height={28} src="/filmstrip.svg" alt="" />
      Filmstrip
    </Logo>
  );
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, fail, error: error ? <p role="alert">{error}</p> : null };
}
const prints = [
  ["b0", "2049", "Cinema", "01"],
  ["b2", "K", "Editorial", "02"],
  ["p3", "REPLICANT", "Archive", "03"],
];
export function Prints({ compact = false }: { compact?: boolean }) {
  const [pos, move] = useState(0);
  return (
    <section
      className={"showcase" + (compact ? " compact" : "")}
      aria-label="Poster examples"
    >
      <div className="prints">
        {[-1, 1, 0].map((delta) => {
          const i = (pos + delta + 3) % 3,
            [key, title, style, num] = prints[i];
          return (
            <figure key={key} className={"print paper" + i + " slot" + delta}>
              <img
                src={"/previews/" + key + "-320.webp"}
                srcSet={
                  "/previews/" +
                  key +
                  "-320.webp 320w, /previews/" +
                  key +
                  "-640.webp 640w"
                }
                sizes="(max-width: 800px) 42vw, 300px"
                alt=""
              />
              <div className="printTop">
                <span>Blade Runner</span>
                <span>№ {num}</span>
              </div>
              <b>{title}</b>
              <figcaption>
                Denis Villeneuve <span>2017</span>
              </figcaption>
            </figure>
          );
        })}
      </div>
      {!compact && (
        <div className="printControls">
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous example"
            onClick={() => move((pos + 2) % 3)}
          >
            <ArrowLeft />
          </Button>
          <span aria-live="polite">
            <span className="printStyle">{prints[pos][2]}</span>
            <span className="printSubject">
              {["Desert", "Monochrome", "Type study"][pos]}
            </span>
            <small>{pos + 1} / 3</small>
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next example"
            onClick={() => move((pos + 1) % 3)}
          >
            <ArrowRight />
          </Button>
        </div>
      )}
    </section>
  );
}
