"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./gallery.module.css";

export type CatalogPresenter = { id: string; name: string; imageUrl: string; private: boolean };
export type PresenterCatalog = { publicLimit: number; publicCount: number; presenters: CatalogPresenter[]; uploadsAllowed: boolean };
export type PresenterCatalogState = { catalog: PresenterCatalog | null; loading: boolean; error: string; reload: () => Promise<void> };

function readCatalog(value: unknown): PresenterCatalog {
  const data = value as Partial<PresenterCatalog> | null;
  if (!data || !Number.isInteger(data.publicLimit) || !Number.isInteger(data.publicCount) ||
      data.publicLimit! < 0 || data.publicLimit! > 24 || data.publicCount! < 0 || data.publicCount! > data.publicLimit! ||
      !Array.isArray(data.presenters) || typeof data.uploadsAllowed !== "boolean") throw new Error("Could not load your plan's presenters.");
  const ids = new Set<string>();
  for (const presenter of data.presenters) {
    if (!presenter || typeof presenter.id !== "string" || !/^[a-z][a-z0-9_-]{0,63}$/.test(presenter.id) ||
        typeof presenter.name !== "string" || !presenter.name.trim() || presenter.name.length > 100 ||
        typeof presenter.private !== "boolean" || presenter.imageUrl !== `/api/presenters/images/${presenter.id}` || ids.has(presenter.id)) {
      throw new Error("Could not load your plan's presenters.");
    }
    ids.add(presenter.id);
  }
  if (data.presenters.filter(presenter => !presenter.private).length !== data.publicCount) throw new Error("Could not load your plan's presenters.");
  return data as PresenterCatalog;
}

// Catalogs are never shared across workspaces or retained after an authorization failure.
export function usePresenterCatalog(scope: string | undefined): PresenterCatalogState {
  const [state, setState] = useState<{ scope?: string; catalog: PresenterCatalog | null; loading: boolean; error: string }>({ catalog: null, loading: !!scope, error: "" });
  const currentScope = useRef(scope); currentScope.current = scope;
  const version = useRef(0), controller = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    if (currentScope.current !== scope) return;
    const current = ++version.current;
    controller.current?.abort();
    if (!scope) { setState({ scope, catalog: null, loading: false, error: "" }); return; }
    const active = new AbortController(); controller.current = active;
    setState(previous => ({ scope, catalog: previous.scope === scope ? previous.catalog : null, loading: true, error: "" }));
    try {
      const response = await fetch("/api/presenters/catalog", { cache: "no-store", signal: active.signal });
      const value = await response.json();
      if (!response.ok) throw new Error(typeof value.error === "string" ? value.error : "Could not load your plan's presenters.");
      const catalog = readCatalog(value);
      if (current === version.current && !active.signal.aborted) setState({ scope, catalog, loading: false, error: "" });
    } catch (error) {
      if (current === version.current && !active.signal.aborted) setState({ scope, catalog: null, loading: false, error: error instanceof Error ? error.message : "Could not load your plan's presenters." });
    }
  }, [scope]);
  useEffect(() => {
    void reload();
    const refresh = () => { if (!document.hidden) void reload(); };
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    const timer = scope ? setInterval(refresh, 30_000) : undefined;
    return () => { ++version.current; controller.current?.abort(); clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [reload, scope]);
  return { catalog: state.scope === scope && !state.loading ? state.catalog : null, loading: state.scope !== scope ? !!scope : state.loading, error: state.scope === scope ? state.error : "", reload };
}

export default function PresenterGallery({ state, disabled, selected, onChoose, onUnavailable }: {
  state: PresenterCatalogState; disabled?: boolean; selected: string | null;
  onChoose: (presenter: CatalogPresenter) => void; onUnavailable?: (id: string) => void;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const signature = state.catalog?.presenters.map(presenter => `${presenter.id}:${presenter.imageUrl}`).join("|") || "";
  useEffect(() => { setFailed([]); }, [signature]);
  const retry = () => { setFailed([]); void state.reload(); };
  return <fieldset className={styles.gallery} disabled={disabled || state.loading}>
    <legend>Choose an included presenter</legend>
    {state.loading && <p role="status">Loading presenters for your plan…</p>}
    {state.error && <p role="alert">{state.error} <button type="button" onClick={retry}>Retry presenter list</button></p>}
    {state.catalog && <>
      <p>{state.catalog.publicCount} included presenter {state.catalog.publicCount === 1 ? "option" : "options"} in your plan. Selecting a presenter does not start generation. {state.catalog.publicLimit < 24 && <a href="/billing">View plans for more options</a>}</p>
      <div className={styles.portraits}>
        {state.catalog.presenters.map(presenter => <button key={presenter.id} type="button" aria-label={`Select ${presenter.name}`} aria-pressed={selected === presenter.id} disabled={failed.includes(presenter.id)} onClick={() => onChoose(presenter)}>
          <img alt="" src={presenter.imageUrl} loading="lazy" decoding="async" onError={() => { setFailed(previous => previous.includes(presenter.id) ? previous : [...previous, presenter.id]); onUnavailable?.(presenter.id); }}/>
          <span>{presenter.name}</span>{presenter.private && <small>Company only</small>}
        </button>)}
      </div>
      {!!failed.length && <p role="status">Some presenter photos could not load. <button type="button" onClick={retry}>Retry presenter photos</button></p>}
    </>}
  </fieldset>;
}
