"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";

export default function RideQr({ value }: { value: string }) {
  const [image, setImage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(value, { errorCorrectionLevel: "M", margin: 4, width: 280 }).then((url) => {
      if (active) setImage(url);
    });
    return () => {
      active = false;
    };
  }, [value]);

  return (
    <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-5">
      {image ? <Image className="h-64 w-64" src={image} alt="Lime Wheels ride QR code" width={280} height={280} unoptimized /> : <div className="h-64 w-64 animate-pulse rounded bg-slate-100" />}
      <span className="mt-3 text-base font-semibold tracking-[0.28em] text-slate-900">Lime Wheels</span>
      <p className="mt-2 text-center text-xs text-slate-500">Show this to the driver</p>
    </div>
  );
}
