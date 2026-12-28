import type { LatLngBoundsExpression } from "leaflet";
import { useMemo } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { TrackPoint } from "../types";
import { INK_COLOR, PAPER_COLOR } from "./chartTheme";

/** Room for the whole course beside its conditions, without a screen of map. */
const MAP_HEIGHT = 280;

/**
 * GPS track map (Leaflet + OpenStreetMap). Renders a placeholder when the
 * activity has no GPS points (e.g. indoor runs).
 */
export default function MapPanel({
  points,
  ends = false,
}: {
  points: TrackPoint[];
  /** Mark where the run began (open circle) and ended (filled one). */
  ends?: boolean;
}) {
  const positions = useMemo(
    () => points.map((point) => [point.lat, point.lon] as [number, number]),
    [points],
  );

  const bounds = useMemo<LatLngBoundsExpression | null>(() => {
    if (points.length === 0) {
      return null;
    }
    const lats = points.map((point) => point.lat);
    const lons = points.map((point) => point.lon);
    return [
      [Math.min(...lats), Math.min(...lons)],
      [Math.max(...lats), Math.max(...lons)],
    ];
  }, [points]);

  if (points.length === 0 || bounds == null) {
    return (
      <p className="px-5 py-8 text-center text-sm text-ink-muted">
        GPSデータがありません
      </p>
    );
  }

  return (
    // The map is a landmark with a name (#912): its tiles and polyline carry no
    // text, so without a label it is an unnamed hole to a screen reader.
    <div role="region" aria-label="コース地図">
      <MapContainer
        bounds={bounds}
        scrollWheelZoom={false}
        style={{ width: "100%", height: MAP_HEIGHT }}
      >
        <TileLayer
          // Desaturated tiles (index.css .grayscale-tiles): the ink track is
          // the only figure on the map (#1116).
          className="grayscale-tiles"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Polyline
          positions={positions}
          pathOptions={{ color: INK_COLOR, weight: 2 }}
        />
        {ends && (
          <>
            <CircleMarker
              center={positions[0]}
              // The larger one, so that a loop shows both in one place.
              radius={8}
              interactive={false}
              pathOptions={{
                color: INK_COLOR,
                weight: 2,
                fillColor: PAPER_COLOR,
                fillOpacity: 1,
              }}
            />
            <CircleMarker
              center={positions[positions.length - 1]}
              radius={4}
              interactive={false}
              pathOptions={{
                color: INK_COLOR,
                weight: 1,
                fillColor: INK_COLOR,
                fillOpacity: 1,
              }}
            />
          </>
        )}
      </MapContainer>
    </div>
  );
}
