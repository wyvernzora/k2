import assert from "node:assert/strict";
import test from "node:test";

import { ApiObject, JsonPatch, Testing } from "cdk8s";

import { ScriptedJob } from "./scripted-job.js";
import { nameJobForTemplate } from "./template-job-name.js";

function render(image: string, command = ["python3", "/scripts/setup.py"], metadataLabel = "original") {
  const chart = Testing.chart();
  const { job } = new ScriptedJob(chart, "setup", {
    name: "setup",
    script: { path: "apps/paperless/components/paperless/scripts/setup.py", filename: "setup.py" },
    image,
    command,
  });
  const api = ApiObject.of(job);
  api.addJsonPatch(JsonPatch.add("/metadata/labels", { review: metadataLabel }));
  // Include template patches applied by callers after constructing ScriptedJob.
  api.addJsonPatch(JsonPatch.add("/spec/template/metadata/annotations", { command: command.join(" ") }));
  nameJobForTemplate(job);
  const rendered = Testing.synth(chart).find(resource => resource.kind === "Job");
  assert.ok(rendered);
  return rendered as { metadata: { name: string }; spec: { template: object } };
}

test("scripted setup image and command updates get distinct Job identities", () => {
  const original = render("runner:old");
  assert.notEqual(original.metadata.name, render("runner:new").metadata.name);
  assert.notEqual(original.metadata.name, render("runner:old", ["python3", "/scripts/updated.py"]).metadata.name);
});

test("unchanged scripted templates retain identity across synths and mutable metadata edits", () => {
  const original = render("runner");
  assert.match(original.metadata.name, /^setup-[a-f0-9]{12}$/);
  assert.equal(original.metadata.name, render("runner").metadata.name);
  assert.equal(original.metadata.name, render("runner", undefined, "updated").metadata.name);
});
