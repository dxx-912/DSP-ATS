"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { Camera, ImagePlus } from "lucide-react";
import { Avatar, Button, ErrorText, Input, Select, SuccessText, cx, focusRing } from "@/components/ui";
import type { ProfileFormState } from "@/lib/data/rushee-profile";
import { YEARS } from "@/lib/status";

const MAJORS = [
  "Business Economics", "Economics", "Computer Science", "Cognitive Science", "Statistics and Data Science",
  "Mathematics of Computation", "Psychology", "Political Science", "Communication", "Mechanical Engineering",
  "Applied Mathematics", "Data Theory", "Psychobiology", "Sociology", "Undeclared",
];

// Shrinks a phone photo to at most 1000px JPEG before upload. Event wifi is slow.
async function shrink(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

export type ProfileDefaults = {
  fullName?: string | null;
  preferredName?: string | null;
  pronouns?: string | null;
  phone?: string | null;
  year?: string | null;
  major?: string | null;
};

export function RusheeProfileForm({
  action,
  defaults,
  photoUrl,
  email,
  submitLabel,
  pendingLabel,
  requirePhoto,
}: {
  action: (prev: ProfileFormState, fd: FormData) => Promise<ProfileFormState>;
  defaults: ProfileDefaults;
  photoUrl?: string | null;
  email: string;
  submitLabel: string;
  pendingLabel: string;
  requirePhoto?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [, startTransition] = useTransition();
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(photoUrl ?? null);
  const [photoError, setPhotoError] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const fe = state.fieldErrors ?? {};

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setPhotoError(undefined);
    setPreparing(true);
    const small = await shrink(f);
    setPreparing(false);
    setPhoto(small);
    setPreview(URL.createObjectURL(small));
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (requirePhoto && !photo && !preview) {
      setPhotoError("Add a photo so actives can remember you");
      return;
    }
    const fd = new FormData(e.currentTarget);
    fd.delete("photo-picker");
    if (photo) fd.set("photo", photo);
    startTransition(() => formAction(fd));
  }

  const name = defaults.preferredName || defaults.fullName || "You";

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div className="flex flex-col items-center text-center">
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className={cx("group relative rounded-full", focusRing)}
          aria-label={preview ? "Change photo" : "Add photo"}
        >
          {preview ? (
            <Avatar src={preview} name={name} size="2xl" className="ring-4 ring-gold-soft" />
          ) : (
            <span
              className={cx(
                "flex size-28 flex-col items-center justify-center gap-1 rounded-full border-2 border-dashed bg-surface-2 text-muted",
                photoError ? "border-danger text-danger" : "border-border-strong",
              )}
            >
              <ImagePlus className="size-7" aria-hidden />
              <span className="text-xs font-medium">Add photo</span>
            </span>
          )}
          <span className="absolute right-0.5 bottom-0.5 flex size-9 items-center justify-center rounded-full border-2 border-surface bg-primary text-primary-foreground shadow">
            <Camera className="size-4" aria-hidden />
          </span>
        </button>
        <input ref={fileInput} type="file" name="photo-picker" accept="image/*" className="sr-only" onChange={onPick} tabIndex={-1} />
        <p className={cx("mt-3 text-xs", photoError ? "text-danger" : "text-muted")}>
          {preparing ? "Preparing photo..." : photoError ?? "A clear photo of your face. Actives use it to remember you."}
        </p>
      </div>

      <div className="space-y-4">
        <Input label="Full name" name="fullName" autoComplete="name" defaultValue={defaults.fullName ?? ""} error={fe.fullName} required />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Preferred name" optional name="preferredName" autoComplete="nickname" defaultValue={defaults.preferredName ?? ""} />
          <Input label="Pronouns" optional name="pronouns" placeholder="she/her" defaultValue={defaults.pronouns ?? ""} />
        </div>
        <Input label="UCLA email" value={email} readOnly disabled hint="From your sign in" />
        <Input
          label="Phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="(310) 555-0123"
          defaultValue={defaults.phone ?? ""}
          error={fe.phone}
          required
        />
        <Select label="Year" name="year" defaultValue={defaults.year ?? ""} error={fe.year} required>
          <option value="" disabled>Choose your year</option>
          {YEARS.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </Select>
        <Input label="Major" name="major" list="majors" autoComplete="off" defaultValue={defaults.major ?? ""} error={fe.major} required />
        <datalist id="majors">
          {MAJORS.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </div>

      <ErrorText>{state.error}</ErrorText>
      {state.saved && <SuccessText>Saved</SuccessText>}
      <Button type="submit" size="lg" disabled={pending || preparing} className="w-full">
        {pending ? pendingLabel : submitLabel}
      </Button>
    </form>
  );
}
