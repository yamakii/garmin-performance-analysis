import type { ActivitySummary } from "../types";
import { CITIES, otherSpelling, placePairs, WARDS } from "./placeNames";
import { matchesText } from "./runKind";

function at(place: string | null): ActivitySummary {
  return {
    activity_id: 1,
    activity_date: "2030-05-20",
    activity_name: place == null ? "Running" : `${place} - Base`,
    location_name: place,
  } as ActivitySummary;
}

describe("searching for a place", () => {
  it.each(["戸田", "toda", "Toda City", "戸田市"])(
    "test_search_finds_both_spellings_of_a_place: %s",
    (text) => {
      const found = ["戸田市", "Toda City", "Example City", null].filter(
        (place) => matchesText(at(place), text),
      );
      expect(found).toEqual(["戸田市", "Toda City"]);
    },
  );

  it("test_a_place_outside_the_table_is_found_as_written", () => {
    expect(matchesText(at("Example City"), "example")).toBe(true);
    expect(otherSpelling("Example City")).toBeNull();
  });

  it("test_city_and_ward_stay_apart", () => {
    expect(matchesText(at("多摩市"), "Tama City")).toBe(true);
    expect(matchesText(at("多摩市"), "Tama Ward")).toBe(false);
  });

  it.each([
    ["cities", CITIES],
    ["wards", WARDS],
  ])("test_no_place_is_listed_twice: %s", (_, list) => {
    const pairs = placePairs(list, "", "");
    for (const [japanese, roman] of pairs) {
      expect(japanese).toMatch(/^[^\sA-Za-z]+$/);
      expect(roman).toMatch(/^[A-Z][a-z]+ $/);
    }
    expect(new Set(pairs.map(([japanese]) => japanese)).size).toBe(pairs.length);
    expect(new Set(pairs.map(([, roman]) => roman)).size).toBe(pairs.length);
  });
});
