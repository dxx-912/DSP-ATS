import { FlaskConical } from "lucide-react";
import { exitTesting } from "@/app/admin/test-cycles/actions";
import { TestModeWatch } from "@/components/test-mode-watch";
import { TestViewSwitch } from "@/components/test-view-switch";
import { buttonClass } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { viewOf } from "@/lib/test-cycles/config";
import { canTest, getTestContext, testModeKey } from "@/lib/test-cycles/context";
import { getMyRun } from "@/lib/test-rush/server";

// Shown at the top of every page while you are a test persona or in admin view of
// a test cycle. The database decides, not a cookie, so it shows in every browser.
export async function TestBanner() {
  if (!(await canTest())) return null;
  const ctx = await getTestContext();
  const watch = <TestModeWatch mode={testModeKey(ctx)} />;
  if (!ctx) return watch;
  const run = await getMyRun(await createClient());
  const locked = run?.mode === "days" && run.cycle_id === ctx.cycle_id && ["starting", "running"].includes(run.status) ? run.day_seat : null;

  return (
    <div data-test-chrome className="border-b border-gold/40 bg-gold-soft text-gold-ink">
      {watch}
      <div className="mx-auto max-w-4xl space-y-2 px-4 py-2.5 text-sm">
        <div className="flex items-center gap-2">
          <FlaskConical className="size-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1 truncate">
            <span className="font-semibold">{ctx.cycle_name}</span>
            {ctx.mode === "persona" && ctx.persona_label && <> · {ctx.persona_label}</>}
          </p>
          <form action={exitTesting}>
            <button type="submit" className={buttonClass("secondary", "sm", "shrink-0")}>Exit testing</button>
          </form>
        </div>
        <TestViewSwitch cycleId={ctx.cycle_id} current={viewOf(ctx.mode, ctx.persona_kind)} locked={locked} />
      </div>
    </div>
  );
}
