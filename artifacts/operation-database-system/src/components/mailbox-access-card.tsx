import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Mail } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export function MailboxAccessCard({ meta }: { meta: any }) {
  const qc = useQueryClient();
  const [allowed, setAllowed] = useState(meta?.settings?.agentsCanEditMailbox === true);
  const [msg, setMsg] = useState("");

  const save = useMutation({
    mutationFn: (agentsCanEditMailbox: boolean) =>
      apiFetch("/noc/settings", {
        method: "PUT",
        body: JSON.stringify({ agentsCanEditMailbox }),
      }),
    onSuccess: (_res, val) => {
      setMsg(val ? "NOC agents can now edit shared mailbox settings." : "Shared mailbox configuration is restricted to managers.");
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not update mailbox access."),
  });

  return (
    <section className="tk-card space-y-3">
      <h3 className="tk-sub flex items-center gap-2">
        <Mail size={15} className="text-primary" /> Shared support mailbox access
      </h3>
      <p className="tk-muted">
        Control whether regular NOC agents may configure the shared SMTP/IMAP support inbox credentials or only view incoming ticket mail.
      </p>
      <label className="nc-check">
        <input
          type="checkbox"
          checked={allowed}
          disabled={save.isPending}
          onChange={(e) => {
            const v = e.target.checked;
            setAllowed(v);
            save.mutate(v);
          }}
        />
        Allow NOC agents to edit the shared support mailbox configuration
        {save.isPending && <Loader2 size={12} className="ml-1 inline animate-spin" />}
      </label>
      {msg && <p className="pf-ok text-xs font-bold">{msg}</p>}
    </section>
  );
}
