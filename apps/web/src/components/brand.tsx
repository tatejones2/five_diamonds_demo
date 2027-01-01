/** Header logo. The words inside the artwork are too small to read at this size, so the name sits beside it. */
export function BrandLogo() {
  return (
    <span className="flex items-center gap-2.5">
      <img src={`${import.meta.env.BASE_URL}logo-small.webp`} alt="" width={163} height={168} className="h-13 w-auto shrink-0" />
      <span className="text-ink">
        <span className="block font-display text-[19px] font-bold uppercase leading-none tracking-wide">5 Diamonds</span>
        <span className="block text-[10.5px] font-semibold uppercase leading-tight tracking-[0.2em] text-brand-sky-ink">Tournament Baseball</span>
      </span>
    </span>
  );
}

/** The full logo on its own, for places with room to read it. Set the height with `className`. */
export const FullLogo = ({ className }: { className: string }) => (
  <img src={`${import.meta.env.BASE_URL}logo.webp`} alt="5 Diamonds Tournament Baseball" width={524} height={541} className={`w-auto ${className}`} />
);
