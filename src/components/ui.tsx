// DSP Rush component library. Server safe (no client hooks). Tokens live in globals.css.
//
// Two densities:
//   Rushee screens: roomy, Page size "narrow", display serif headings, hero bands.
//   Member screens: dense, Page size "wide", list rows over cards, tabular numbers.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// Keyboard focus ring. Shows for keyboard users only.
export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export type PageSize = "narrow" | "wide" | "full";
export const pageWidth = (size: PageSize = "narrow") =>
  size === "full" ? "max-w-6xl" : size === "wide" ? "max-w-4xl" : "max-w-md";

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export function Page({
  children,
  title,
  eyebrow,
  description,
  actions,
  size = "narrow",
  className,
}: {
  children: ReactNode;
  title?: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  size?: PageSize;
  className?: string;
}) {
  return (
    <main className={cx("mx-auto w-full flex-1 px-4 pt-5 pb-28 sm:pt-8 md:pb-12", pageWidth(size), className)}>
      {(title || actions) && (
        <div className="mb-5 flex items-end justify-between gap-3">
          <div className="min-w-0">
            {eyebrow && <p className="mb-1 text-xs font-medium text-muted">{eyebrow}</p>}
            {title && <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight">{title}</h1>}
            {description && <p className="mt-1 text-sm text-muted">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </main>
  );
}

export function Section({
  title,
  count,
  action,
  children,
  className,
}: {
  title: ReactNode;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx("mb-7", className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-sm font-semibold">
          {title}
          {count !== undefined && <span className="tabular font-normal text-muted">{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Card({ children, className, ...props }: ComponentProps<"div">) {
  return (
    <div {...props} className={cx("rounded-2xl border border-border bg-surface p-4 shadow-card", className)}>
      {children}
    </div>
  );
}

// Dense list container for member screens: one card, rows split by hairlines.
export function List({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <ul className={cx("divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-card", className)}>
      {children}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

type Variant = "primary" | "secondary" | "ghost" | "danger" | "gold";
type Size = "sm" | "md" | "lg";

const buttonBase =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium " +
  "transition-[background-color,border-color,color,opacity,transform,box-shadow] duration-150 ease-out " +
  "active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50";

const buttonVariant: Record<Variant, string> = {
  primary: "bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover",
  secondary: "border border-border-strong bg-surface text-foreground hover:bg-surface-2",
  ghost: "text-muted hover:bg-surface-2 hover:text-foreground",
  danger: "border border-border-strong bg-surface text-danger hover:border-danger/50 hover:bg-danger-soft",
  gold: "bg-gold text-[#1d1405] shadow-sm hover:bg-gold-bright",
};

const buttonSize: Record<Size, string> = {
  sm: "h-9 px-3 text-sm",
  md: "h-11 px-4 text-sm",
  lg: "h-12 px-5 text-base",
};

export const buttonClass = (variant: Variant = "primary", size: Size = "md", className?: string) =>
  cx(buttonBase, buttonVariant[variant], buttonSize[size], focusRing, className);

type ButtonProps = ComponentProps<"button"> & { variant?: Variant; size?: Size };

export function Button({ variant = "primary", size = "md", className, type = "button", ...props }: ButtonProps) {
  return <button type={type} {...props} className={buttonClass(variant, size, className)} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link {...props} className={buttonClass(variant, size, className)} />;
}

export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      className={cx(
        "rounded font-medium text-accent underline-offset-4 transition-colors duration-150 hover:underline",
        focusRing,
        className,
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

const control =
  "block w-full rounded-xl border border-border-strong bg-surface px-3.5 text-base text-foreground " +
  "placeholder:text-subtle transition-[border-color,box-shadow] duration-150 ease-out " +
  "outline-none focus:border-primary focus:ring-4 focus:ring-primary/10 " +
  "disabled:bg-surface-2 disabled:text-muted aria-invalid:border-danger";

export function Field({
  label,
  hint,
  error,
  optional,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 flex items-baseline gap-1.5 text-sm font-medium">
        {label}
        {optional && <span className="text-xs font-normal text-subtle">Optional</span>}
      </span>
      {children}
      {hint && !error && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1.5 block text-xs text-danger">{error}</span>}
    </label>
  );
}

type InputProps = ComponentProps<"input"> & { label?: ReactNode; hint?: ReactNode; error?: ReactNode; optional?: boolean };

export function Input({ label, hint, error, optional, className, ...props }: InputProps) {
  const input = <input {...props} aria-invalid={error ? true : undefined} className={cx(control, "h-12", className)} />;
  if (!label) return input;
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {input}
    </Field>
  );
}

type SelectProps = ComponentProps<"select"> & { label?: ReactNode; hint?: ReactNode; error?: ReactNode; optional?: boolean };

export function Select({ label, hint, error, optional, className, children, ...props }: SelectProps) {
  const select = (
    <div className="relative">
      <select {...props} className={cx(control, "h-12 appearance-none pr-10", className)}>
        {children}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 20 20"
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
  if (!label) return select;
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {select}
    </Field>
  );
}

type TextareaProps = ComponentProps<"textarea"> & { label?: ReactNode; hint?: ReactNode; error?: ReactNode; optional?: boolean };

export function Textarea({ label, hint, error, optional, className, ...props }: TextareaProps) {
  const el = <textarea {...props} className={cx(control, "min-h-24 py-3 leading-relaxed", className)} />;
  if (!label) return el;
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {el}
    </Field>
  );
}

export function Switch({ name, defaultChecked, label, description }: {
  name: string;
  defaultChecked?: boolean;
  label: ReactNode;
  description?: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
        <span
          className={cx(
            "h-6 w-10 rounded-full bg-border-strong transition-colors duration-150 peer-checked:bg-primary",
            "peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2",
          )}
        />
        <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform duration-150 ease-out peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

export function ErrorText({ children, className }: { children?: ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className={cx("rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger", className)}>
      {children}
    </p>
  );
}

export function SuccessText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="status" className="rounded-xl bg-success-soft px-3 py-2 text-sm text-success">
      {children}
    </p>
  );
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx("text-sm text-muted", className)}>{children}</p>;
}

// ---------------------------------------------------------------------------
// Status and data display
// ---------------------------------------------------------------------------

export type Tone = "neutral" | "purple" | "gold" | "success" | "warning" | "danger" | "info";

const toneClass: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted",
  purple: "bg-accent-soft text-accent",
  gold: "bg-gold-soft text-gold-ink",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
};

const dotClass: Record<Tone, string> = {
  neutral: "bg-subtle",
  purple: "bg-accent",
  gold: "bg-gold",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
};

export function Badge({
  children,
  tone = "neutral",
  dot,
  pulse,
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  dot?: boolean;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        toneClass[tone],
        className,
      )}
    >
      {dot && (
        <span className="relative flex size-1.5">
          {pulse && <span className={cx("absolute inline-flex size-full animate-ping rounded-full opacity-60 motion-reduce:hidden", dotClass[tone])} />}
          <span className={cx("relative inline-flex size-1.5 rounded-full", dotClass[tone])} />
        </span>
      )}
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "gold";
  className?: string;
}) {
  return (
    <div className={cx("rounded-2xl border border-border bg-surface p-3.5 shadow-card", className)}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={cx("tabular mt-1 text-2xl leading-none font-semibold tracking-tight", tone === "gold" && "text-gold-ink")}>
        {value}
      </p>
      {sub && <p className="tabular mt-1.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

export function Meter({ value, max, className }: { value: number; max: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={cx("h-1.5 w-full overflow-hidden rounded-full bg-surface-2", className)} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
    </div>
  );
}

const avatarSize = {
  xs: "size-8 text-[11px]",
  sm: "size-10 text-xs",
  md: "size-12 text-sm",
  lg: "size-16 text-base",
  xl: "size-24 text-2xl",
  "2xl": "size-28 text-3xl",
};

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

// Photo with an initials fallback. Signed URLs come from the server.
export function Avatar({
  src,
  name,
  size = "md",
  className,
  ring,
}: {
  src?: string | null;
  name: string;
  size?: keyof typeof avatarSize;
  className?: string;
  ring?: boolean;
}) {
  const base = cx(
    "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold",
    avatarSize[size],
    ring && "ring-2 ring-surface",
    className,
  );
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={name} loading="lazy" decoding="async" className={cx(base, "bg-surface-2 object-cover")} />;
  }
  return (
    <span aria-label={name} role="img" className={cx(base, "bg-accent-soft text-accent")}>
      {initials(name)}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center rounded-2xl border border-dashed border-border-strong px-6 py-10 text-center", className)}>
      {icon && <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-accent-soft text-accent">{icon}</div>}
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 max-w-xs text-sm text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton rounded-xl", className)} />;
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-2" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-6 w-40" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  );
}

// Brand mark: ΔΣΠ on royal purple with old gold letters.
export function Crest({ size = "md", className }: { size?: "sm" | "md" | "lg"; className?: string }) {
  const s = size === "lg" ? "size-14 text-xl rounded-2xl" : size === "sm" ? "size-8 text-[11px] rounded-lg" : "size-10 text-sm rounded-xl";
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex shrink-0 items-center justify-center bg-[#4e2a84] font-semibold tracking-tight text-[#e6bd4f]",
        "shadow-[inset_0_0_0_1px_rgb(230_189_79/0.35)]",
        s,
        className,
      )}
    >
      ΔΣΠ
    </span>
  );
}
