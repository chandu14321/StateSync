"use client";

import Link, { type LinkProps } from "next/link";
import { Layers2 } from "lucide-react";

export function Brand({ onNavigate }: Pick<LinkProps, "onNavigate">) {
  return <Link href="/" className="brand" onNavigate={onNavigate}><span className="brand-icon"><Layers2 size={19} strokeWidth={1.75} aria-hidden="true" /></span>StateSync</Link>;
}
