"use client";
import { EnglishFields } from "./english-fields";
import PageContainer from "@/components/layout/page-container";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { FormInput } from "@/components/forms/form-input";
import { FormTextarea } from "@/components/forms/form-textarea";
import { FormSelect } from "@/components/forms/form-select";
import { FormQuill } from "@/components/forms/form-quill";
import { FormDateTime } from "@/components/forms/form-date-time";
import { ContentMediaField } from "@/components/content-media-field";
import { PublicationActions } from "@/components/publication-actions";
import { useContentMedia, useEditorImages } from "@/hooks/use-content-media";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { bodyAsHtml } from "@/lib/content/rich-text-format";
import type { ContentEntry, EntryDocument } from "@/lib/content/entries";
import type { MediaAsset, MediaPage } from "@/lib/content/types";
import { requestJson } from "./client";

const editorValues = (content: ContentEntry): ContentEntry => ({
  ...content,
  ...(content.kind === "events"
    ? { instagramUrl: content.instagramUrl ?? "" }
    : { accentColor: content.accentColor ?? "" }),
  body: bodyAsHtml(content.body, content.bodyFormat),
  bodyFormat: "html",
  translations: {
    en: {
      ...content.translations?.en,
      body: bodyAsHtml(
        content.translations?.en?.body || "",
        content.translations?.en?.bodyFormat,
      ),
      bodyFormat: "html",
    },
  },
});

export function EntryEditor({
  initial,
  initialMedia,
  selected,
}: {
  initial: EntryDocument;
  initialMedia: MediaPage;
  selected: MediaAsset[];
}) {
  const [saved, setSaved] = useState(initial);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const form = useForm<ContentEntry>({
    defaultValues: editorValues(initial.draft),
  });
  const content = form.watch();
  const isEvent = content.kind === "events";
  const { items, remember } = useContentMedia(initialMedia, selected);
  const { requestImage, dialog } = useEditorImages(remember);
  const coverAsset = content.cover ? items.get(content.cover.id) : undefined;
  const cover =
    coverAsset && content.cover
      ? { ...coverAsset, alt: content.cover.alt }
      : undefined;
  const gallery = content.gallery
    .map((image) => {
      const item = items.get(image.id);
      return item ? { ...item, alt: image.alt } : undefined;
    })
    .filter((item) => item !== undefined);
  const dirty = form.formState.isDirty;
  useUnsavedChanges(dirty);

  async function save(intent: "save" | "publish" | "unpublish") {
    if (
      intent === "unpublish" &&
      !window.confirm(
        "¿Retirar este contenido de la web? El borrador se conserva.",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const next = await requestJson<EntryDocument>(
        `/api/content/${content.kind}/${content.slug}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: form.getValues(),
            revision: saved.revision,
            intent,
          }),
        },
      );
      setSaved(next);
      form.reset(editorValues(next.draft));
      const message =
        intent === "publish"
          ? "Publicado. Ya está disponible en la web."
          : intent === "unpublish"
            ? "Retirado de la web. Borrador conservado."
            : "Borrador guardado.";
      setMessage(message);
      toast.success(message);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo guardar.";
      setMessage(message);
      setError(true);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteDraft() {
    if (
      !window.confirm(
        "¿Eliminar este borrador definitivamente? Se perderán también los cambios sin guardar. Esta acción no se puede deshacer. Las imágenes se conservarán en la biblioteca.",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      await requestJson<{ ok: boolean }>(
        `/api/content/events/${saved.draft.slug}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision: saved.revision }),
        },
      );
      toast.success("Borrador eliminado.");
      router.push("/events");
      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo eliminar.";
      setMessage(message);
      setError(true);
      toast.error(message);
      setBusy(false);
    }
  }

  return (
    <PageContainer
      pageTitle={`${saved.revision ? "Editar" : "Agregar"} ${isEvent ? "evento" : "artista"}`}
    >
      <Link
        href={`/${content.kind}`}
        className="mb-4 inline-block text-sm text-muted-foreground"
      >
        ← {isEvent ? "Eventos" : "Agencia"}
      </Link>
      <Card className="mx-auto w-full">
        <CardContent>
          <Form
            form={form}
            onSubmit={form.handleSubmit(() => save("save"))}
            className="space-y-8"
          >
            <fieldset disabled={busy} className="min-w-0 space-y-8">
              <p className="text-sm text-muted-foreground">
                Contenido principal · Español
              </p>
              <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
                <div className="flex min-w-0 flex-1 flex-col gap-6 lg:flex-[3]">
                  <FormInput
                    control={form.control}
                    name="title"
                    label={isEvent ? "Título" : "Nombre del artista"}
                    placeholder={
                      isEvent
                        ? "Ingresá el título del evento"
                        : "Ingresá el título de la artista"
                    }
                    required
                  />
                  {!isEvent && (
                    <FormField
                      control={form.control}
                      name="accentColor"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Color de la página del artista</FormLabel>
                          <label className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={!!field.value}
                              onChange={(event) =>
                                field.onChange(
                                  event.target.checked ? "#ffffff" : "",
                                )
                              }
                            />
                            Usar color personalizado
                          </label>
                          <div className="flex flex-wrap items-center gap-3">
                            <FormControl>
                              <input
                                type="color"
                                disabled={!field.value}
                                aria-label="Elegir color del artista"
                                className="h-10 w-14 cursor-pointer rounded border p-1"
                                ref={field.ref}
                                name={field.name}
                                onBlur={field.onBlur}
                                value={field.value || "#ffffff"}
                                onChange={(event) =>
                                  field.onChange(event.target.value)
                                }
                              />
                            </FormControl>
                            <span className="text-muted-foreground text-sm">
                              {field.value || "Sin color personalizado"}
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={!field.value}
                              onClick={() => field.onChange("")}
                            >
                              Quitar color
                            </Button>
                          </div>
                          <p className="text-muted-foreground text-sm">
                            Se aplica al logo, los enlaces del encabezado y el
                            nombre del artista. Guardá y publicá para mostrarlo
                            en la web.
                          </p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                  <FormTextarea
                    control={form.control}
                    name="summary"
                    label="Resumen"
                    placeholder="Una breve presentación..."
                    config={{ rows: 3, maxLength: 1000 }}
                  />
                  <FormQuill
                    control={form.control}
                    name="body"
                    label="Contenido"
                    placeholder={
                      isEvent
                        ? "Escribí el texto del evento..."
                        : "Escribí la artista..."
                    }
                    disabled={busy}
                    onRequestImage={requestImage}
                  />
                  {isEvent ? (
                    <div className="space-y-6">
                      <h2 className="text-lg font-semibold">
                        Fecha, lugar y artistas
                      </h2>
                      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                        <FormDateTime
                          control={form.control}
                          name="startsAt"
                          label="Inicio"
                          timeZone={
                            content.kind === "events"
                              ? content.timeZone || "Europe/Madrid"
                              : "Europe/Madrid"
                          }
                        />
                        <FormDateTime
                          control={form.control}
                          name="endsAt"
                          label="Final"
                          timeZone={
                            content.kind === "events"
                              ? content.timeZone || "Europe/Madrid"
                              : "Europe/Madrid"
                          }
                        />
                        <FormInput
                          control={form.control}
                          name="timeZone"
                          label="Zona horaria"
                          placeholder="Europe/Madrid"
                        />
                        <FormInput
                          control={form.control}
                          name="eventType"
                          label="Tipo de evento"
                        />
                        <FormInput
                          control={form.control}
                          name="venue"
                          label="Sala / espacio"
                        />
                        <FormInput
                          control={form.control}
                          name="city"
                          label="Ciudad"
                        />
                        <FormInput
                          control={form.control}
                          name="address"
                          label="Dirección"
                        />
                        <FormInput
                          control={form.control}
                          name="region"
                          label="Provincia / región"
                        />
                        <FormInput
                          control={form.control}
                          name="postalCode"
                          label="Código postal"
                        />
                        <FormInput
                          control={form.control}
                          name="country"
                          label="País"
                        />
                      </div>
                      <FormField
                        control={form.control}
                        name="lineup"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              Line-up · Un artista por línea
                            </FormLabel>
                            <FormControl>
                              <Textarea
                                rows={5}
                                ref={field.ref}
                                name={field.name}
                                onBlur={field.onBlur}
                                value={(field.value ?? []).join("\n")}
                                onChange={(event) =>
                                  field.onChange(event.target.value.split("\n"))
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <h2 className="text-lg font-semibold">
                        Entradas y contacto
                      </h2>
                      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                        <FormSelect
                          control={form.control}
                          name="ticketStatus"
                          label="Estado"
                          options={[
                            {
                              value: "available",
                              label: "Entradas disponibles",
                            },
                            { value: "free", label: "Gratis" },
                            { value: "sold-out", label: "Agotado" },
                            { value: "cancelled", label: "Cancelado" },
                          ]}
                        />
                        <FormInput
                          control={form.control}
                          name="price"
                          label="Precio / texto de entrada"
                        />
                        <FormInput
                          control={form.control}
                          name="ticketUrl"
                          label="Enlace a entradas"
                          type="url"
                          placeholder="https://"
                        />
                        <FormInput
                          control={form.control}
                          name="instagramUrl"
                          label="Enlace de Instagram"
                          type="url"
                          placeholder="https://www.instagram.com/"
                        />
                        <FormInput
                          control={form.control}
                          name="websiteUrl"
                          label="Web del evento"
                          type="url"
                          placeholder="https://"
                        />
                        <FormInput
                          control={form.control}
                          name="facebookUrl"
                          label="Evento en Facebook"
                          type="url"
                          placeholder="https://"
                        />
                        <FormInput
                          control={form.control}
                          name="contactEmail"
                          label="Email de contacto"
                          type="email"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      <h2 className="text-lg font-semibold">
                        Datos de la agencia
                      </h2>
                      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                        <FormInput
                          control={form.control}
                          name="residence"
                          label="Lugar de residencia"
                          required
                        />
                        <FormInput
                          control={form.control}
                          name="rosterOrder"
                          label="Orden en la lista"
                          type="number"
                        />
                        <FormSelect
                          control={form.control}
                          name="live"
                          label="Formato"
                          booleanValue
                          options={[
                            { value: "false", label: "DJ / otro" },
                            { value: "true", label: "Live" },
                          ]}
                        />
                      </div>
                      {content.kind === "artists" && (
                        <div className="space-y-4">
                          <h2 className="text-lg font-semibold">
                            Enlaces por plataforma
                          </h2>
                          {content.links.map((link, index) => (
                            <div
                              key={index}
                              className="space-y-4 rounded-lg border p-4"
                            >
                              <FormSelect
                                control={form.control}
                                name={`links.${index}.platform`}
                                label="Plataforma"
                                options={[
                                  { value: "soundcloud", label: "SoundCloud" },
                                  { value: "youtube", label: "YouTube" },
                                  { value: "discogs", label: "Discogs" },
                                  { value: "instagram", label: "Instagram" },
                                  {
                                    value: "resident-advisor",
                                    label: "Resident Advisor",
                                  },
                                ]}
                              />
                              <FormInput
                                control={form.control}
                                name={`links.${index}.url`}
                                label="URL"
                                type="url"
                              />
                              <FormInput
                                control={form.control}
                                name={`links.${index}.label`}
                                label="Etiqueta (opcional)"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() =>
                                  form.setValue(
                                    "links",
                                    content.links.filter((_, n) => n !== index),
                                    { shouldDirty: true },
                                  )
                                }
                              >
                                Eliminar enlace
                              </Button>
                            </div>
                          ))}
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              form.setValue(
                                "links",
                                [
                                  ...content.links,
                                  {
                                    platform: "soundcloud",
                                    url: "",
                                    label: "",
                                  },
                                ],
                                { shouldDirty: true },
                              )
                            }
                          >
                            Agregar enlace
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                  <FormTextarea
                    control={form.control}
                    name="seoDescription"
                    label="Descripción para buscadores"
                    config={{ rows: 3, maxLength: 320 }}
                  />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-6 lg:flex-[1]">
                  <ContentMediaField
                    label="Imagen principal"
                    media={cover ? [cover] : []}
                    disabled={busy}
                    contextName={content.title || undefined}
                    onAltChange={(id, alt) => {
                      if (content.cover?.id === id)
                        form.setValue("cover.alt", alt, { shouldDirty: true });
                    }}
                    onChange={(media) => {
                      remember(media);
                      const image = media[0];
                      form.setValue(
                        "cover",
                        image
                          ? {
                              id: image.id,
                              alt:
                                content.cover?.id === image.id
                                  ? content.cover.alt ||
                                    image.alt ||
                                    content.title
                                  : image.alt || content.title,
                            }
                          : null,
                        { shouldDirty: true },
                      );
                    }}
                  />
                  {content.cover && (
                    <FormInput
                      control={form.control}
                      name="cover.alt"
                      label="Descripción de portada"
                      placeholder="Se completa automáticamente con el título."
                    />
                  )}
                  <ContentMediaField
                    label="Galería"
                    media={gallery}
                    max={12}
                    disabled={busy}
                    contextName={content.title || undefined}
                    onAltChange={(id, alt) => {
                      const index = content.gallery.findIndex(
                        (image) => image.id === id,
                      );
                      if (index >= 0)
                        form.setValue(`gallery.${index}.alt`, alt, {
                          shouldDirty: true,
                        });
                    }}
                    onChange={(media) => {
                      remember(media);
                      form.setValue(
                        "gallery",
                        media.map((item) => ({
                          id: item.id,
                          alt:
                            content.gallery.find(
                              (image) => image.id === item.id,
                            )?.alt ||
                            item.alt ||
                            content.title,
                        })),
                        { shouldDirty: true },
                      );
                    }}
                  />
                  {content.gallery.map((image, index) => (
                    <FormInput
                      key={image.id}
                      control={form.control}
                      name={`gallery.${index}.alt`}
                      label={`Descripción de imagen ${index + 1}`}
                      placeholder="Se completa automáticamente con el título."
                    />
                  ))}
                </div>
              </div>
              <EnglishFields
                value={content.translations?.en || {}}
                page={false}
                artist={!isEvent}
                disabled={busy}
                onChange={(value) =>
                  form.setValue(
                    "translations",
                    { en: value },
                    { shouldDirty: true },
                  )
                }
              >
                <FormQuill
                  control={form.control}
                  name="translations.en.body"
                  label="Texto principal · EN"
                  placeholder="Escribí la traducción al inglés..."
                  disabled={busy}
                  onRequestImage={requestImage}
                />
              </EnglishFields>
            </fieldset>
            {message && (
              <p
                role={error ? "alert" : "status"}
                className={`message ${error ? "error" : ""}`}
              >
                {message}
              </p>
            )}
            <PublicationActions
              dirty={dirty}
              busy={busy}
              published={Boolean(saved.published)}
              onUndo={() => form.reset(editorValues(saved.draft))}
              onPublish={() => void save("publish")}
              onUnpublish={() => void save("unpublish")}
              onDelete={
                isEvent && saved.revision > 0 && !saved.published
                  ? () => void deleteDraft()
                  : undefined
              }
              preview={`/${content.kind}/${content.slug}/preview`}
            />
          </Form>
        </CardContent>
      </Card>
      {dialog}
    </PageContainer>
  );
}
