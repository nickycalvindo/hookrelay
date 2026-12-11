"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdminSession } from "@/server/auth/require-admin";
import { getDb } from "@/server/db";
import {
  createDestination,
  createSource,
  deleteDestination,
  deleteSource,
  rotateDestinationSecret,
  rotateSourceSecret,
  setDestinationEnabled,
  updateDestinationUrl,
} from "@/server/sources/service";

export interface FormActionState {
  error: string | null;
  success?: string | null;
}

const idFieldSchema = z.string().trim().min(1);

export async function createSourceAction(
  _prevState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  await requireAdminSession();

  const result = await createSource(getDb(), {
    name: String(formData.get("name") ?? ""),
    slug: String(formData.get("slug") ?? ""),
    scheme: String(formData.get("scheme") ?? "STANDARD_WEBHOOKS") as
      | "STANDARD_WEBHOOKS"
      | "GITHUB"
      | "NONE",
  });

  if (!result.ok) {
    return { error: result.error };
  }

  revalidatePath("/sources");
  redirect(`/sources/${result.data.id}`);
}

export async function rotateSourceSecretAction(
  formData: FormData,
): Promise<void> {
  await requireAdminSession();
  const sourceId = idFieldSchema.parse(formData.get("sourceId"));
  await rotateSourceSecret(getDb(), sourceId);
  revalidatePath(`/sources/${sourceId}`);
}

export async function deleteSourceAction(formData: FormData): Promise<void> {
  await requireAdminSession();
  const sourceId = idFieldSchema.parse(formData.get("sourceId"));
  await deleteSource(getDb(), sourceId);
  revalidatePath("/sources");
  redirect("/sources");
}

export async function createDestinationAction(
  _prevState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  await requireAdminSession();

  const sourceId = String(formData.get("sourceId") ?? "");
  const url = String(formData.get("url") ?? "");

  const result = await createDestination(getDb(), { sourceId, url });
  if (!result.ok) {
    return { error: result.error, success: null };
  }

  revalidatePath(`/sources/${result.data.sourceId}`);
  revalidatePath("/sources");
  return { error: null, success: "Destination added." };
}

export async function updateDestinationUrlAction(
  _prevState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  await requireAdminSession();

  const destinationId = String(formData.get("destinationId") ?? "");
  const url = String(formData.get("url") ?? "");

  const result = await updateDestinationUrl(getDb(), { destinationId, url });
  if (!result.ok) {
    return { error: result.error, success: null };
  }

  revalidatePath(`/sources/${result.data.sourceId}`);
  return { error: null, success: "URL updated." };
}

export async function toggleDestinationAction(
  formData: FormData,
): Promise<void> {
  await requireAdminSession();
  const destinationId = idFieldSchema.parse(formData.get("destinationId"));
  const nextEnabled = formData.get("enabled") === "true";

  const result = await setDestinationEnabled(
    getDb(),
    destinationId,
    nextEnabled,
  );
  if (result.ok) {
    revalidatePath(`/sources/${result.data.sourceId}`);
  }
}

export async function rotateDestinationSecretAction(
  formData: FormData,
): Promise<void> {
  await requireAdminSession();
  const destinationId = idFieldSchema.parse(formData.get("destinationId"));

  const result = await rotateDestinationSecret(getDb(), destinationId);
  if (result.ok) {
    revalidatePath(`/sources/${result.data.sourceId}`);
  }
}

export async function deleteDestinationAction(
  formData: FormData,
): Promise<void> {
  await requireAdminSession();
  const destinationId = idFieldSchema.parse(formData.get("destinationId"));

  const result = await deleteDestination(getDb(), destinationId);
  if (result.ok) {
    revalidatePath(`/sources/${result.data.sourceId}`);
    revalidatePath("/sources");
  }
}
