import RiderRideClient from "@/components/rider-ride-client";

export default async function RidePage({ params }: { params: Promise<{ publicId: string }> }) {
  const { publicId } = await params;
  return <RiderRideClient publicId={publicId} />;
}
