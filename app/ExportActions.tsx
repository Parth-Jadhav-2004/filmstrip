"use client";

import { useEffect, useState, type RefObject } from "react";
import type Konva from "konva";
import { Download, Share } from "lucide-react";
import { ToolButton as Button } from "./ui/editor";
import { motion, still } from "./export";

function acceptsFile(file: File) {
  try {
    return navigator.canShare?.({ files: [file] }) ?? false;
  } catch {
    return false;
  }
}

function asFile(blob: Blob | null, name: string) {
  if (!blob) throw Error("Empty export");
  return new File([blob], name, { type: blob.type });
}

export function ExportActions({
  stage,
  title,
  ratio,
  format,
  edge,
  effect,
  mobile,
  busy,
  setBusy,
  close,
  say,
}: {
  stage: RefObject<Konva.Stage | null>;
  title: string;
  ratio: string;
  format: string;
  edge: string;
  effect: string;
  mobile: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  say: (message: string) => void;
}) {
  const slug =
    title
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .toLowerCase() || "filmstrip";
  const ext = format === "jpeg" ? "jpg" : format;
  const name = slug + "-" + ratio.replace(":", "x") + "." + ext;
  const video = format === "webm";
  const canShare =
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function";
  const prepare = mobile && !video && canShare;
  const [photo, setPhoto] = useState<File>();
  const [error, fail] = useState("");

  // Web Share needs an active tap. Encode before the tap, and discard any
  // in-flight result when the dialog closes or the format/size key changes.
  useEffect(() => {
    if (!prepare) return;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        try {
          const layer = stage.current?.getLayers()[0];
          if (!layer) throw Error("Missing canvas");
          const file = asFile(await still(layer, format, edge), name);
          if (!cancelled) setPhoto(file);
        } catch {
          if (!cancelled)
            fail(
              "Couldn’t prepare this image. Try a smaller size or download it again.",
            );
        }
      },
      edge === "0" ? 0 : 100,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [prepare, stage, format, edge, name]);

  const preparing = prepare && !photo && !error;
  const shareFirst = prepare && (preparing || (photo && acceptsFile(photo)));
  async function save(share: boolean) {
    const layer = stage.current?.getLayers()[0];
    if (!layer || busy || preparing) return;
    setBusy(true);
    fail("");
    try {
      const file =
        photo ??
        asFile(
          video
            ? await motion(layer, effect)
            : await still(layer, format, edge),
          name,
        );
      if (share) {
        if (!acceptsFile(file)) {
          fail("Your browser can’t share this file. Use Download instead.");
          return;
        }
        await navigator.share({ files: [file] });
      } else {
        const link = document.createElement("a");
        const url = URL.createObjectURL(file);
        link.download = file.name;
        link.href = url;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 15000);
        say("Poster exported");
      }
      close();
    } catch (e) {
      if (share && (e as Error)?.name === "AbortError") return;
      fail(
        share
          ? "Couldn’t open sharing. Try again or use Download."
          : "Export failed. Try another size or format.",
      );
    } finally {
      setBusy(false);
    }
  }

  const shareButton = (
    <Button
      className={shareFirst ? "primary" : "action"}
      disabled={busy || preparing}
      onClick={() => save(true)}
    >
      <Share />
      {preparing ? "Preparing image…" : shareFirst ? "Save or share" : "Share"}
    </Button>
  );
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {shareFirst && shareButton}
      <Button
        disabled={busy || preparing}
        className={shareFirst ? "action" : "primary"}
        onClick={() => save(false)}
      >
        <Download />
        {busy && !photo
          ? "Rendering…"
          : "Download " + (video ? "WebM" : ext.toUpperCase())}
      </Button>
      {!prepare && canShare && shareButton}
    </>
  );
}
