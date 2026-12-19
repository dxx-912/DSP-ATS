import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { EmptyState, Loading, Page, TextLink } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { byScore } from "@/lib/cuts";
import { CUTS, getCut, parseCut } from "@/lib/data/cuts";
import { getActiveCycle } from "@/lib/data/cycle";
import { signSmallPhotos } from "@/lib/data/photos";
import { createClient } from "@/lib/supabase/server";
import { CutBoard, type BoardRow } from "./cut-board";

export default function CutPage(props: PageProps<"/admin/cuts/[cut]">) {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide"><Loading rows={8} /></Page></>}>
      <Cut params={props.params} />
    </Suspense>
  );
}

async function Cut({ params }: { params: PageProps<"/admin/cuts/[cut]">["params"] }) {
  await requireAdmin();
  const n = parseCut((await params).cut);
  if (!n) notFound();
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);
  if (!active) redirect("/admin/rounds");

  const saved = await getCut(supabase, active.cycle.id, n);
  if (saved?.released_at) redirect(`/admin/cuts/${n}/release`);
  const { data: board, error } = await supabase.rpc("cut_board", { p_cut: n });
  const back = (
    <TextLink href="/admin/rounds" className="mb-3 inline-flex h-11 items-center gap-1.5 text-sm text-muted">
      <ArrowLeft className="size-4" aria-hidden /> Rounds
    </TextLink>
  );
  if (error) {
    return (
      <>
        <MemberHeader isAdmin />
        <Page size="wide">{back}<EmptyState title={`Cut ${n} is not ready`}>{/^(close|release|no votes)/i.test(error.message) ? `${error.message}.` : "Could not load the ranking. Reload the page."}</EmptyState></Page>
      </>
    );
  }

  const [{ data: rushees }, { data: counts }] = await Promise.all([
    supabase.from("rushees").select("id, year, registration_photo_path, profiles(full_name)").eq("cycle_id", active.cycle.id),
    supabase.rpc("comment_counts"),
  ]);
  const commentsOf = new Map((counts ?? []).map((c) => [c.rushee_id, Number(c.comments)]));
  const of = new Map((rushees ?? []).map((r) => [r.id, r]));
  const photos = await signSmallPhotos(supabase, board.map((b) => of.get(b.rushee_id)?.registration_photo_path));
  const rows: BoardRow[] = board
    .map((b) => {
      const r = of.get(b.rushee_id);
      return {
        id: b.rushee_id,
        name: r?.profiles?.full_name ?? "Unknown",
        year: r?.year ?? "",
        photo: (r?.registration_photo_path && photos.get(r.registration_photo_path)) || null,
        score: b.score,
        votes: b.votes as Record<string, number>,
        attended: b.attended,
        comments: commentsOf.get(b.rushee_id) ?? 0,
      };
    })
    .sort((a, b) => byScore(a, b) || a.name.localeCompare(b.name));
  const rounds = active.events.filter((e) => e.round_number <= CUTS[n].after && e.voting_enabled).map((e) => e.round_number);

  return (
    <>
      <MemberHeader isAdmin />
      <Page size="wide" className="pb-64 md:pb-48">
        {back}
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight">Cut {n}</h1>
        <p className="mt-1 mb-5 text-sm text-muted">Ranked on {CUTS[n].ranked}. This changes nothing rushees can see. Releasing it is a separate step.</p>
        <CutBoard key={saved?.revision ?? 0} cut={n} rows={rows} rounds={rounds} suggested={CUTS[n].suggested} saved={saved && { revision: saved.revision, decisions: saved.cut_decisions }} />
      </Page>
    </>
  );
}
