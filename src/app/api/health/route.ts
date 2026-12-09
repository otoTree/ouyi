import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { getSql } from "@/db/client";
import { createStorageClient } from "@/lib/storage";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const client = createStorageClient();
  try {
    const checks = await Promise.allSettled([
      getSql()`select 1`.simple(),
      client.send(new HeadBucketCommand({ Bucket: getEnv().S3_BUCKET })),
    ]);
    const ready = checks.every((result) => result.status === "fulfilled");
    // Public probe returns no business data, credentials, hostnames or error details.
    return Response.json(
      { status: ready ? "ok" : "unavailable" },
      { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    client.destroy();
  }
}
