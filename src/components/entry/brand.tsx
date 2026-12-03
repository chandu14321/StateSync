import Link from "next/link";
import { Layers2 } from "lucide-react";

export function Brand() {
  return <Link href="/" className="brand"><span className="brand-icon"><Layers2 size={19} strokeWidth={1.75} aria-hidden="true" /></span>StateSync</Link>;
}
