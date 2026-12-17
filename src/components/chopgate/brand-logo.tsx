import logoUrl from "@/assets/chopify-full-logo.webp";

export function BrandLogo({ className }: { className?: string }) {
  return <img src={logoUrl} alt="Chopify" className={className} decoding="async" />;
}
