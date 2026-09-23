"use client";

import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from "react-leaflet";

type Point = { latitude: number; longitude: number };

function FitRoute({ points }: { points: Point[] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length < 2) return;
    map.fitBounds(points.map((point) => [point.latitude, point.longitude] as [number, number]), { padding: [20, 20] });
  }, [map, points]);
  return null;
}

export default function RideMap({ points }: { points: Point[] }) {
  const last = points.at(-1);
  const center: [number, number] = last ? [last.latitude, last.longitude] : [-33.8688, 151.2093];
  const route = points.map((point) => [point.latitude, point.longitude] as [number, number]);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200">
      <MapContainer center={center} zoom={15} scrollWheelZoom={false} zoomControl={false} className="h-52 w-full">
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {route.length > 1 ? <Polyline positions={route} pathOptions={{ color: "#0f172a", weight: 5 }} /> : null}
        {last ? <CircleMarker center={[last.latitude, last.longitude]} radius={7} pathOptions={{ color: "#1d4ed8", fillColor: "#1d4ed8", fillOpacity: 1 }} /> : null}
        <FitRoute points={points} />
      </MapContainer>
    </div>
  );
}
