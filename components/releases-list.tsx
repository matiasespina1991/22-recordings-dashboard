"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import PageContainer from "components/layout/page-container";
import { requestJson } from "components/client";
import type { Release } from "lib/releases/types";

type Summary = Release & {
  trackCount: number;
  ready: number;
  processing: boolean;
  needsReview: boolean;
};

export function ReleasesList() {
  const [releases, setReleases] = useState<Summary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    requestJson<{ releases: Summary[] }>("/api/releases")
      .then((data) => {
        if (active) setReleases(data.releases);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "No se pudieron cargar los releases.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <PageContainer
      pageTitle="Releases"
      pageDescription="Tracklists y audios de los lanzamientos publicados en Shopify."
    >
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : !releases ? (
        <p className="text-muted-foreground">Cargando releases…</p>
      ) : releases.length === 0 ? (
        <p className="text-muted-foreground">
          No hay releases publicados en Shopify.
        </p>
      ) : (
        <div className="grid gap-3">
          {releases.map((release) => (
            <Link
              key={release.id}
              href={`/releases/${release.handle}`}
              className="border-border hover:bg-accent flex items-center gap-4 rounded-lg border p-3 transition-colors"
            >
              {release.image ? (
                <img
                  src={release.image}
                  alt=""
                  className="h-16 w-16 shrink-0 rounded object-cover"
                />
              ) : (
                <div className="bg-muted h-16 w-16 shrink-0 rounded" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{release.title}</span>
                <span className="text-muted-foreground block text-sm">
                  {release.needsReview
                    ? "Requiere revisión"
                    : release.processing
                      ? "Audio pendiente"
                      : release.ready
                        ? `${release.ready} de ${release.trackCount} pistas con audio`
                        : "Sin audios"}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
