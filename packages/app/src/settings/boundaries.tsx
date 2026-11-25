import { IconAlertCircle } from "@tabler/icons-react";
import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader } from "./layout";

/** Shown only if a page takes over a second to load: the shape of a page, no spinner. */
export function PagePending() {
  return (
    <div aria-busy className="flex animate-pulse flex-col gap-9" role="status">
      <span className="sr-only">Loading</span>
      <div className="flex flex-col gap-2.5">
        <div className="h-7 w-40 rounded-md bg-muted" />
        <div className="h-4 w-72 max-w-full rounded-md bg-muted" />
      </div>
      <div className="h-36 rounded-xl bg-muted" />
    </div>
  );
}

export function PageError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <>
      <PageHeader title="This page didn't load">Your settings are safe; only this page failed to show them.</PageHeader>
      <div className="flex items-start gap-3 rounded-xl bg-destructive/10 px-4 py-3 text-[14px] text-destructive">
        <IconAlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 break-words">{error instanceof Error ? error.message : String(error)}</span>
      </div>
      <div>
        <Button
          variant="outline"
          onClick={() => {
            reset();
            void router.invalidate();
          }}
        >
          Try again
        </Button>
      </div>
    </>
  );
}

export function PageNotFound() {
  return (
    <>
      <PageHeader title="No such page">This link points at a settings page that doesn't exist.</PageHeader>
      <div>
        <Button variant="outline" nativeButton={false} render={<Link to="/general" />}>
          Go to General
        </Button>
      </div>
    </>
  );
}
