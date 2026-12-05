import Image from "next/image";
import { cn } from "@/lib/utils";

type LogoVariant = "auto" | "color" | "white";

function LogoImage({
  size,
  variant,
  sizes,
  wrapperClassName,
}: {
  size: number;
  variant: LogoVariant;
  sizes?: string;
  wrapperClassName?: string;
}) {
  const sizesAttr = sizes ?? `${size}px`;

  if (variant === "color") {
    return (
      <div
        className={cn("relative shrink-0", wrapperClassName)}
        style={{ width: size, height: size }}
      >
        <Image
          src="/brand/logo-color.png"
          alt="Project Manager"
          fill
          sizes={sizesAttr}
          className="object-contain"
          priority
        />
      </div>
    );
  }

  if (variant === "white") {
    return (
      <div
        className={cn("relative shrink-0", wrapperClassName)}
        style={{ width: size, height: size }}
      >
        <Image
          src="/brand/logo-white.png"
          alt="Project Manager"
          fill
          sizes={sizesAttr}
          className="object-contain"
          priority
        />
      </div>
    );
  }

  return (
    <div
      className={cn("relative shrink-0", wrapperClassName)}
      style={{ width: size, height: size }}
    >
      <Image
        src="/brand/logo-color.png"
        alt="Project Manager"
        fill
        sizes={sizesAttr}
        className="block object-contain dark:hidden"
        priority
      />
      <Image
        src="/brand/logo-white.png"
        alt=""
        aria-hidden
        fill
        sizes={sizesAttr}
        className="hidden object-contain dark:block"
        priority
      />
    </div>
  );
}

export function Logo({
  className,
  iconOnly = false,
  size = 32,
  variant = "auto",
}: {
  className?: string;
  iconOnly?: boolean;
  size?: number;
  variant?: LogoVariant;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <LogoImage size={size} variant={variant} />
      {!iconOnly && (
        <span className="text-[15px] font-semibold tracking-tight">
          Project Manager
        </span>
      )}
    </div>
  );
}

export function LogoMark({
  size = 96,
  variant = "auto",
}: {
  size?: number;
  variant?: LogoVariant;
}) {
  return <LogoImage size={size} variant={variant} />;
}

export function LogoFull({
  width = 180,
  variant = "auto",
}: {
  width?: number;
  variant?: LogoVariant;
}) {
  return <LogoImage size={width} variant={variant} />;
}
