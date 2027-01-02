import { oci } from "@k2/cdk-lib";

// One deployment tuple: after Kura's publish workflow succeeds, replace all
// four main digests together and run `earthly +kura-image-suite` before commit.
export const KURA_IMAGES = {
  libraryManager: oci`ghcr.io/wyvernzora/kura/library-manager:main@sha256:6769db72635afec10aaf1c9e2eab3923bb6fb4849c3ad6f71971705f9e0e13b8`,
  gateway: oci`ghcr.io/wyvernzora/kura/gateway:main@sha256:54092367f01bee214cb4993d154aee9c41184065ce02f1d1106d3066dd47f001`,
  releaseIndexer: oci`ghcr.io/wyvernzora/kura/release-indexer:main@sha256:379108b1eb4cafa8ddd9fbf86187016c64e0cdeb81348ad8a3947cb9532aa3ca`,
  n8nNodes: oci`ghcr.io/wyvernzora/kura/n8n-nodes:main@sha256:f3cbe8546c69b020dc8c907913ef4430cbbf1abc703c46433163ee90f8152f16`,
};
