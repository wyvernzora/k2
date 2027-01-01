import assert from "node:assert/strict";
import test from "node:test";

import { parseAllDocuments } from "yaml";

import { AppRoot, K2App, Namespace } from "@k2/cdk-lib";

import { Egress } from "./egress.js";

function renderEgress() {
  const app = new K2App().use(AppRoot, "apps/litellm").use(Namespace, "litellm");
  new Egress(app, "egress");
  return parseAllDocuments(app.synthYaml());
}

test("the GX10 ExternalName Service retains both vLLM ports for the operator", () => {
  const service = renderEgress().find(doc => doc.get("kind") === "Service");
  assert.ok(service);
  assert.equal(service.getIn(["metadata", "namespace"]), "litellm");
  assert.equal(service.getIn(["metadata", "annotations", "tailscale.com/proxy-group"]), "litellm-egress");
  assert.equal(service.getIn(["spec", "type"]), "ExternalName");
  assert.deepEqual(service.toJS().spec.ports, [
    { name: "gemma", port: 8000, protocol: "TCP" },
    { name: "qwen", port: 8001, protocol: "TCP" },
  ]);
});

test("the egress ProxyGroup is cluster-scoped and uses only the dedicated tag", () => {
  const group = renderEgress().find(doc => doc.get("kind") === "ProxyGroup");
  assert.ok(group);
  assert.equal(group.getIn(["metadata", "namespace"]), undefined);
  assert.equal(group.getIn(["metadata", "name"]), "litellm-egress");
  assert.deepEqual(group.toJS().spec, { type: "egress", replicas: 2, tags: ["tag:litellm-egress"] });
});
