"use client";

import { useRef, type ReactNode } from "react";
import { Upload } from "lucide-react";
import { Dialog, DialogTitle, DialogContent } from "./ui/dialog";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
export function UploadButton({
  children,
  className,
  accept,
  disabled,
  onFile,
}: {
  children: ReactNode;
  className: string;
  accept: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Input
        hidden
        disabled={disabled}
        type="file"
        ref={ref}
        accept={accept}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
      <Button
        disabled={disabled}
        variant="ghost"
        className={className}
        onClick={() => ref.current?.click()}
      >
        <Upload />
        {children}
      </Button>
    </>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        closeLabel="Close"
        aria-describedby={undefined}
        className="dialog-content"
      >
        <div className="dialog-header">
          <DialogTitle className="dialog-title">{title}</DialogTitle>
        </div>
        <div className="dialog-body">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
