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
      className={`rounded-[2.6rem] border border-[#2a2d35] bg-[#111318] p-[7px] shadow-[0_30px_60px_-24px_rgba(30,26,60,0.45),0_8px_20px_-10px_rgba(30,26,60,0.25)] ${className}`}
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
