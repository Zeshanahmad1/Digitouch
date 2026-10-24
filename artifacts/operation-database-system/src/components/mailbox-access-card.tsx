// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

/** NOC Setup > Settings: lets NOC agents set up the shared support inbox themselves (otherwise it is view-only for them). */
export function MailboxAccessCard({ meta }) {
  const qc = useQueryClient();
  const [on, setOn] = useState(meta.settings?.agentsCanEditMailbox === true);
  const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: () => apiFetch("/noc/settings", { method: "PUT", body: JSON.stringify({ agentsCanEditMailbox: on }) }),
    onSuccess: () => {
      setMsg("Saved. NOC agents see the change the next time they open Email setup.");
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
      void qc.invalidateQueries({ queryKey: ["email-access"] });
    },
    onError: (e) => setMsg(e.message || "Could not save."),
  });
  return (
    <section className="tk-card">
      <h3 className="tk-sub">Support inbox access for NOC agents</h3>
      <p className="tk-muted">
        By default the shared support inbox is view-only for NOC agents: only administrators connect it, test it and change its passwords.
        Switch this on to let agents set it up too (mail server, username, password, connection test).
      </p>
      <div className="nc-form">
        <label className="nc-check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> NOC agents may set up and change the shared support inbox</label>
        <p className="tk-muted">
          An agent who changes it can redirect all support e-mail, so switch it on only for people you trust. Saved passwords are never shown to anyone (they can only be replaced),
          and deleting the inbox always stays with administrators.
        </p>
        {msg && <p className="pf-ok">{msg}</p>}
        <div className="tk-actions">
          <button type="button" className="tk-btn" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Save</button>
        </div>
      </div>
    </section>
  );
}
