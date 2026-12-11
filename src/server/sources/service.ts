import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  Prisma,
  type PrismaClient,
  type VerificationScheme,
} from "@/generated/prisma/client";
import {
  type HostLookupFn,
  validateDestinationUrl,
} from "@/server/destinations/url-guard";

export const createSourceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(100, "Name must be 100 characters or fewer."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Slug is required.")
    .max(64, "Slug must be 64 characters or fewer.")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug may contain only lowercase letters, digits, and single hyphens.",
    ),
  scheme: z.enum(["STANDARD_WEBHOOKS", "GITHUB", "NONE"]),
});

export const createDestinationSchema = z.object({
  sourceId: z.string().trim().min(1, "Source ID is required."),
  url: z
    .string()
    .trim()
    .min(1, "Destination URL is required.")
    .max(2048, "Destination URL is too long."),
});

export const updateDestinationUrlSchema = z.object({
  destinationId: z.string().trim().min(1, "Destination ID is required."),
  url: z
    .string()
    .trim()
    .min(1, "Destination URL is required.")
    .max(2048, "Destination URL is too long."),
});

export type CreateSourceInput = z.input<typeof createSourceSchema>;
export type CreateDestinationInput = z.input<typeof createDestinationSchema>;
export type UpdateDestinationUrlInput = z.input<
  typeof updateDestinationUrlSchema
>;

export interface DestinationGuardOptions {
  allowPrivateDestinations?: boolean;
  lookup?: HostLookupFn;
}

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export function generateDestinationSecret(): string {
  return `whsec_${randomBytes(24).toString("base64")}`;
}

export function generateSourceSecret(scheme: VerificationScheme): string {
  switch (scheme) {
    case "STANDARD_WEBHOOKS":
      return `whsec_${randomBytes(24).toString("base64")}`;
    case "GITHUB":
      return randomBytes(32).toString("hex");
    case "NONE":
      return "";
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

function isRecordNotFoundError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025"
  );
}

function resolveAllowPrivate(options?: DestinationGuardOptions): boolean {
  return (
    options?.allowPrivateDestinations ??
    process.env["ALLOW_PRIVATE_DESTINATIONS"] === "true"
  );
}

export async function listSources(db: PrismaClient) {
  return db.source.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: {
        select: {
          destinations: true,
          events: true,
        },
      },
    },
  });
}

export async function getSourceById(db: PrismaClient, id: string) {
  return db.source.findUnique({
    where: { id },
    include: {
      destinations: {
        orderBy: { createdAt: "asc" },
      },
      _count: {
        select: {
          events: true,
        },
      },
    },
  });
}

export async function createSource(
  db: PrismaClient,
  rawInput: CreateSourceInput,
): Promise<ServiceResult<{ id: string; slug: string; signingSecret: string }>> {
  const parsed = createSourceSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid source input.",
    };
  }

  const signingSecret = generateSourceSecret(parsed.data.scheme);

  try {
    const created = await db.source.create({
      data: {
        name: parsed.data.name,
        slug: parsed.data.slug,
        scheme: parsed.data.scheme,
        signingSecret,
      },
      select: {
        id: true,
        slug: true,
        signingSecret: true,
      },
    });
    return { ok: true, data: created };
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false,
        error: `A source with slug "${parsed.data.slug}" already exists.`,
      };
    }
    throw err;
  }
}

export async function rotateSourceSecret(
  db: PrismaClient,
  sourceId: string,
): Promise<ServiceResult<{ id: string; signingSecret: string }>> {
  const source = await db.source.findUnique({
    where: { id: sourceId },
    select: { id: true, scheme: true },
  });

  if (!source) {
    return { ok: false, error: "Source not found." };
  }

  if (source.scheme === "NONE") {
    return {
      ok: false,
      error: "Sources with scheme NONE do not use a signing secret.",
    };
  }

  const nextSecret = generateSourceSecret(source.scheme);
  const updated = await db.source.update({
    where: { id: source.id },
    data: { signingSecret: nextSecret },
    select: { id: true, signingSecret: true },
  });

  return { ok: true, data: updated };
}

export async function deleteSource(
  db: PrismaClient,
  sourceId: string,
): Promise<ServiceResult<{ id: string }>> {
  try {
    const deleted = await db.source.delete({
      where: { id: sourceId },
      select: { id: true },
    });
    return { ok: true, data: deleted };
  } catch (err: unknown) {
    if (isRecordNotFoundError(err)) {
      return { ok: false, error: "Source not found." };
    }
    throw err;
  }
}

export async function createDestination(
  db: PrismaClient,
  rawInput: CreateDestinationInput,
  options?: DestinationGuardOptions,
): Promise<
  ServiceResult<{
    id: string;
    sourceId: string;
    url: string;
    signingSecret: string;
    enabled: boolean;
  }>
> {
  const parsed = createDestinationSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid destination input.",
    };
  }

  const urlCheck = await validateDestinationUrl(parsed.data.url, {
    allowPrivateDestinations: resolveAllowPrivate(options),
    lookup: options?.lookup,
  });

  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.reason };
  }

  const source = await db.source.findUnique({
    where: { id: parsed.data.sourceId },
    select: { id: true },
  });
  if (!source) {
    return { ok: false, error: "Source not found." };
  }

  const created = await db.destination.create({
    data: {
      sourceId: source.id,
      url: urlCheck.url.toString(),
      signingSecret: generateDestinationSecret(),
      enabled: true,
    },
    select: {
      id: true,
      sourceId: true,
      url: true,
      signingSecret: true,
      enabled: true,
    },
  });

  return { ok: true, data: created };
}

export async function updateDestinationUrl(
  db: PrismaClient,
  rawInput: UpdateDestinationUrlInput,
  options?: DestinationGuardOptions,
): Promise<ServiceResult<{ id: string; sourceId: string; url: string }>> {
  const parsed = updateDestinationUrlSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid destination input.",
    };
  }

  const urlCheck = await validateDestinationUrl(parsed.data.url, {
    allowPrivateDestinations: resolveAllowPrivate(options),
    lookup: options?.lookup,
  });

  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.reason };
  }

  try {
    const updated = await db.destination.update({
      where: { id: parsed.data.destinationId },
      data: { url: urlCheck.url.toString() },
      select: { id: true, sourceId: true, url: true },
    });
    return { ok: true, data: updated };
  } catch (err: unknown) {
    if (isRecordNotFoundError(err)) {
      return { ok: false, error: "Destination not found." };
    }
    throw err;
  }
}

export async function setDestinationEnabled(
  db: PrismaClient,
  destinationId: string,
  enabled: boolean,
): Promise<ServiceResult<{ id: string; sourceId: string; enabled: boolean }>> {
  try {
    const updated = await db.destination.update({
      where: { id: destinationId },
      data: { enabled },
      select: { id: true, sourceId: true, enabled: true },
    });
    return { ok: true, data: updated };
  } catch (err: unknown) {
    if (isRecordNotFoundError(err)) {
      return { ok: false, error: "Destination not found." };
    }
    throw err;
  }
}

export async function rotateDestinationSecret(
  db: PrismaClient,
  destinationId: string,
): Promise<
  ServiceResult<{ id: string; sourceId: string; signingSecret: string }>
> {
  try {
    const updated = await db.destination.update({
      where: { id: destinationId },
      data: { signingSecret: generateDestinationSecret() },
      select: { id: true, sourceId: true, signingSecret: true },
    });
    return { ok: true, data: updated };
  } catch (err: unknown) {
    if (isRecordNotFoundError(err)) {
      return { ok: false, error: "Destination not found." };
    }
    throw err;
  }
}

export async function deleteDestination(
  db: PrismaClient,
  destinationId: string,
): Promise<ServiceResult<{ id: string; sourceId: string }>> {
  try {
    const deleted = await db.destination.delete({
      where: { id: destinationId },
      select: { id: true, sourceId: true },
    });
    return { ok: true, data: deleted };
  } catch (err: unknown) {
    if (isRecordNotFoundError(err)) {
      return { ok: false, error: "Destination not found." };
    }
    throw err;
  }
}
