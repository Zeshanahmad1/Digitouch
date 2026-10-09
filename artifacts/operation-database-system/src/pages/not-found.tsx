import { Card, CardContent } from '@/components/ui/card';
import { AlertCircle } from 'lucide-react';
import { Link } from 'wouter';

export default function NotFound() {
  return (
    <div className="ods-not-found min-h-[100dvh] w-full flex items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md mx-4 border-border bg-card shadow-elevated">
        <CardContent className="pt-6">
          <div className="mb-4 flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-warning/10 text-warning">
              <AlertCircle className="h-5 w-5" />
            </span>
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-primary">Workspace route</p>
              <h1 className="mt-1 text-2xl font-bold text-foreground">
              Page not found
            </h1>
            </div>
          </div>

          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            This address does not point to an available workspace page. Check the link or return to the operations home.
          </p>
          <Link href="/" className="mt-6 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Return to workspace
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
