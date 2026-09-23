"use client";

import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from "react-leaflet";

type Point = { latitude: number; longitude: number };

function FitRoute({ points }: { points: Point[] }) {
  const map = useMap();
  useEffect(() => {
    const last = points.at(-1);
    if (!last) return;
    if (points.length === 1) {
      map.setView([last.latitude, last.longitude], 16, { animate: false });
      return;
    }
    map.fitBounds(points.map((point) => [point.latitude, point.longitude] as [number, number]), { padding: [20, 20] });
  }, [map, points]);
  return null;
}

export default function RideMap({ points }: { points: Point[] }) {
  const last = points.at(-1);
  if (!last) {
    return <div className="flex h-52 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 px-5 text-center text-sm text-slate-600">Finding your current location…</div>;
  }
  const center: [number, number] = [last.latitude, last.longitude];
  const route = points.map((point) => [point.latitude, point.longitude] as [number, number]);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200">
      <MapContainer center={center} zoom={15} scrollWheelZoom={false} zoomControl={false} className="h-52 w-full">
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>' url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png" />
        {route.length > 1 ? <Polyline positions={route} pathOptions={{ color: "#0f172a", weight: 5 }} /> : null}
        {last ? <CircleMarker center={[last.latitude, last.longitude]} radius={7} pathOptions={{ color: "#1d4ed8", fillColor: "#1d4ed8", fillOpacity: 1 }} /> : null}
        <FitRoute points={points} />
      </MapContainer>
    </div>
  );
}
