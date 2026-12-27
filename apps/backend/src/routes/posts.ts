import type { FastifyInstance } from "fastify";
import { postRecordSchema, publishResultSchema } from "@facebook-publisher/shared";
import type { FacebookPublisherService } from "../services/publishing/publisher.js";

function toPostDto(post: {
  id: number;
  sheetId: number;
  pageId: number | null;
  postKey: string;
  title: string | null;
  content: string;
  imageUrl: string | null;
  scheduledAt: string;
  publishMode: string;
  status: string;
  facebookPostId: string | null;
  facebookScheduledId: string | null;
  publishedAt: string | null;
  lastError: string | null;
}) {
  return postRecordSchema.parse(post);
}

export async function registerPostRoutes(
  app: FastifyInstance,
  deps: { publisher: FacebookPublisherService },
): Promise<void> {
  app.get("/api/posts", async (request, reply) => {
    const query = request.query as { status?: string };
    const list = await deps.publisher.listPosts({ status: query.status });
    return reply.send(list.map(toPostDto));
  });

  app.get("/api/posts/:id", async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const post = await deps.publisher.getPost(id);
    return reply.send(toPostDto(post));
  });

  app.post("/api/posts/:id/cancel", async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const post = await deps.publisher.cancelPending(id);
    return reply.send(toPostDto(post));
  });

  app.post("/api/posts/:id/publish", async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = await deps.publisher.publishNow(id);
    return reply.send(
      publishResultSchema.parse({
        post: result.post,
        attempt: {
          id: result.attempt.id,
          attemptNumber: result.attempt.attemptNumber,
          status: result.attempt.status,
          facebookObjectId: result.attempt.facebookObjectId,
          errorCode: result.attempt.errorCode,
          errorMessage: result.attempt.errorMessage,
        },
      }),
    );
  });
}