"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import type Konva from "konva";
import { Download, Share } from "lucide-react";
import { ToolButton as Button } from "./ui/editor";
import { motion, still } from "./export";
import type { Project } from "./model";

function acceptsFile(file: File) {
  try {
    return navigator.canShare?.({ files: [file] }) ?? false;
  } catch {
    return false;
  }
}

async function encode(
  source: Promise<Blob | null>,
  name: string,
  timeout: number,
) {
  // A stalled canvas callback must not leave the export dialog busy forever.
  let timer: number | undefined;
  try {
    const blob = await Promise.race([
      source,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(Error("Export timed out")),
          timeout,
        );
      }),
    ]);
    if (!blob?.size) throw Error("Empty export");
    return new File([blob], name, { type: blob.type });
  } finally {
    window.clearTimeout(timer);
  }
}

export function ExportActions({
  stage,
  project,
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
  project: Project;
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
  const prepareImage = mobile && !video && canShare;
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  const [preparingVideo, setPreparingVideo] = useState(false);

  // Download can join an in-flight encode, including during the debounce.
  // Keep successful files across cancelled shares and retry failed renders.
  const getFile = useMemo(() => {
    let pending: Promise<File> | undefined;
    return () => {
      if (pending) return pending;
      const layer = stage.current?.getLayers()[0];
      if (!layer) throw Error("Missing canvas");
      pending = encode(
        video ? motion(layer, effect) : still(layer, format, edge),
        name,
        video ? 20000 : 8000,
      ).catch((error) => {
        pending = undefined;
        throw error;
      });
      return pending;
    };
  }, [stage, project, video, effect, format, edge, name]);

  // A late credit or artwork update invalidates both the pending encode and
  // a file prepared for the previous poster, even when the filename is unchanged.
  const [output, setOutput] = useState<{
    file: File;
    source: typeof getFile;
  }>();
  const ready = output?.source === getFile ? output.file : undefined;

  // Web Share needs an active tap. Encode before the tap, and discard any
  // in-flight result when the dialog closes or the format/size key changes.
  useEffect(() => {
    fail("");
    if (!prepareImage) return;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        try {
          const file = await getFile();
          if (!cancelled) setOutput({ file, source: getFile });
        } catch {
          if (!cancelled)
            fail(
              "Couldn’t prepare this image. Retry or choose a smaller size.",
            );
        }
      },
      edge === "0" ? 0 : 100,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [prepareImage, getFile, edge, attempt]);

  const preparing = prepareImage && !ready && !error;
  const prepareVideo = mobile && video && canShare && !ready;
  const shareFirst =
    mobile &&
    canShare &&
    (ready ? acceptsFile(ready) : preparing || prepareVideo);
  async function save(action: "share" | "download" | "prepare") {
    if (busy) return;
    setBusy(true);
    setPreparingVideo(action === "prepare");
    fail("");
    try {
      // A fresh tap must reach navigator.share synchronously on mobile.
      const file = ready ?? (await getFile());
      if (!ready) setOutput({ file, source: getFile });
      if (action === "prepare") {
        if (!acceptsFile(file))
          fail("Your browser can’t share WebM. Download the video instead.");
        return;
      }
      if (action === "share") {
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
      if (action === "share" && (e as Error)?.name === "AbortError") return;
      fail(
        action === "share"
          ? "Couldn’t open sharing. Try again or use Download."
          : "Export failed. Try another size or format.",
      );
    } finally {
      setPreparingVideo(false);
      setBusy(false);
    }
  }

  function shareLabel() {
    if (preparing) return "Preparing image…";
    if (preparingVideo) return "Preparing video…";
    if (prepareVideo) return "Prepare video";
    if (!shareFirst) return "Share";
    return video ? "Share video" : "Save or share";
  }

  const shareButton = (
    <Button
      className={shareFirst ? "primary" : "action"}
      disabled={busy || preparing}
      onClick={() => save(prepareVideo ? "prepare" : "share")}
    >
      <Share />
      {shareLabel()}
    </Button>
  );
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {prepareImage && error && !ready && (
        <Button
          className="action"
          disabled={busy}
          onClick={() => retry(attempt + 1)}
        >
          Retry preparation
        </Button>
      )}
      {shareFirst && shareButton}
      <Button
        disabled={busy}
        className={shareFirst ? "action" : "primary"}
        onClick={() => save("download")}
      >
        <Download />
        {busy && !ready && !preparingVideo
          ? "Rendering…"
          : "Download " + (video ? "WebM" : ext.toUpperCase())}
      </Button>
      {!mobile && canShare && shareButton}
    </>
  );
}
