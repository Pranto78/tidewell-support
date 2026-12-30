import Link from "next/link";
import Image from "next/image";
import mark from "./icon.svg";

export function Mark({ size = 38 }: { size?: number }) {
  return <Image src={mark} width={size} height={size} alt="" unoptimized />;
}

export default function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link className="brand" href={href} aria-label="Tidewell home">
      <Mark />
      <span>Tidewell</span>
    </Link>
  );
}
