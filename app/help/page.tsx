import CorridorShell from "@/components/corridor-shell";

export default function HelpPage() {
  return (
    <CorridorShell>
      <h1 className="text-3xl font-semibold tracking-tight">How it works</h1>
      <ol className="mt-7 space-y-5 text-sm leading-6 text-slate-600">
        <li><strong className="text-slate-950">1. Start a ride.</strong> Show the QR code to a willing driver already going your way.</li>
        <li><strong className="text-slate-950">2. Confirm the driver.</strong> The driver scans, tells you a four-digit code, and you enter it.</li>
        <li><strong className="text-slate-950">3. Begin and measure.</strong> Once paired, either phone can begin the ride. Lime Wheels records time and distance. The minimum fare is A$5.00.</li>
        <li><strong className="text-slate-950">4. Finalize.</strong> When you get off, Lime Wheels calculates the fare. Payment is made separately through your bank.</li>
      </ol>
    </CorridorShell>
  );
}
