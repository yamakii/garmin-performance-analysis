import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TrackPoint } from "../types";
import MapPanel from "./MapPanel";

// Leaflet needs a real DOM/canvas, which jsdom does not provide.
vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="map-container">{children}</div>
  ),
  TileLayer: () => <div data-testid="tile-layer" />,
  Polyline: () => <div data-testid="polyline" />,
  CircleMarker: ({ center }: { center: number[] }) => (
    <div data-testid="end">{center.join(",")}</div>
  ),
}));
vi.mock("leaflet/dist/leaflet.css", () => ({}));

const POINTS: TrackPoint[] = [
  { seq_no: 0, lat: 35.6, lon: 139.7 },
  { seq_no: 5, lat: 35.601, lon: 139.701 },
  { seq_no: 10, lat: 35.602, lon: 139.702 },
];

describe("MapPanel", () => {
  it("MapPanel renders nothing when points empty", () => {
    render(<MapPanel points={[]} />);

    expect(screen.getByText("GPSデータがありません")).toBeInTheDocument();
    expect(screen.queryByTestId("map-container")).not.toBeInTheDocument();
  });

  it("renders map with polyline when points exist", () => {
    render(<MapPanel points={POINTS} />);

    expect(screen.getByTestId("map-container")).toBeInTheDocument();
    expect(screen.getByTestId("polyline")).toBeInTheDocument();
    expect(screen.queryByText("GPSデータがありません")).not.toBeInTheDocument();
  });

  it("test_map_marks_the_ends_on_request", () => {
    const { rerender } = render(<MapPanel points={POINTS} />);
    expect(screen.queryAllByTestId("end")).toHaveLength(0);
    rerender(<MapPanel points={POINTS} ends />);
    expect(screen.getAllByTestId("end").map((end) => end.textContent)).toEqual([
      "35.6,139.7",
      "35.602,139.702",
    ]);
  });

  it("test_map_has_accessible_name", () => {
    render(<MapPanel points={POINTS} />);

    // Tiles and a polyline carry no text, so without a name the map is an
    // unlabeled hole in the page (#912).
    expect(
      screen.getByRole("region", { name: "コース地図" }),
    ).toBeInTheDocument();
  });
});
