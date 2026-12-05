import { useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, Search, X } from "lucide-react";
import {
  DEPOTS,
  STOCK_ITEMS,
  depotLabel,
  formatQty,
  normalizeSearch,
  verdictLabel,
  verdictOf,
  type Depot,
  type StockItem,
} from "@/lib/stock";

const STORAGE_KEY = "union-stock-control-v1";

type Tab = "control" | "done";

type Counts = Record<string, number>;

type Store = {
  depot: Depot;
  tab: Tab;
  counts: Record<Depot, Counts>;
};

const EMPTY_COUNTS = (): Record<Depot, Counts> => ({
  olavarria: {},
  cordoba: {},
  polo: {},
});

const DEFAULT_STORE: Store = {
  depot: "cordoba",
  tab: "control",
  counts: EMPTY_COUNTS(),
};

function readStore(): Store | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<Store>;
    const depot: Depot =
      data.depot === "olavarria" || data.depot === "cordoba" || data.depot === "polo"
        ? data.depot
        : "cordoba";
    const tab: Tab = data.tab === "done" ? "done" : "control";
    const counts = EMPTY_COUNTS();
    for (const id of ["olavarria", "cordoba", "polo"] as const) {
      const bag = data.counts?.[id];
      if (!bag || typeof bag !== "object") continue;
      for (const [code, value] of Object.entries(bag)) {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          counts[id][code] = Math.round(value);
        }
      }
    }
    return { depot, tab, counts };
  } catch {
    return null;
  }
}

function Field({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className="text-sm leading-snug text-pretty">
      <span className="text-faint">{label}: </span>
      <span className={strong ? "font-medium text-fg" : "text-fg"}>{value}</span>
    </p>
  );
}

function Mark({ checked }: { checked: boolean }) {
  return (
    <span
      className={
        "mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border " +
        (checked ? "border-fg bg-fg text-bg" : "border-faint bg-transparent")
      }
      aria-hidden="true"
    >
      {checked ? <Check className="size-4" strokeWidth={2.5} /> : null}
    </span>
  );
}

export function StockControl() {
  const [store, setStore] = useState<Store>(DEFAULT_STORE);
  const [hydrated, setHydrated] = useState(false);
  const [query, setQuery] = useState("");
  const [sheetCode, setSheetCode] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    const loaded = readStore();
    if (loaded) setStore(loaded);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }, [store, hydrated]);

  useEffect(() => {
    if (!sheetCode && !confirmReset) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSheetCode(null);
        setConfirmReset(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [sheetCode, confirmReset]);

  const { depot, tab } = store;
  const counts = store.counts[depot];

  const catalog = useMemo(() => {
    return STOCK_ITEMS.filter((item) => item[depot] > 0);
  }, [depot]);

  const byCode = useMemo(() => {
    const map = new Map<string, StockItem>();
    for (const item of catalog) map.set(item.codigo, item);
    return map;
  }, [catalog]);

  const pending = useMemo(
    () => catalog.filter((item) => counts[item.codigo] === undefined),
    [catalog, counts],
  );

  const done = useMemo(() => {
    const rows: { item: StockItem; counted: number }[] = [];
    for (const item of catalog) {
      const counted = counts[item.codigo];
      if (counted === undefined) continue;
      rows.push({ item, counted });
    }
    return rows.reverse();
  }, [catalog, counts]);

  const needle = normalizeSearch(query);

  const visiblePending = useMemo(() => {
    if (!needle) return pending;
    return pending.filter((item) => matches(item, needle));
  }, [pending, needle]);

  const visibleDone = useMemo(() => {
    if (!needle) return done;
    return done.filter(({ item }) => matches(item, needle));
  }, [done, needle]);

  const total = catalog.length;
  const doneCount = done.length;
  const progress = total === 0 ? 0 : Math.round((doneCount / total) * 100);
  const complete = total > 0 && pending.length === 0;

  const diffs = useMemo(
    () => done.filter(({ item, counted }) => counted !== item[depot]),
    [done, depot],
  );
  const faltan = diffs.filter(({ item, counted }) => counted < item[depot]);
  const sobran = diffs.filter(({ item, counted }) => counted > item[depot]);
  const okCount = doneCount - diffs.length;

  const sheetItem = sheetCode ? byCode.get(sheetCode) : undefined;
  const sheetExpected = sheetItem ? sheetItem[depot] : 0;
  const draftNumber = /^\d+$/.test(draft) ? Number(draft) : null;

  function patch(partial: Partial<Store> | ((current: Store) => Store)) {
    setStore((current) => (typeof partial === "function" ? partial(current) : { ...current, ...partial }));
  }

  function openSheet(item: StockItem) {
    setDraft(String(item[depot]));
    setSheetCode(item.codigo);
  }

  function commit(codigo: string, counted: number) {
    const wasLast = pending.length === 1 && pending[0]?.codigo === codigo;
    setStore((current) => ({
      ...current,
      tab: wasLast ? "done" : current.tab,
      counts: {
        ...current.counts,
        [current.depot]: { ...current.counts[current.depot], [codigo]: counted },
      },
    }));
    setSheetCode(null);
  }

  function undo(codigo: string) {
    setStore((current) => {
      const next = { ...current.counts[current.depot] };
      delete next[codigo];
      return {
        ...current,
        counts: { ...current.counts, [current.depot]: next },
      };
    });
  }

  function resetDepot() {
    setStore((current) => ({
      ...current,
      tab: "control",
      counts: { ...current.counts, [current.depot]: {} },
    }));
    setConfirmReset(false);
    setQuery("");
  }

  const place = depotLabel(depot);

  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg">
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div>
          <p className="text-xs tracking-widest text-faint uppercase">Unión</p>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">Control de stock</h1>
        </div>
        <button
          type="button"
          onClick={() => setConfirmReset(true)}
          className="mt-1 inline-flex h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm text-muted active:bg-chip disabled:opacity-40"
          disabled={doneCount === 0}
        >
          <RotateCcw className="size-4" strokeWidth={1.75} />
          Reiniciar
        </button>
      </div>

      <header className="sticky top-0 z-20 border-b border-line bg-bg/95 px-4 pt-3 pb-3 backdrop-blur-md">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-chip p-1" role="tablist" aria-label="Depósito">
            {DEPOTS.map((option) => {
              const selected = option.id === depot;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setSheetCode(null);
                    setQuery("");
                    patch({ depot: option.id });
                  }}
                  className={
                    "h-11 rounded-lg text-sm font-medium " +
                    (selected ? "bg-fg text-bg" : "text-muted active:text-fg")
                  }
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-faint">
            {DEPOTS.find((item) => item.id === depot)?.source} · {formatQty(total)} con stock
          </p>

          <div className="mt-3 h-1 overflow-hidden rounded-full bg-chip" aria-hidden="true">
            <div className="h-full bg-fg" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted tabular-nums">
            {formatQty(doneCount)} de {formatQty(total)} controladas
          </p>

          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-chip p-1" role="tablist" aria-label="Listas">
            <TabButton
              active={tab === "control"}
              label="Control"
              count={pending.length}
              onClick={() => patch({ tab: "control" })}
            />
            <TabButton
              active={tab === "done"}
              label="Controladas"
              count={doneCount}
              onClick={() => patch({ tab: "done" })}
            />
          </div>

          <label className="mt-3 flex h-12 items-center gap-2 rounded-xl border border-line bg-surface px-3">
            <Search className="size-4 shrink-0 text-faint" strokeWidth={1.75} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Código o medida"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-faint"
              enterKeyHint="search"
              aria-label="Buscar cubierta"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="grid size-8 place-items-center rounded-lg text-muted active:bg-chip"
                aria-label="Borrar búsqueda"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </label>
      </header>

      {tab === "control" ? (
        <section aria-label="Cubiertas por controlar">
          {complete && !needle ? (
            <div className="px-4 py-8">
              <Result
                place={place}
                total={total}
                okCount={okCount}
                faltan={faltan}
                sobran={sobran}
                depot={depot}
                onUndo={undo}
              />
            </div>
          ) : visiblePending.length === 0 ? (
            <Empty
              title={
                complete
                  ? "Esa cubierta ya fue controlada"
                  : pending.length === 0
                    ? "Sin stock en este depósito"
                    : "Sin coincidencias"
              }
              detail={
                complete
                  ? "Está en la pestaña Controladas."
                  : pending.length === 0
                    ? "No hay cubiertas con cantidad mayor a cero."
                    : "Probá con otro código o medida."
              }
            />
          ) : (
            <ul>
              {visiblePending.map((item) => (
                <li key={item.codigo} className="border-b border-line">
                  <button
                    type="button"
                    onClick={() => openSheet(item)}
                    className="flex w-full items-start gap-3 px-4 py-3.5 text-left active:bg-chip"
                  >
                    <Mark checked={false} />
                    <span className="min-w-0 flex-1">
                      <Field label="Código" value={item.codigo} strong />
                      <Field label="Descripción" value={item.descripcion} />
                      <Field label="Cantidad" value={formatQty(item[depot])} strong />
                      <p className="mt-1 text-xs text-faint">
                        {item.marca} · {item.rubro}
                      </p>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section aria-label="Cubiertas controladas" className="pb-8">
          {complete && !needle ? (
            <div className="border-b border-line px-4 py-5">
              <Result
                place={place}
                total={total}
                okCount={okCount}
                faltan={faltan}
                sobran={sobran}
                depot={depot}
                onUndo={undo}
              />
            </div>
          ) : null}

          {visibleDone.length === 0 ? (
            <Empty
              title={doneCount === 0 ? "Todavía no hay controladas" : "Sin coincidencias"}
              detail={
                doneCount === 0
                  ? "Marcá una cubierta en Control. Elegí OK o completá la cantidad física."
                  : "Probá con otro código o medida."
              }
            />
          ) : (
            <ul>
              {visibleDone.map(({ item, counted }) => {
                const expected = item[depot];
                const verdict = verdictOf(expected, counted);
                return (
                  <li key={item.codigo} className="border-b border-line px-4 py-3.5">
                    <div className="flex items-start gap-3">
                      <Mark checked />
                      <div className="min-w-0 flex-1">
                        <Field label="Código" value={item.codigo} strong />
                        <Field label="Descripción" value={item.descripcion} />
                        <Field label="Cantidad" value={formatQty(expected)} strong />
                        {verdict === "ok" ? (
                          <Field label="Estado" value="OK" strong />
                        ) : (
                          <>
                            <Field label="Físico" value={formatQty(counted)} strong />
                            <Field label="Estado" value={verdictLabel(expected, counted)} strong />
                          </>
                        )}
                        <p className="mt-1 text-xs text-faint">
                          {item.marca} · {item.rubro}
                        </p>
                        <button
                          type="button"
                          onClick={() => undo(item.codigo)}
                          className="mt-1 inline-flex h-11 items-center text-sm text-muted active:text-fg"
                        >
                          Deshacer
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {sheetItem ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center">
          <button
            type="button"
            className="absolute inset-0 bg-bg/80"
            aria-label="Cerrar"
            onClick={() => setSheetCode(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
            className="safe-pad relative z-10 w-full max-w-lg rounded-t-3xl border border-line bg-surface px-4 pt-3"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
            <div className="flex items-start justify-between gap-3">
              <h2 id="sheet-title" className="text-lg font-semibold tracking-tight">
                Controlar
              </h2>
              <button
                type="button"
                onClick={() => setSheetCode(null)}
                className="grid size-11 place-items-center rounded-xl border border-line text-muted"
                aria-label="Cerrar"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-3">
              <Field label="Código" value={sheetItem.codigo} strong />
              <Field label="Descripción" value={sheetItem.descripcion} />
              <Field label="Cantidad" value={formatQty(sheetExpected)} strong />
            </div>

            <button
              type="button"
              onClick={() => commit(sheetItem.codigo, sheetExpected)}
              className="mt-5 h-12 w-full rounded-xl bg-fg text-sm font-medium text-bg active:opacity-80"
            >
              OK
            </button>
            <p className="mt-2 text-center text-xs text-faint">La cantidad física coincide</p>

            <div className="mt-5 border-t border-line pt-4">
              <p className="text-sm font-medium">Completar la cantidad</p>
              <p className="mt-1 text-xs text-faint">Puede faltar o sobrar respecto del digital.</p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  className="grid size-12 shrink-0 place-items-center rounded-xl border border-line text-lg active:bg-chip"
                  onClick={() => setDraft(String(Math.max(0, (draftNumber ?? sheetExpected) - 1)))}
                  aria-label="Restar uno"
                >
                  −
                </button>
                <input
                  inputMode="numeric"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
                  className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-bg text-center text-2xl font-medium tabular-nums outline-none"
                  aria-label="Cantidad física"
                />
                <button
                  type="button"
                  className="grid size-12 shrink-0 place-items-center rounded-xl border border-line text-lg active:bg-chip"
                  onClick={() => setDraft(String((draftNumber ?? sheetExpected) + 1))}
                  aria-label="Sumar uno"
                >
                  +
                </button>
              </div>
              <p className="mt-2 min-h-5 text-center text-sm font-medium tabular-nums">
                {draftNumber === null ? "Ingresá un número" : verdictLabel(sheetExpected, draftNumber)}
              </p>
              <button
                type="button"
                disabled={draftNumber === null}
                onClick={() => {
                  if (draftNumber === null) return;
                  commit(sheetItem.codigo, draftNumber);
                }}
                className="mb-2 h-12 w-full rounded-xl border border-fg text-sm font-medium text-fg disabled:border-line disabled:text-faint"
              >
                Confirmar cantidad
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmReset ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center">
          <button
            type="button"
            className="absolute inset-0 bg-bg/80"
            aria-label="Cerrar"
            onClick={() => setConfirmReset(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
            className="safe-pad relative z-10 w-full max-w-lg rounded-t-3xl border border-line bg-surface px-4 pt-5 sm:rounded-3xl sm:mb-0"
          >
            <h2 id="reset-title" className="text-lg font-semibold tracking-tight">
              Reiniciar {place}
            </h2>
            <p className="mt-2 text-sm text-muted text-pretty">
              Se borran las cubiertas ya controladas de este depósito. Olavarría, Córdoba y Polo no se mezclan.
            </p>
            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={resetDepot}
                className="h-12 rounded-xl bg-fg text-sm font-medium text-bg"
              >
                Reiniciar control
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="mb-2 h-12 rounded-xl border border-line text-sm text-muted"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function matches(item: StockItem, needle: string): boolean {
  const haystack = normalizeSearch(
    `${item.codigo} ${item.descripcion} ${item.marca} ${item.rubro}`,
  );
  return haystack.includes(needle);
}

function TabButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={
        "flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-medium " +
        (active ? "bg-fg text-bg" : "text-muted")
      }
    >
      {label}
      <span className={"tabular-nums " + (active ? "text-bg/70" : "text-faint")}>{formatQty(count)}</span>
    </button>
  );
}

function Empty({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="px-6 py-16 text-center">
      <p className="text-base font-medium text-balance">{title}</p>
      <p className="mt-2 text-sm text-muted text-pretty">{detail}</p>
    </div>
  );
}

function Result({
  place,
  total,
  okCount,
  faltan,
  sobran,
  depot,
  onUndo,
}: {
  place: string;
  total: number;
  okCount: number;
  faltan: { item: StockItem; counted: number }[];
  sobran: { item: StockItem; counted: number }[];
  depot: Depot;
  onUndo: (codigo: string) => void;
}) {
  const clean = faltan.length === 0 && sobran.length === 0;

  if (clean) {
    return (
      <div className="rounded-card border border-line bg-surface px-5 py-8 text-center">
        <p className="text-xs tracking-widest text-faint uppercase">Resultado · {place}</p>
        <p className="mt-3 text-5xl font-semibold tracking-tight">OK</p>
        <p className="mt-3 text-sm text-muted text-balance">
          Las {formatQty(total)} cubiertas coinciden con el stock digital.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs tracking-widest text-faint uppercase">Resultado · {place}</p>
      <p className="mt-2 text-sm text-muted tabular-nums">
        {formatQty(okCount)} OK · {formatQty(faltan.length)} faltan · {formatQty(sobran.length)} sobran
      </p>
      <DiffGroup title="Faltan" rows={faltan} depot={depot} onUndo={onUndo} />
      <DiffGroup title="Sobran" rows={sobran} depot={depot} onUndo={onUndo} />
    </div>
  );
}

function DiffGroup({
  title,
  rows,
  depot,
  onUndo,
}: {
  title: string;
  rows: { item: StockItem; counted: number }[];
  depot: Depot;
  onUndo: (codigo: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="mt-4">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="mt-2 overflow-hidden rounded-card border border-line">
        {rows.map(({ item, counted }, index) => {
          const expected = item[depot];
          return (
            <li
              key={item.codigo}
              className={"bg-surface px-3 py-3 " + (index > 0 ? "border-t border-line" : "")}
            >
              <Field label="Código" value={item.codigo} strong />
              <Field label="Descripción" value={item.descripcion} />
              <Field label="Cantidad" value={formatQty(expected)} />
              <Field label="Físico" value={formatQty(counted)} strong />
              <Field label="Estado" value={verdictLabel(expected, counted)} strong />
              <button
                type="button"
                onClick={() => onUndo(item.codigo)}
                className="mt-1 inline-flex h-11 items-center text-sm text-muted"
              >
                Deshacer
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
