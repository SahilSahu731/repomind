"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { Logo } from "@/components/site/Logo";

export default function AppError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <main className="relative grid min-h-[80svh] place-items-center overflow-hidden bg-black px-6 py-20 text-[#f3eee6]">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgb(243_238_230/0.07)_1px,transparent_1px)] [background-size:6px_6px] [mask-image:radial-gradient(60%_60%_at_50%_45%,#000,transparent)]" />
      <div className="relative w-full max-w-[620px] text-center">
        <Logo size={22} className="justify-center" />
        <p className="mt-12 font-mono text-[11.5px] font-medium tracking-[.14em] text-[#eca587] uppercase">Unexpected interruption</p>
        <h1 className="mt-5 text-[clamp(38px,6vw,60px)] leading-[1.08] font-normal tracking-[-.02em] [font-family:var(--font-brand-serif),Georgia,serif]">This page failed to load.</h1>
        <p className="mx-auto mt-5 max-w-[460px] text-[16px] leading-relaxed text-[#d2cbc0]">Nothing in your repository was changed. Try this view again, or head back home.</p>
        {error.digest ? <p className="mt-4 font-mono text-[11px] tracking-[.1em] text-[#a39c92] uppercase">Reference · {error.digest}</p> : null}
        <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => unstable_retry()}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[#f3eee6] px-6 text-[15px] font-medium text-[#1a1612] transition hover:bg-white hover:shadow-[0_0_0_4px_rgba(217,119,87,.25)]"
          >
            <RefreshCw className="size-4" aria-hidden /> Try again
          </button>
          <Link href="/" className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[#3a3632] px-6 text-[15px] font-medium transition hover:border-[#f3eee6]">
            <ArrowLeft className="size-4" aria-hidden /> Return home
          </Link>
        </div>
      </div>
    </main>
  );
}
