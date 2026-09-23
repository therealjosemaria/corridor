import DriverTripDetailClient from "@/components/driver-trip-detail-client";

export default async function DriverTripDetailPage({ params }: { params: Promise<{ publicId: string }> }) {
  const { publicId } = await params;
  return <DriverTripDetailClient publicId={publicId} />;
}
