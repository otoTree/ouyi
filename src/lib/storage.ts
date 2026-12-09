import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  type BucketLocationConstraint,
} from "@aws-sdk/client-s3";
import { getEnv } from "./env";

export function createStorageClient() {
  const env = getEnv();
  return new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.s3AccessKey,
      secretAccessKey: env.s3SecretKey,
    },
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 5000, requestTimeout: 10000 },
  });
}

export async function ensurePrivateBucket() {
  const client = createStorageClient();
  const Bucket = getEnv().S3_BUCKET;
  try {
    try {
      await client.send(new HeadBucketCommand({ Bucket }));
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !("$metadata" in error) ||
        (error.$metadata as { httpStatusCode?: number }).httpStatusCode !== 404
      )
        throw error;
      const env = getEnv();
      if (!env.S3_AUTO_CREATE_BUCKET)
        throw new Error(
          "S3 业务桶不存在，请先创建桶，或启用 S3_AUTO_CREATE_BUCKET",
        );
      try {
        await client.send(
          new CreateBucketCommand({
            Bucket,
            ...(env.S3_REGION !== "us-east-1"
              ? {
                  CreateBucketConfiguration: {
                    LocationConstraint:
                      env.S3_REGION as BucketLocationConstraint,
                  },
                }
              : {}),
          }),
        );
      } catch (createError) {
        // Another application instance may have created our bucket concurrently.
        if (
          !(createError instanceof Error) ||
          createError.name !== "BucketAlreadyOwnedByYou"
        )
          throw createError;
      }
      await client.send(new HeadBucketCommand({ Bucket }));
    }
    // New S3/MinIO buckets are private by default; never set an anonymous policy.
    console.log("[init] 私有附件存储已就绪。");
  } finally {
    client.destroy();
  }
}
