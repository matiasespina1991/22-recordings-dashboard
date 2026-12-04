import "server-only";
import { EditorialError } from "lib/content/validation";
import type { Release } from "./types";

function siteOrigin() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (!configured)
    throw new EditorialError(
      "Configurá NEXT_PUBLIC_SITE_URL para conectar Shopify.",
      503,
    );
  const url = new URL(configured);
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      ))
  )
    throw new EditorialError("NEXT_PUBLIC_SITE_URL no es válido.", 503);
  return url.origin;
}

function isRelease(value: unknown): value is Release {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    /^gid:\/\/shopify\/Product\/\d+$/.test(item.id) &&
    typeof item.handle === "string" &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.handle) &&
    item.handle.length <= 255 &&
    typeof item.title === "string" &&
    (item.image === null || typeof item.image === "string")
  );
}

async function catalog(handle?: string): Promise<unknown> {
  const url = new URL("/api/release-catalog", siteOrigin());
  if (handle) url.searchParams.set("handle", handle);
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 404)
    throw new EditorialError("Release no encontrado.", 404);
  if (!response.ok)
    throw new EditorialError("No se pudo consultar Shopify.", 503);
  return response.json();
}

export async function listReleases(): Promise<Release[]> {
  const data = await catalog();
  if (
    !data ||
    typeof data !== "object" ||
    !("releases" in data) ||
    !Array.isArray(data.releases) ||
    !data.releases.every(isRelease)
  )
    throw new EditorialError("Respuesta inválida del catálogo.", 502);
  return data.releases;
}

export async function getRelease(handle: string): Promise<Release> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) || handle.length > 255)
    throw new EditorialError("Release inválido.");
  const data = await catalog(handle);
  if (
    !data ||
    typeof data !== "object" ||
    !("release" in data) ||
    !isRelease(data.release)
  )
    throw new EditorialError("Respuesta inválida del catálogo.", 502);
  return data.release;
}
