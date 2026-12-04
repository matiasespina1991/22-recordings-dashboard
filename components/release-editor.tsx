"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleAlert,
  CircleCheck,
  Clock3,
  GripVertical,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import PageContainer from "components/layout/page-container";
import { requestJson } from "components/client";
import { Button } from "components/ui/button";
import { uploadAudio } from "lib/releases/upload";
import { audioStatus } from "lib/releases/audio-status";
import type { AudioJob, Release, ReleaseTrack } from "lib/releases/types";

type Fields = Pick<
  ReleaseTrack,
  "position" | "title" | "duration" | "vocalsBy" | "remixBy"
>;
type TrackState = ReleaseTrack & {
  deleting: boolean;
  removingAudio: boolean;
  published: boolean;
  publishedJobId: string | null;
  pending: AudioJob | null;
  uploadCompletedAt: string | null;
};
type Data = { release: Release; tracks: TrackState[] };
const emptyFields: Fields = {
  position: "",
  title: "",
  duration: "",
  vocalsBy: "",
  remixBy: "",
};
const inputClass =
  "border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm outline-none";
const iconButton =
  "text-muted-foreground hover:bg-accent hover:text-foreground inline-flex size-9 shrink-0 items-center justify-center rounded-md outline-none disabled:cursor-not-allowed disabled:opacity-30";

function TrackFields({
  value,
  setValue,
  disabled,
}: {
  value: Fields;
  setValue: (value: Fields) => void;
  disabled: boolean;
}) {
  const definitions = [
    { key: "position", label: "Posición", max: 20, required: true },
    { key: "title", label: "Título", max: 200, required: true },
  ] as const;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {definitions.map(({ key, label, max, required }) => (
        <label key={key} className="space-y-1 text-sm">
          <span className="block">{label}</span>
          <input
            className={inputClass}
            value={value[key]}
            onChange={(event) =>
              setValue({ ...value, [key]: event.target.value })
            }
            maxLength={max}
            required={required}
            disabled={disabled}
          />
        </label>
      ))}
    </div>
  );
}

function TrackCard({
  track,
  handle,
  index,
  total,
  busy,
  progress,
  onSave,
  onMove,
  onDelete,
  onUpload,
  onRemoveAudio,
}: {
  track: TrackState;
  handle: string;
  index: number;
  total: number;
  busy: string;
  progress: number | null;
  onSave: (
    id: string,
    version: number,
    values: Fields,
  ) => Promise<number | null>;
  onMove: (id: string, direction: -1 | 1) => void;
  onDelete: (track: TrackState) => void;
  onUpload: (id: string, file: File) => void;
  onRemoveAudio: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Fields>({
    position: track.position,
    title: track.title,
    duration: track.duration,
    vocalsBy: track.vocalsBy,
    remixBy: track.remixBy,
  });
  const [version, setVersion] = useState(track.version);
  const disabled = Boolean(busy) || track.deleting;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: track.id, disabled: disabled || total < 2 });
  const status = audioStatus(
    { ...track, uploadProgress: busy === track.id ? progress : null },
    Date.now(),
  );
  const StatusIcon =
    status.kind === "warning"
      ? CircleAlert
      : status.kind === "active"
        ? LoaderCircle
        : status.kind === "waiting"
          ? Clock3
          : status.kind === "ready"
            ? CircleCheck
            : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const updated = await onSave(track.id, version, values);
    if (updated !== null) {
      setVersion(updated);
      setEditing(false);
    }
  }

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`border-border bg-card rounded-lg border ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-2 md:flex-nowrap">
        <button
          ref={setActivatorNodeRef}
          type="button"
          className={`${iconButton} touch-none cursor-grab active:cursor-grabbing`}
          disabled={disabled || total < 2}
          {...attributes}
          {...listeners}
          aria-label={`Arrastrar ${track.title} para ordenar`}
        >
          <GripVertical className="size-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1 md:max-w-[min(35%,16rem)] md:flex-none">
          <h3 className="flex min-w-0 items-baseline gap-2 text-sm font-medium">
            <span className="text-muted-foreground shrink-0">
              {track.position}
            </span>
            <span className="truncate" title={track.title}>
              {track.title}
            </span>
          </h3>
          <div className="flex items-center gap-1">
            <p
              role="status"
              aria-atomic="true"
              className={`flex min-w-0 items-center gap-1.5 text-xs ${status.kind === "warning" ? "text-amber-500" : "text-muted-foreground"}`}
            >
              {StatusIcon && (
                <StatusIcon
                  aria-hidden="true"
                  className={`size-3.5 shrink-0 ${status.kind === "active" ? "animate-spin motion-reduce:animate-none" : ""}`}
                />
              )}
              <span>
                {status.label}
                {status.detail ? `. ${status.detail}` : ""}
              </span>
            </p>
            {track.pending && !track.deleting && (
              <button
                type="button"
                className="text-muted-foreground hover:bg-accent hover:text-foreground inline-flex size-6 shrink-0 items-center justify-center rounded-md outline-none disabled:opacity-30"
                disabled={Boolean(busy)}
                onClick={() => onRemoveAudio(track.pending!.id)}
                aria-label={`${track.removingAudio ? "Reintentar eliminación del audio pendiente de" : "Cancelar carga de"} ${track.title}`}
                title={
                  track.removingAudio
                    ? "Reintentar eliminación"
                    : "Cancelar carga"
                }
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {track.published && track.publishedJobId && !track.deleting && (
          <audio
            controls
            preload="none"
            className="order-last h-9 w-full max-w-md md:order-none md:w-[min(40%,20rem)]"
            aria-label={`Audio de ${track.title}`}
            src={`/api/release-audio/${track.publishedJobId}?handle=${encodeURIComponent(handle)}`}
          />
        )}
        <div className="flex shrink-0 items-center md:ml-auto">
          <button
            type="button"
            className={iconButton}
            disabled={disabled || index === 0}
            onClick={() => onMove(track.id, -1)}
            aria-label={`Subir ${track.title}`}
            title="Subir"
          >
            <ArrowUp className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={iconButton}
            disabled={disabled || index === total - 1}
            onClick={() => onMove(track.id, 1)}
            aria-label={`Bajar ${track.title}`}
            title="Bajar"
          >
            <ArrowDown className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={iconButton}
            disabled={disabled}
            onClick={() => setEditing((current) => !current)}
            aria-label={`Editar ${track.title}`}
            aria-expanded={editing}
            title="Editar"
          >
            <Pencil className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={iconButton}
            disabled={Boolean(busy)}
            onClick={() => onDelete(track)}
            aria-label={`${track.deleting ? "Reintentar eliminación de" : "Eliminar"} ${track.title}`}
            title={track.deleting ? "Reintentar eliminación" : "Eliminar pista"}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      {editing && (
        <form
          className="border-border space-y-2 border-t px-3 py-3"
          onSubmit={(event) => void submit(event)}
        >
          <TrackFields
            value={values}
            setValue={setValues}
            disabled={disabled}
          />
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              className="focus-visible:border-transparent focus-visible:ring-0"
              disabled={disabled}
            >
              Guardar
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="focus-visible:border-transparent focus-visible:ring-0"
              disabled={disabled}
              onClick={() => {
                setValues({
                  position: track.position,
                  title: track.title,
                  duration: track.duration,
                  vocalsBy: track.vocalsBy,
                  remixBy: track.remixBy,
                });
                setVersion(track.version);
                setEditing(false);
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {!track.deleting &&
        (track.publishedJobId || (!track.removingAudio && !track.pending)) && (
          <div className="space-y-2 px-3 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              {!track.deleting && !track.removingAudio && !track.pending && (
                <label
                  className={`border-input hover:bg-accent inline-flex min-h-8 items-center gap-1.5 rounded-md border px-3 text-xs ${busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
                >
                  <Upload className="size-3.5" aria-hidden="true" />
                  {track.published ? "Reemplazar audio" : "Subir audio"}
                  <input
                    type="file"
                    accept=".wav,.flac,.mp3,audio/wav,audio/flac,audio/mpeg"
                    className="sr-only"
                    disabled={Boolean(busy)}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) onUpload(track.id, file);
                    }}
                  />
                </label>
              )}
              {track.publishedJobId && !track.deleting && (
                <Button
                  variant="outline"
                  size="sm"
                  className="focus-visible:border-input focus-visible:ring-0"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => onRemoveAudio(track.publishedJobId!)}
                >
                  Quitar audio
                </Button>
              )}
            </div>
          </div>
        )}
    </section>
  );
}

export function ReleaseEditor({ handle }: { handle: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [newTrack, setNewTrack] = useState<Fields>(emptyFields);
  const [adding, setAdding] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const refresh = useCallback(async () => {
    const result = await requestJson<Data>(
      `/api/releases?handle=${encodeURIComponent(handle)}`,
    );
    setData(result);
  }, [handle]);
  useEffect(() => {
    void refresh().catch((reason: unknown) =>
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo cargar el release.",
      ),
    );
    return () => controller.current?.abort();
  }, [refresh]);
  const active =
    data?.tracks.some((track) =>
      ["uploading", "processing"].includes(track.pending?.status || ""),
    ) || false;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      void refresh().catch((reason: unknown) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "No se pudo actualizar el estado.",
        ),
      );
    }, 3000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  async function change(
    method: "POST" | "PATCH" | "DELETE",
    key: string,
    body: Record<string, unknown>,
  ) {
    setBusy(key);
    setError("");
    try {
      const result = await requestJson<{ version?: number }>(
        "/api/release-tracks",
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ handle, ...body }),
        },
      );
      await refresh();
      return result;
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo actualizar la pista.",
      );
      return null;
    } finally {
      setBusy("");
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await change("POST", "add", newTrack)) {
      setNewTrack(emptyFields);
      setAdding(false);
    }
  }
  async function save(id: string, version: number, values: Fields) {
    const result = await change("PATCH", id, {
      action: "edit",
      trackKey: id,
      version,
      ...values,
    });
    return result?.version ?? null;
  }
  function move(id: string, direction: -1 | 1) {
    void change("PATCH", id, { action: "move", trackKey: id, direction });
  }
  function reorder({ active: dragged, over }: DragEndEvent) {
    if (
      busy ||
      !data ||
      !over ||
      dragged.id === over.id ||
      typeof dragged.id !== "string" ||
      typeof over.id !== "string"
    )
      return;
    void change("PATCH", dragged.id, {
      action: "reorder",
      trackKey: dragged.id,
      targetKey: over.id,
      expectedOrder: data.tracks.map((track) => track.id),
    });
  }
  function removeTrack(track: TrackState) {
    if (
      !window.confirm(
        `¿Eliminar “${track.title}” y sus audios? Esta acción no se puede deshacer.`,
      )
    )
      return;
    void change("DELETE", track.id, { trackKey: track.id });
  }
  async function upload(id: string, file: File) {
    setBusy(id);
    setProgress(0);
    setError("");
    const abort = new AbortController();
    controller.current = abort;
    try {
      const { uploadUrl } = await requestJson<{
        id: string;
        uploadUrl: string;
      }>("/api/releases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle,
          trackKey: id,
          filename: file.name,
          size: file.size,
        }),
      });
      await uploadAudio(uploadUrl, file, abort.signal, setProgress);
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "No se pudo subir el audio.",
      );
      try {
        await refresh();
      } catch (refreshError) {
        console.error(
          "[release-audio] could not refresh upload status",
          refreshError,
        );
      }
    } finally {
      controller.current = null;
      setBusy("");
      setProgress(null);
    }
  }
  async function removeAudio(id: string) {
    if (
      !window.confirm(
        "¿Eliminar este audio o carga? Se eliminarán sus archivos.",
      )
    )
      return;
    setBusy(id);
    setError("");
    try {
      await requestJson(`/api/release-audio/${id}`, { method: "DELETE" });
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo quitar el audio.",
      );
    } finally {
      setBusy("");
    }
  }

  return (
    <PageContainer
      pageTitle={data?.release.title || "Release"}
      pageDescription="Crea el tracklist y sube archivos WAV, FLAC o MP3 de hasta 500 MB. El audio se convierte a WebM."
    >
      <Link
        href="/releases"
        className="text-muted-foreground mb-4 inline-block text-sm"
      >
        ← Volver a releases
      </Link>
      {error && (
        <p role="alert" className="text-destructive mb-4">
          {error}
        </p>
      )}
      {!data ? (
        !error && <p className="text-muted-foreground">Cargando release…</p>
      ) : (
        <div className="space-y-4">
          <Button
            type="button"
            className="focus-visible:border-transparent focus-visible:ring-0"
            disabled={Boolean(busy) || adding}
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden="true" /> Agregar pista
          </Button>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">Tracklist</h2>
              <span className="text-muted-foreground text-xs">
                {data.tracks.length}{" "}
                {data.tracks.length === 1 ? "pista" : "pistas"}
              </span>
            </div>
            {!data.tracks.length && !adding && (
              <p className="text-muted-foreground py-2 text-sm">
                Todavía no hay pistas. Agrega la primera desde el panel.
              </p>
            )}
            <DndContext
              sensors={sensors}
              onDragEnd={reorder}
              accessibility={{
                screenReaderInstructions: {
                  draggable:
                    "Para ordenar, pulsa espacio, mueve la pista con las flechas y pulsa espacio para soltarla. Pulsa escape para cancelar.",
                },
                announcements: {
                  onDragStart: ({ active }) =>
                    `Pista seleccionada: ${data.tracks.find((track) => track.id === active.id)?.title ?? "pista"}.`,
                  onDragOver: ({ over }) =>
                    over
                      ? `Posición ${data.tracks.findIndex((track) => track.id === over.id) + 1} de ${data.tracks.length}.`
                      : "Fuera de la lista.",
                  onDragEnd: ({ active, over }) =>
                    over && active.id !== over.id
                      ? "Pista soltada. Guardando el orden."
                      : "Orden sin cambios.",
                  onDragCancel: () => "Ordenación cancelada.",
                },
              }}
            >
              <SortableContext
                items={data.tracks.map((track) => track.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-2">
                  {data.tracks.map((track, index) => (
                    <TrackCard
                      key={track.id}
                      track={track}
                      handle={handle}
                      index={index}
                      total={data.tracks.length}
                      busy={busy}
                      progress={progress}
                      onSave={save}
                      onMove={move}
                      onDelete={removeTrack}
                      onUpload={(id, file) => void upload(id, file)}
                      onRemoveAudio={(id) => void removeAudio(id)}
                    />
                  ))}
                  {adding && (
                    <form
                      onSubmit={(event) => void add(event)}
                      className="border-border bg-card rounded-lg border"
                    >
                      <div className="flex items-center gap-2 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-medium">Nueva pista</h3>
                          <p className="text-muted-foreground text-xs">
                            Sin guardar
                          </p>
                        </div>
                        <button
                          type="submit"
                          className={iconButton}
                          disabled={Boolean(busy)}
                          aria-label="Guardar nueva pista"
                          title="Guardar pista"
                        >
                          <Check className="size-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={iconButton}
                          disabled={Boolean(busy)}
                          onClick={() => {
                            setNewTrack(emptyFields);
                            setAdding(false);
                          }}
                          aria-label="Cancelar nueva pista"
                          title="Cancelar"
                        >
                          <X className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="border-border border-t px-3 py-3">
                        <TrackFields
                          value={newTrack}
                          setValue={setNewTrack}
                          disabled={Boolean(busy)}
                        />
                      </div>
                    </form>
                  )}
                </div>
              </SortableContext>
            </DndContext>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
