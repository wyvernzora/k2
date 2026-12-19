import type { Job } from "cdk8s-plus-32";

import { nameJobForTemplate } from "@k2/cdk-lib";

export function nameBootstrapJob(job: Job): void {
  nameJobForTemplate(job);
}
