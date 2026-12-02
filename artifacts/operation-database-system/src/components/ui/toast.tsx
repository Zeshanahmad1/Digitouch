import * as React from "react";

export type ToastProps = React.HTMLAttributes<HTMLDivElement> & {
  variant?: "default" | "destructive";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export type ToastActionElement = React.ReactElement<typeof ToastAction>;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function ToastViewport() {
  return (
    <div
      className="fixed bottom-4 right-4 z-[100] flex max-h-screen w-full max-w-[380px] flex-col gap-2 p-2 pointer-events-none"
      aria-live="polite"
    />
  );
}

export const Toast = React.forwardRef<HTMLDivElement, ToastProps>(
  ({ className = "", variant = "default", children, ...props }, ref) => (
    <div
      ref={ref}
      role="status"
      className={`pointer-events-auto relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-xl border p-3.5 shadow-lg transition-all ${
        variant === "destructive"
          ? "border-destructive/40 bg-destructive text-destructive-foreground"
          : "border-border bg-card text-foreground"
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  ),
);
Toast.displayName = "Toast";

export const ToastTitle = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className = "", ...props }, ref) => (
    <div ref={ref} className={`text-sm font-semibold ${className}`} {...props} />
  ),
);
ToastTitle.displayName = "ToastTitle";

export const ToastDescription = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className = "", ...props }, ref) => (
    <div ref={ref} className={`text-xs opacity-90 ${className}`} {...props} />
  ),
);
ToastDescription.displayName = "ToastDescription";

export const ToastAction = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { altText?: string }
>(({ className = "", altText: _altText, ...props }, ref) => (
  <button
    ref={ref}
    type="button"
    className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted ${className}`}
    {...props}
  />
));
ToastAction.displayName = "ToastAction";

export const ToastClose = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className = "", ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label="Close"
      className={`rounded-md p-1 text-xs opacity-70 hover:opacity-100 ${className}`}
      {...props}
    >
      ×
    </button>
  ),
);
ToastClose.displayName = "ToastClose";
