import { createHash } from "node:crypto";

import { ApiObject, JsonPatch } from "cdk8s";
import type { Job } from "cdk8s-plus-32";
import stringify from "json-stable-stringify";

/** Call after configuring the pod template, including any JSON patches. */
export function nameJobForTemplate(job: Job): void {
  const api = ApiObject.of(job);
  const rendered = api.toJson() as { metadata: { name: string }; spec: { template: object } };
  const template = stringify(rendered.spec.template);
  if (template === undefined) {
    throw new Error("Job must render a pod template");
  }
  const digest = createHash("sha256").update(template).digest("hex").slice(0, 12);
  // A new identity avoids immutable-template rejection during Argo's server-side diff.
  api.addJsonPatch(JsonPatch.add("/metadata/name", `${rendered.metadata.name}-${digest}`));
}
