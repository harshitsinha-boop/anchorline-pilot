/** ILLUSTRATIVE split of the $100,000. Replace with the actual contributions before real use. */
export const FAMILIES_LABEL = "Illustrative split. Replace with the actual contributions.";
const amounts = [14000, 12000, 10500, 9500, 8500, 7500, 7000, 6500, 6000, 5500, 4500, 3500, 3000, 2000];
export const FAMILIES = amounts.map((usd, i) => {
  const n = String(i + 1).padStart(2, "0");
  return { id: i + 1, slug: `family-${n}`, name: `Family ${n}`, contributionUsd: usd, units: usd / 100 };
});
export const PILOT_CAPITAL = 100_000;
