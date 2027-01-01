import { oci } from "@k2/cdk-lib";

// One deployment tuple: after Kura's publish workflow succeeds, replace all
// four main digests together and run `earthly +kura-image-suite` before commit.
export const KURA_IMAGES = {
  libraryManager: oci`ghcr.io/wyvernzora/kura/library-manager:main@sha256:fc2c059f226d53ca81703dd553d4de11f0dd2d1364b11b4aaa1f6fd7e2f2ef7f`,
  gateway: oci`ghcr.io/wyvernzora/kura/gateway:main@sha256:1207f6d21814c7a5ec1f36fe2749a02647acbf08832b3cdc689216a534c4051c`,
  releaseIndexer: oci`ghcr.io/wyvernzora/kura/release-indexer:main@sha256:74997a777e580d7b1b31c9022e57671a299b12fc364598c74ccad24e4f1c67fd`,
  n8nNodes: oci`ghcr.io/wyvernzora/kura/n8n-nodes:main@sha256:1fa3df3aa115db2cd4f3fbd6c8c1c1fc69077c3e6d99a377559552842870fa38`,
};
