import CorridorShell from "@/components/corridor-shell";
import Link from "next/link";

export default function HelpPage() {
  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">How it works</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">A simple digital handshake</h1>
      <ol className="mt-7 space-y-5 text-sm leading-6 text-slate-600">
        <li><strong className="text-slate-950">1. Start a ride.</strong> Show the QR code to a willing driver already going your way.</li>
        <li><strong className="text-slate-950">2. Confirm the driver.</strong> The driver scans, tells you a four-digit code, and you enter it.</li>
        <li><strong className="text-slate-950">3. Begin and measure.</strong> The driver starts the ride. CORRIDOR records time and distance.</li>
        <li><strong className="text-slate-950">4. Finalize.</strong> When you get off, CORRIDOR calculates the fare. Payment is made separately through your bank.</li>
      </ol>
      <Link className="mt-8 block text-center text-sm font-medium text-slate-600 underline underline-offset-4" href="/">Back to CORRIDOR</Link>
    </CorridorShell>
  );
}
