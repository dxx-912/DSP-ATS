import type { ComponentProps, ReactNode } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Page({ children, title, wide }: { children: ReactNode; title?: string; wide?: boolean }) {
  return (
    <main className={cx("mx-auto w-full flex-1 px-4 py-6", wide ? "max-w-3xl" : "max-w-md")}>
      {title && <h1 className="mb-4 text-2xl font-semibold tracking-tight">{title}</h1>}
      {children}
    </main>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-xl border border-border bg-surface p-4", className)}>{children}</div>;
}

type ButtonProps = ComponentProps<"button"> & { variant?: "primary" | "secondary" | "danger" };

export function Button({ variant = "primary", className, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition disabled:opacity-50",
        variant === "primary" && "bg-accent text-accent-foreground active:opacity-80",
        variant === "secondary" && "border border-border bg-surface active:bg-background",
        variant === "danger" && "border border-danger/40 bg-surface text-danger active:bg-background",
        className,
      )}
    />
  );
}

export function Input({ label, className, ...props }: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <input
        {...props}
        className={cx(
          "block min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-base outline-none focus:border-accent",
          className,
        )}
      />
    </label>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  );
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx("text-sm text-muted", className)}>{children}</p>;
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" | "success" | "danger" }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        tone === "neutral" && "bg-background text-muted",
        tone === "accent" && "bg-accent/15 text-accent",
        tone === "success" && "bg-success/15 text-success",
        tone === "danger" && "bg-danger/15 text-danger",
      )}
    >
      {children}
    </span>
  );
}

export function Loading() {
  return <Muted className="py-8 text-center">Loading...</Muted>;
}
