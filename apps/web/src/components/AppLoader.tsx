import { BrandMark } from "@/components/BrandMark";

/** Full-screen loading state: a black field, the mark inside a pulsing gold ring, a sweeping bar. */
export function AppLoader({ label = "Mapping your next view" }: { label?: string }) {
  return (
    <div className="relative grid min-h-svh place-items-center overflow-hidden bg-black px-6 text-white" role="status" aria-live="polite" aria-label={label}>
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(rgb(255_255_255/0.09)_1px,transparent_1px)] [background-size:6px_6px] [mask-image:radial-gradient(50%_50%_at_50%_50%,#000,transparent)]"
      />
      <div aria-hidden className="loader-orbit absolute size-[26rem] rounded-full border border-white/10 sm:size-[34rem]" />
      <div className="relative flex w-full max-w-sm flex-col items-center text-center">
        <div className="loader-mark relative grid size-20 place-items-center rounded-[22px] bg-white shadow-[0_30px_80px_-20px_rgba(226,194,126,.45)]">
          <span aria-hidden className="loader-halo absolute -inset-2 rounded-[28px] border border-[#e2c27e]/60" />
          <BrandMark className="size-10 text-black" />
        </div>
        <p className="mt-10 font-mono text-[11px] font-medium tracking-[.16em] text-[#e2c27e] uppercase">RepoMind · Working</p>
        <p className="mt-3 text-[26px] font-medium tracking-[-.035em] sm:text-[30px]">{label}</p>
        <div aria-hidden className="relative mt-8 h-[2px] w-48 overflow-hidden rounded-full bg-white/10">
          <span className="loader-track absolute inset-y-0 w-2/5 rounded-full bg-gradient-to-r from-transparent via-[#e2c27e] to-transparent" />
        </div>
        <span className="sr-only">Please wait.</span>
      </div>
    </div>
  );
}
