import DriverJoinClient from "@/components/driver-join-client";

export default async function JoinPage({ params, searchParams }: { params: Promise<{ publicId: string }>; searchParams: Promise<{ token?: string }> }) {
  const { publicId } = await params;
  const { token = "" } = await searchParams;
  return <DriverJoinClient publicId={publicId} token={token} />;
}
