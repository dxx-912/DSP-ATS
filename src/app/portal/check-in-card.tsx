"use client";

import { useRef, useState, useTransition } from "react";
import { Camera } from "lucide-react";
import { Button, Card, ErrorText, Input, cx, focusRing } from "@/components/ui";
import { shrinkPhoto } from "@/lib/shrink-photo";
import { checkIn } from "./actions";

export function CheckInCard({ eventName, needsSelfie }: { eventName: string; needsSelfie: boolean }) {
  const [code, setCode] = useState("");
  const [selfie, setSelfie] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const camera = useRef<HTMLInputElement>(null);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // so retaking always fires a change
    if (!file) return;
    setError(undefined);
    setPreparing(true);
    const small = await shrinkPhoto(file);
    setPreparing(false);
    setSelfie(small);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(small));
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return setError("Enter the code shown at the door.");
    if (needsSelfie && !selfie) return setError("Take a selfie to check in.");
    setError(undefined);
    const fd = new FormData();
    fd.set("code", code);
    if (selfie) fd.set("photo", selfie);
    start(async () => {
      try {
        setError((await checkIn(fd)).error);
      } catch {
        // Signal dropped. The code and the selfie are still here, so they can just tap again.
        setError("No connection. Try again.");
      }
    });
  }

  return (
    <Card className="border-gold/50 p-5">
      <h2 className="text-xl font-semibold tracking-tight">Check in to {eventName}</h2>
      <p className="mt-1 text-sm text-muted">
        {needsSelfie ? "Enter the code shown at the door and take a selfie." : "Enter the code shown at the door."}
      </p>
      <form onSubmit={onSubmit} className="mt-4 space-y-4" noValidate>
        <Input
          name="code"
          aria-label="Event code"
          placeholder="Event code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={10}
          className="text-center text-xl font-semibold tracking-[0.25em] uppercase placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:normal-case"
        />
        {needsSelfie && (
          <div>
            <button
              type="button"
              onClick={() => camera.current?.click()}
              className={cx(
                "flex w-full items-center gap-4 rounded-xl border p-3 text-left",
                preview ? "border-border-strong bg-surface" : "border-dashed border-border-strong bg-surface-2",
                focusRing,
              )}
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="Your selfie" className="size-20 shrink-0 rounded-xl object-cover" />
              ) : (
                <span className="flex size-20 shrink-0 items-center justify-center rounded-xl bg-surface text-muted">
                  <Camera className="size-7" aria-hidden />
                </span>
              )}
              <span className="min-w-0">
                <span className="block font-medium">{preparing ? "Preparing..." : preview ? "Retake selfie" : "Take a selfie"}</span>
                <span className="mt-0.5 block text-sm text-muted">It helps actives remember you from tonight.</span>
              </span>
            </button>
            <input ref={camera} type="file" accept="image/*" capture="user" className="sr-only" onChange={onPick} tabIndex={-1} aria-label="Selfie" />
          </div>
        )}
        <ErrorText>{error}</ErrorText>
        <Button type="submit" size="lg" disabled={pending || preparing} className="w-full">
          {pending ? "Checking in..." : "Check in"}
        </Button>
      </form>
    </Card>
  );
}
