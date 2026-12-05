import stockFile from "@/data/stock.json";

export type Depot = "olavarria" | "cordoba" | "polo";

export type StockItem = {
  codigo: string;
  descripcion: string;
  marca: string;
  rubro: string;
  cordoba: number;
  olavarria: number;
  polo: number;
};

export const DEPOTS: { id: Depot; label: string; source: string }[] = [
  { id: "olavarria", label: "Olavarría", source: "D) OLAVARRIA" },
  { id: "cordoba", label: "Córdoba", source: "B) TRUCK CORDOBA" },
  { id: "polo", label: "Polo", source: "F) POLO" },
];

export const STOCK_ITEMS: StockItem[] = stockFile.items;

export function depotLabel(depot: Depot): string {
  return DEPOTS.find((item) => item.id === depot)?.label ?? depot;
}

export function formatQty(value: number): string {
  return String(Math.round(value));
}

export function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export type Verdict = "ok" | "falta" | "sobra";

export function verdictOf(expected: number, counted: number): Verdict {
  if (counted === expected) return "ok";
  return counted < expected ? "falta" : "sobra";
}

export function verdictLabel(expected: number, counted: number): string {
  const verdict = verdictOf(expected, counted);
  if (verdict === "ok") return "OK";
  const delta = Math.abs(expected - counted);
  return verdict === "falta" ? `Faltan ${formatQty(delta)}` : `Sobran ${formatQty(delta)}`;
}
