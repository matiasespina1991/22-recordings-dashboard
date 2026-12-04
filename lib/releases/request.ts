import { limitedBody } from "lib/content/http";
import { EditorialError } from "lib/content/validation";

export async function releaseInput(
  request: Request,
): Promise<Record<string, unknown>> {
  const body = await limitedBody(request, 10000);
  let input: unknown;
  try {
    input = JSON.parse(body.toString());
  } catch {
    throw new EditorialError("Solicitud inválida.");
  }
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new EditorialError("Solicitud inválida.");
  return input as Record<string, unknown>;
}
