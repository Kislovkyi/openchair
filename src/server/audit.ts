import "server-only";
import * as s from "@/server/db/schema";
import type { DbOrTx } from "@/server/email/outbox";

export type Actor =
  | { type: "user"; userId: string; name?: string }
  | { type: "client"; clientId: string }
  | { type: "system" };

export async function audit(
  db: DbOrTx,
  actor: Actor,
  action: string,
  entity: { type: string; id: string },
  changes?: { before?: unknown; after?: unknown },
  meta?: Record<string, unknown>,
) {
  await db.insert(s.auditLog).values({
    actorType: actor.type,
    actorUserId: actor.type === "user" ? actor.userId : null,
    actorClientId: actor.type === "client" ? actor.clientId : null,
    action,
    entityType: entity.type,
    entityId: entity.id,
    changes: changes ?? null,
    meta: meta ?? null,
  });
}
