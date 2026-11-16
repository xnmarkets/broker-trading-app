import Image from "next/image";

/**
 * A real app screenshot (640×1428, a Pixel 9 Pro capture) in a minimal device frame.
 * Width is set by the parent; height follows the screenshot's aspect ratio.
 */
export function Phone({
  src,
  alt,
  className = "",
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <div
      className={`rounded-[2.6rem] border border-line-strong bg-[#0a0c10] p-[7px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9),inset_0_0_0_1px_rgba(255,255,255,0.04)] ${className}`}
    >
      <div className="relative overflow-hidden rounded-[2.2rem] bg-ink">
        <Image
          src={src}
          alt={alt}
          width={640}
          height={1428}
          priority={priority}
          sizes="(min-width: 1024px) 300px, 60vw"
          className="block h-auto w-full"
        />
        {/* camera punch-hole, matching the Pixel's */}
        <span className="absolute top-[1.4%] left-1/2 h-[1.9%] w-[4.2%] -translate-x-1/2 rounded-full bg-black" />
      </div>
    </div>
  );
}
