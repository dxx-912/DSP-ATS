import { cx, initials } from "@/components/ui";

// A square photo that fills its container, with initials when there is no photo.
export function PhotoTile({ src, name, className }: { src?: string | null; name: string; className?: string }) {
  const base = cx("aspect-square w-full overflow-hidden rounded-2xl", className);
  if (!src) {
    return (
      <div role="img" aria-label={name} className={cx(base, "flex items-center justify-center bg-accent-soft text-2xl font-semibold text-accent")}>
        {initials(name)}
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={name} width={256} height={256} loading="lazy" decoding="async" className={cx(base, "bg-surface-2 object-cover")} />;
}
