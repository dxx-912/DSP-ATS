"use client";

import { useState, useTransition } from "react";
import { Button, ErrorText, List, Textarea } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import { addComment, deleteComment, editComment } from "./actions";

export type CommentRow = {
  id: string;
  author_name: string;
  mine: boolean;
  event_name: string | null;
  body: string;
  created_at: string;
  edited_at: string | null;
};

const OFFLINE = { error: "No connection. Try again." };

export function NewComment({ rusheeId }: { rusheeId: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await addComment(rusheeId, text).catch(() => OFFLINE);
      setError(r.error);
      if (!r.error) setText("");
    });
  return (
    <div data-comment-form>
      <Textarea
        label="Add a comment"
        name="comment"
        value={text}
        maxLength={1000}
        onChange={(e) => setText(e.target.value)}
        hint="Visible to all actives. Keep it professional."
        rows={3}
      />
      <ErrorText className="mt-1.5">{error}</ErrorText>
      <div className="mt-2 flex justify-end">
        <Button disabled={pending || !text.trim()} onClick={save}>{pending ? "Posting..." : "Post comment"}</Button>
      </div>
    </div>
  );
}

function CommentItem({ c, rusheeId, canDelete }: { c: CommentRow; rusheeId: string; canDelete: boolean }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState(c.body);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>, after: () => void) =>
    start(async () => {
      const r = await fn().catch(() => OFFLINE);
      setError(r.error);
      if (!r.error) after();
    });

  return (
    <li className="px-4 py-3" data-comment={c.id}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
        <span className="text-sm font-medium text-foreground">{c.author_name}</span>
        {c.event_name && <span>at {c.event_name}</span>}
        <span className="tabular">{formatDateTime(c.created_at)}{c.edited_at ? ", edited" : ""}</span>
      </div>
      {editing ? (
        <div className="mt-2">
          <Textarea aria-label="Edit comment" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} rows={3} />
          <div className="mt-2 flex gap-2">
            <Button disabled={pending || !text.trim()} onClick={() => run(() => editComment(rusheeId, c.id, text), () => setEditing(false))}>
              {pending ? "Saving..." : "Save"}
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => { setText(c.body); setEditing(false); setError(undefined); }}>Cancel</Button>
          </div>
        </div>
      ) : (
        <p className="mt-1 text-sm whitespace-pre-wrap break-words">{c.body}</p>
      )}
      {!editing && (c.mine || canDelete) && (
        asking ? (
          <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Delete comment">
            <span className="text-sm">Delete this comment?</span>
            <Button size="sm" variant="danger" disabled={pending} onClick={() => run(() => deleteComment(rusheeId, c.id), () => setAsking(false))}>
              {pending ? "Deleting..." : "Delete"}
            </Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setAsking(false)}>Keep</Button>
          </div>
        ) : (
          <div className="mt-1 -ml-3 flex gap-1">
            {c.mine && <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>Edit</Button>}
            <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>Delete</Button>
          </div>
        )
      )}
      <ErrorText className="mt-1">{error}</ErrorText>
    </li>
  );
}

export function CommentList({ comments, rusheeId, admin }: { comments: CommentRow[]; rusheeId: string; admin: boolean }) {
  if (!comments.length) return <p className="text-sm text-muted">No comments yet.</p>;
  return (
    <List>
      {comments.map((c) => <CommentItem key={c.id} c={c} rusheeId={rusheeId} canDelete={admin} />)}
    </List>
  );
}
