"use client";

import { CloudUpload, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import { Button } from "./ui/button";

const actions = {
  backup: {
    label: "Cloud backup",
    title: "Back up your designs",
    detail:
      "Sign up or log in to copy designs from this browser and keep editing on other devices.",
    Icon: CloudUpload,
  },
  sync: {
    label: "Daily sync",
    title: "Sync your diary daily",
    detail:
      "Sign up or log in, then link your public Letterboxd diary to build a watch history for monthly stories.",
    Icon: RefreshCw,
  },
};

export function AccountAction({
  feature,
  className = "",
  newTab = false,
}: {
  feature: keyof typeof actions;
  className?: string;
  newTab?: boolean;
}) {
  const { label, title, detail, Icon } = actions[feature];
  const [open, setOpen] = useState(false);
  const links = newTab ? { target: "_blank", rel: "noopener" } : {};
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="bare"
          variant="ghost"
          className={"accountTrigger " + className}
        >
          <Icon aria-hidden />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="accountPrompt"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing)
            setOpen(false);
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.target as HTMLElement)
            .querySelector<HTMLElement>('[data-slot="dialog-title"]')
            ?.focus();
        }}
      >
        <Icon className="promptIcon" aria-hidden />
        <DialogTitle tabIndex={-1}>{title}</DialogTitle>
        <DialogDescription>{detail}</DialogDescription>
        <div className="promptActions">
          <Button asChild>
            <a href="/signup" {...links}>
              Sign up
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href="/login" {...links}>
              Log in
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
