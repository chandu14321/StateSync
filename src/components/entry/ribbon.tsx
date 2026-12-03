"use client";

import { useEffect, useRef } from "react";

function point(u: number, v: number) {
  const twist = (u - 0.5) * Math.PI * 2.05;
  const span = (v - 0.5) * 178;
  return [
    95 + u * 785 + span * Math.sin(twist) * 0.68,
    395 - u * 184 + Math.sin((u * 1.9 + 0.12) * Math.PI) * 128 + span * Math.cos(twist),
  ] as const;
}

export function Ribbon() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, 960, 640);
    const tint = context.createLinearGradient(80, 480, 905, 160);
    tint.addColorStop(0, "rgba(142,139,185,0.04)");
    tint.addColorStop(0.33, "rgba(143,121,255,0.46)");
    tint.addColorStop(0.63, "rgba(175,152,255,0.80)");
    tint.addColorStop(0.83, "rgba(114,155,248,0.50)");
    tint.addColorStop(1, "rgba(113,217,249,0.05)");
    context.strokeStyle = tint;
    context.lineWidth = 1.05;

    const strand = (u: (t: number) => number, v: (t: number) => number) => {
      context.beginPath();
      context.moveTo(...point(u(0), v(0)));
      for (let i = 1; i <= 100; i++) context.lineTo(...point(u(i / 100), v(i / 100)));
      context.stroke();
    };

    for (let i = 0; i < 24; i++) strand((t) => t, () => i / 23);
    context.globalAlpha = 0.56;
    for (let i = 0; i < 16; i++) strand(() => i / 15, (t) => t);
    context.globalAlpha = 1;
  }, []);

  return <canvas ref={canvas} width={960} height={640} className="ribbon" aria-hidden="true" />;
}
