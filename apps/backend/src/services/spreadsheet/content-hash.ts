import { createHash } from "node:crypto";

export function calculateContentHash(input: {
  title: string | null;
  content: string;
  imageUrl: string | null;
  scheduledAt: string;
  publishMode: string;
}): string {
  const payload = JSON.stringify({
    title: input.title ?? "",
    content: input.content,
    imageUrl: input.imageUrl ?? "",
    scheduledAt: input.scheduledAt,
    publishMode: input.publishMode,
  });
  return createHash("sha256").update(payload).digest("hex");
}
